import Peer from 'peerjs';
import mqtt from 'mqtt';
import { generateRoomCode, normalizeRoomCode } from './roomCode.js';

const PEER_PREFIX = 'oddoreven-hc-v1-';
const MQTT_BROKERS = [
  'wss://broker.hivemq.com:8884/mqtt',
  'wss://broker.emqx.io:8084/mqtt',
];
const NTFY_BASE = 'https://ntfy.sh';
const NTFY_WS_BASE = 'wss://ntfy.sh';
const ICE_SERVERS = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
];

function randomToken(len = 10) {
  const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
  const bytes = new Uint8Array(len);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => chars[b % chars.length]).join('');
}

/**
 * Multi-transport 2-player PvP room client:
 * - BroadcastChannel (instant same-browser multi-tab)
 * - PeerJS WebRTC DataChannel (direct P2P when NAT allows)
 * - Dual concurrent MQTT over WSS brokers (HiveMQ + EMQX — prevents split-brain)
 * - ntfy.sh HTTPS/WSS over standard port 443 (works on mobile/corporate firewalls blocking 8084/8884)
 */
export class RoomClient {
  constructor({ role, code, name, handlers = {} }) {
    this.role = role; // 'host' | 'guest'
    this.code = code;
    this.name = name;
    this.clientId = `${role}-${randomToken(8)}`;
    this.sessionId = role === 'host' ? randomToken(10) : null;
    this.createdAt = Date.now();
    this.handlers = handlers;

    this.seq = 0;
    this.seenIds = new Set();
    this.seenOrder = [];
    this.closed = false;

    this.bc = null;
    this.peer = null;
    this.dataConn = null;
    this.mqttEntries = []; // [{ url, client, connected }]
    this.ntfyTopic = `oddoreven-hc-v1-${this.code}`;
    this.ntfyWs = null;
    this.ntfyConnected = false;
    this._ntfyReconnectTimer = null;

    this.peerReady = false;
    this.p2pOpen = false;

    this.opponent = null; // { clientId, name }
    this.opponentSeenVia = new Set(); // 'local' | 'p2p' | 'relay' | 'ntfy'
    this.activeChannel = null; // 'local' | 'p2p' | 'relay' | 'ntfy' | 'p2p-ready'
    this.lastSeenAt = 0;
    this.pingMs = null;

    this._pingTimer = null;
    this._pingCount = 0;
    this._joinRetryTimer = null;
    this._watchdogTimer = null;
    this._staleWarned = false;
    this._onResumeHandler = null;
  }

  _emit(fnName, ...args) {
    const fn = this.handlers?.[fnName];
    if (typeof fn === 'function') fn(...args);
  }

  _markSeen(key) {
    if (this.seenIds.has(key)) return false;
    this.seenIds.add(key);
    this.seenOrder.push(key);
    if (this.seenOrder.length > 600) {
      const oldest = this.seenOrder.shift();
      this.seenIds.delete(oldest);
    }
    return true;
  }

  _hasOpenMqtt() {
    return this.mqttEntries.some((entry) => entry.connected);
  }

  _makeEnvelope(type, payload = {}, target = null) {
    this.seq += 1;
    return {
      v: 1,
      id: `${this.clientId}:${this.seq}`,
      from: this.clientId,
      role: this.role,
      sessionId: this.sessionId,
      target,
      ts: Date.now(),
      type,
      payload,
    };
  }

  _sendViaNtfy(raw) {
    if (this.closed || typeof fetch === 'undefined') return;
    fetch(`${NTFY_BASE}/${this.ntfyTopic}`, {
      method: 'POST',
      body: raw,
      keepalive: true,
    }).catch(() => {});
  }

  _sendEnvelope(env, { allowNtfy = true } = {}) {
    if (this.closed) return;
    const raw = JSON.stringify(env);

    if (this.bc) {
      try {
        this.bc.postMessage(env);
      } catch {
        // Ignore closed channel
      }
    }

    if (this.dataConn && this.dataConn.open) {
      try {
        this.dataConn.send(env);
      } catch {
        // Ignore transient DataChannel errors
      }
    }

    for (const entry of this.mqttEntries) {
      if (entry.connected) {
        try {
          entry.client.publish(`oddoreven-hc/v1/rooms/${this.code}`, raw, { qos: 1, retain: false });
        } catch {
          // Ignore transient MQTT errors
        }
      }
    }

    if (allowNtfy) {
      const isHandshake = env.type === 'JOIN_REQ' || env.type === 'WELCOME' || env.type === 'ROOM_FULL' || env.type === 'LEAVE';
      const relayConfirmed = this._hasOpenMqtt() && this.opponentSeenVia.has('relay');
      if (isHandshake || (!this.p2pOpen && !relayConfirmed)) {
        this._sendViaNtfy(raw);
      }
    }
  }

  sendGame(payload) {
    const env = this._makeEnvelope('GAME', payload);
    this._sendEnvelope(env, { allowNtfy: true });
  }

  _updateChannelStatus() {
    const mqttUp = this._hasOpenMqtt();
    let channel = 'local';
    if (this.p2pOpen) channel = 'p2p';
    else if (this.opponentSeenVia.has('relay') && mqttUp) channel = 'relay';
    else if (this.opponentSeenVia.has('ntfy') && this.ntfyConnected) channel = 'ntfy';
    else if (mqttUp) channel = 'relay';
    else if (this.ntfyConnected) channel = 'ntfy';
    else if (this.peerReady) channel = 'p2p-ready';

    this.activeChannel = channel;
    this._emit('onTransport', {
      channel,
      p2pOpen: this.p2pOpen,
      mqttConnected: mqttUp,
      ntfyConnected: this.ntfyConnected,
      peerReady: this.peerReady,
      pingMs: this.pingMs,
    });
  }

  _handleRawEnvelope(env, via, incomingConn = null) {
    if (this.closed || !env || typeof env !== 'object') return;
    if (env.from === this.clientId) return;
    if (env.target && env.target !== this.clientId) return;
    // Ignore replayed ntfy messages older than 15s before this room client started
    if (via === 'ntfy' && typeof env.ts === 'number' && env.ts < this.createdAt - 15000) return;
    if (!env.id || !this._markSeen(env.id)) return;

    const fromActiveOpponent = this.opponent && env.from === this.opponent.clientId;
    const isInitialHandshake = !this.opponent && (env.type === 'JOIN_REQ' || env.type === 'WELCOME');
    if ((fromActiveOpponent || isInitialHandshake) && via) {
      this.opponentSeenVia.add(via);
    }

    if (via === 'p2p' && incomingConn && (!this.opponent || this.opponent.clientId === env.from)) {
      this.dataConn = incomingConn;
      this.p2pOpen = true;
    } else if (via === 'p2p' && !incomingConn && fromActiveOpponent) {
      this.p2pOpen = true;
    }

    if (fromActiveOpponent || isInitialHandshake) {
      this.lastSeenAt = Date.now();
      if (this._staleWarned) {
        this._staleWarned = false;
        this._emit('onConnectionStale', false);
      }
      this._updateChannelStatus();
    }

    if (env.type === 'PING') {
      this._sendEnvelope(
        this._makeEnvelope('PONG', { ts: env.payload?.ts }, env.from),
        { allowNtfy: via === 'ntfy' },
      );
      return;
    }

    if (env.type === 'PONG') {
      if (typeof env.payload?.ts === 'number') {
        this.pingMs = Math.max(1, Date.now() - env.payload.ts);
        this._updateChannelStatus();
      }
      return;
    }

    if (env.type === 'LEAVE') {
      if (this.opponent && env.from === this.opponent.clientId) {
        this._emit('onOpponentLeft', env.payload?.reason || 'Opponent left the room.');
      }
      return;
    }

    if (this.role === 'host') {
      this._handleHostEnvelope(env, via);
    } else {
      this._handleGuestEnvelope(env, via);
    }
  }

  _handleHostEnvelope(env, via) {
    if (env.type === 'JOIN_REQ') {
      const guestName = String(env.payload?.name || 'Challenger').trim().slice(0, 20) || 'Challenger';
      if (!this.opponent) {
        this.opponent = { clientId: env.from, name: guestName };
        this._startHeartbeat();
        this._updateChannelStatus();
        const welcome = this._makeEnvelope(
          'WELCOME',
          {
            hostName: this.name,
            sessionId: this.sessionId,
            snapshot: this.handlers.getHostSnapshot ? this.handlers.getHostSnapshot() : null,
          },
          env.from,
        );
        this._sendEnvelope(welcome);
        this._emit('onOpponentJoined', this.opponent, via);
      } else if (this.opponent.clientId === env.from) {
        const welcome = this._makeEnvelope(
          'WELCOME',
          {
            hostName: this.name,
            sessionId: this.sessionId,
            snapshot: this.handlers.getHostSnapshot ? this.handlers.getHostSnapshot() : null,
          },
          env.from,
        );
        this._sendEnvelope(welcome);
      } else {
        this._sendEnvelope(
          this._makeEnvelope('ROOM_FULL', { reason: 'This room already has 2 players.' }, env.from),
        );
      }
      return;
    }

    if (env.type === 'GAME' && this.opponent && env.from === this.opponent.clientId) {
      if (env.sessionId && env.sessionId !== this.sessionId) return;
      this._emit('onMessage', env.payload);
    }
  }

  _handleGuestEnvelope(env, via) {
    if (env.type === 'ROOM_FULL') {
      this._stopJoinRetry();
      this._emit('onJoinRejected', env.payload?.reason || 'Room is full.');
      return;
    }

    if (env.type === 'WELCOME') {
      if (!this.opponent) {
        this._stopJoinRetry();
        this.sessionId = env.payload?.sessionId || env.sessionId;
        this.opponent = {
          clientId: env.from,
          name: env.payload?.hostName || 'Host',
        };
        this._startHeartbeat();
        this._updateChannelStatus();
        this._emit('onJoined', {
          host: this.opponent,
          snapshot: env.payload?.snapshot || null,
          via,
        });
      }
      return;
    }

    if (env.type === 'GAME' && this.opponent && env.from === this.opponent.clientId) {
      if (env.sessionId && this.sessionId && env.sessionId !== this.sessionId) return;
      this._emit('onMessage', env.payload);
    }
  }

  _setupBroadcastChannel() {
    if (typeof BroadcastChannel === 'undefined') return;
    try {
      this.bc = new BroadcastChannel(`oddoreven-hc-v1-${this.code}`);
      this.bc.onmessage = (event) => {
        this._handleRawEnvelope(event.data, 'local');
      };
    } catch {
      this.bc = null;
    }
  }

  _bindPeerDataConnection(conn, isIncomingHostConn = false) {
    if (!isIncomingHostConn) {
      this.dataConn = conn;
    }
    conn.on('open', () => {
      if (!isIncomingHostConn) {
        this.p2pOpen = true;
        this._updateChannelStatus();
      }
      if (this.role === 'guest' && !this.opponent) {
        this._sendEnvelope(this._makeEnvelope('JOIN_REQ', { name: this.name }), { allowNtfy: false });
      }
    });
    conn.on('data', (data) => {
      if (isIncomingHostConn && this.opponent && data?.from && data.from !== this.opponent.clientId) {
        if (data.type === 'JOIN_REQ') {
          try {
            conn.send(this._makeEnvelope('ROOM_FULL', { reason: 'This room already has 2 players.' }, data.from));
          } catch { /* ignore */ }
        }
        return;
      }
      this._handleRawEnvelope(data, 'p2p', isIncomingHostConn ? conn : null);
    });
    conn.on('close', () => {
      if (this.dataConn === conn) {
        this.dataConn = null;
        this.p2pOpen = false;
        this._updateChannelStatus();
      }
    });
    conn.on('error', () => {
      if (this.dataConn === conn) {
        this.p2pOpen = false;
      }
    });
  }

  _connectAllMqtt() {
    const topic = `oddoreven-hc/v1/rooms/${this.code}`;
    const promises = MQTT_BROKERS.map(
      (url) =>
        new Promise((resolve) => {
          if (this.closed) {
            resolve(false);
            return;
          }

          let settled = false;
          const finish = (ok) => {
            if (!settled) {
              settled = true;
              resolve(ok);
            }
          };

          const entry = { url, client: null, connected: false };
          const client = mqtt.connect(url, {
            clientId: `hc_${this.clientId}_${randomToken(4)}`,
            clean: true,
            connectTimeout: 5500,
            reconnectPeriod: 2000,
            keepalive: 25,
          });
          entry.client = client;
          this.mqttEntries.push(entry);

          const initialTimer = setTimeout(() => finish(false), 5500);

          client.on('connect', () => {
            clearTimeout(initialTimer);
            if (this.closed) {
              client.end(true);
              finish(false);
              return;
            }
            client.subscribe(topic, { qos: 1 }, (err) => {
              if (err) {
                entry.connected = false;
                finish(false);
                return;
              }
              entry.connected = true;
              this._updateChannelStatus();
              if (this.role === 'guest' && !this.opponent) {
                this._sendEnvelope(this._makeEnvelope('JOIN_REQ', { name: this.name }), { allowNtfy: false });
              }
              finish(true);
            });
          });

          client.on('message', (msgTopic, message) => {
            if (msgTopic !== topic) return;
            try {
              const parsed = JSON.parse(message.toString());
              this._handleRawEnvelope(parsed, 'relay');
            } catch {
              // Ignore malformed packets
            }
          });

          client.on('close', () => {
            entry.connected = false;
            if (!this.closed) this._updateChannelStatus();
          });

          client.on('error', () => {
            entry.connected = false;
            finish(false);
          });
        }),
    );

    return Promise.any(promises).catch(() => false);
  }

  _connectNtfy() {
    if (typeof WebSocket === 'undefined') return Promise.resolve(false);

    return new Promise((resolve) => {
      let settled = false;
      const finish = (ok) => {
        if (!settled) {
          settled = true;
          resolve(ok);
        }
      };

      const openSocket = () => {
        if (this.closed) {
          finish(false);
          return;
        }
        if (this.ntfyWs && (this.ntfyWs.readyState === WebSocket.OPEN || this.ntfyWs.readyState === WebSocket.CONNECTING)) {
          return;
        }

        const ws = new WebSocket(`${NTFY_WS_BASE}/${this.ntfyTopic}/ws?since=20s`);
        this.ntfyWs = ws;
        const initTimer = setTimeout(() => finish(false), 5000);

        ws.addEventListener('open', () => {
          clearTimeout(initTimer);
          if (this.closed) {
            try { ws.close(); } catch { /* ignore */ }
            finish(false);
            return;
          }
          this.ntfyConnected = true;
          this._updateChannelStatus();
          if (this.role === 'guest' && !this.opponent) {
            this._sendEnvelope(this._makeEnvelope('JOIN_REQ', { name: this.name }));
          }
          finish(true);
        });

        ws.addEventListener('message', (event) => {
          try {
            const frame = JSON.parse(event.data);
            if (frame?.event !== 'message' || !frame.message) return;
            const env = JSON.parse(frame.message);
            this._handleRawEnvelope(env, 'ntfy');
          } catch {
            // Ignore keepalive or non-JSON frames
          }
        });

        ws.addEventListener('close', () => {
          this.ntfyConnected = false;
          if (this.ntfyWs === ws) this.ntfyWs = null;
          if (!this.closed) {
            this._updateChannelStatus();
            clearTimeout(this._ntfyReconnectTimer);
            this._ntfyReconnectTimer = setTimeout(openSocket, 2000);
          }
        });

        ws.addEventListener('error', () => {
          clearTimeout(initTimer);
          this.ntfyConnected = false;
          finish(false);
        });
      };

      openSocket();
    });
  }

  _setupLifecycleHooks() {
    if (typeof document === 'undefined' || typeof window === 'undefined') return;
    this._onResumeHandler = () => {
      if (this.closed) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;

      if (this.peer && this.peer.disconnected && !this.peer.destroyed) {
        try { this.peer.reconnect(); } catch { /* ignore */ }
      }
      if (!this.ntfyWs || this.ntfyWs.readyState >= WebSocket.CLOSING) {
        this._connectNtfy();
      }
      if (this.role === 'guest' && !this.opponent) {
        this._sendEnvelope(this._makeEnvelope('JOIN_REQ', { name: this.name }));
      }
    };
    document.addEventListener('visibilitychange', this._onResumeHandler);
    window.addEventListener('online', this._onResumeHandler);
  }

  _startHeartbeat() {
    if (this._pingTimer) return;
    this.lastSeenAt = Date.now();
    this._pingTimer = setInterval(() => {
      if (this.closed || !this.opponent) return;
      this._pingCount += 1;
      const relayOk = this._hasOpenMqtt() && this.opponentSeenVia.has('relay');
      const allowNtfy = !this.p2pOpen && !relayOk && this._pingCount % 4 === 0;
      this._sendEnvelope(
        this._makeEnvelope('PING', { ts: Date.now() }, this.opponent.clientId),
        { allowNtfy },
      );
    }, 3000);

    this._watchdogTimer = setInterval(() => {
      if (this.closed || !this.opponent) return;
      const silentMs = Date.now() - this.lastSeenAt;
      if (silentMs > 25000 && !this._staleWarned) {
        this._staleWarned = true;
        this._emit('onConnectionStale', true);
      }
    }, 3000);
  }

  _stopJoinRetry() {
    if (this._joinRetryTimer) {
      clearInterval(this._joinRetryTimer);
      this._joinRetryTimer = null;
    }
  }

  close(reason = 'Left room') {
    if (this.closed) return;
    if (this.opponent) {
      this._sendEnvelope(this._makeEnvelope('LEAVE', { reason }, this.opponent.clientId));
    }
    this.closed = true;
    this._stopJoinRetry();
    if (this._pingTimer) clearInterval(this._pingTimer);
    if (this._watchdogTimer) clearInterval(this._watchdogTimer);
    if (this._ntfyReconnectTimer) clearTimeout(this._ntfyReconnectTimer);

    if (this._onResumeHandler && typeof document !== 'undefined' && typeof window !== 'undefined') {
      document.removeEventListener('visibilitychange', this._onResumeHandler);
      window.removeEventListener('online', this._onResumeHandler);
    }

    if (this.dataConn) {
      try { this.dataConn.close(); } catch { /* ignore */ }
    }
    if (this.peer) {
      try { this.peer.destroy(); } catch { /* ignore */ }
    }
    for (const entry of this.mqttEntries) {
      try { entry.client.end(true); } catch { /* ignore */ }
    }
    if (this.ntfyWs) {
      try { this.ntfyWs.close(); } catch { /* ignore */ }
    }
    if (this.bc) {
      try { this.bc.close(); } catch { /* ignore */ }
    }
  }
}

/**
 * Creates a host room with a unique 5-character room code.
 */
export async function createHostedRoom({ hostName, handlers = {} }) {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const code = generateRoomCode();
    const client = new RoomClient({ role: 'host', code, name: hostName, handlers });
    client._setupBroadcastChannel();
    client._setupLifecycleHooks();

    const mqttPromise = client._connectAllMqtt();
    const ntfyPromise = client._connectNtfy();
    const peerPromise = new Promise((resolve) => {
      let settled = false;
      const finish = (status) => {
        if (!settled) {
          settled = true;
          resolve(status);
        }
      };

      const peer = new Peer(`${PEER_PREFIX}${code}`, {
        debug: 0,
        config: { iceServers: ICE_SERVERS },
      });
      client.peer = peer;

      const timer = setTimeout(() => finish('timeout'), 4500);

      peer.on('open', () => {
        clearTimeout(timer);
        client.peerReady = true;
        client._updateChannelStatus();
        finish('open');
      });

      peer.on('connection', (conn) => {
        client._bindPeerDataConnection(conn, true);
      });

      peer.on('error', (err) => {
        clearTimeout(timer);
        finish(err?.type || 'error');
      });
    });

    const firstStatus = await Promise.race([
      peerPromise.then((res) => ({ kind: 'peer', res })),
      mqttPromise.then((ok) => ({ kind: 'mqtt', ok })),
      ntfyPromise.then((ok) => ({ kind: 'ntfy', ok })),
    ]);

    if (firstStatus.kind === 'peer' && firstStatus.res === 'unavailable-id' && attempt === 0) {
      client.close('Code collision');
      continue;
    }

    // Give relays up to 1.2s to come online if PeerJS resolved/errored early
    if (!client._hasOpenMqtt() && !client.ntfyConnected) {
      await Promise.race([mqttPromise, ntfyPromise, new Promise((r) => setTimeout(r, 1200))]);
    }

    return client;
  }

  throw new Error('Could not allocate a unique room code. Please try again.');
}

/**
 * Joins an existing room by room code (or invite link).
 */
export function joinHostedRoom({ rawCode, guestName, handlers = {} }) {
  const parsed = normalizeRoomCode(rawCode);
  if (!parsed.valid) {
    return Promise.reject(new Error(parsed.reason));
  }

  const code = parsed.code;
  const client = new RoomClient({ role: 'guest', code, name: guestName, handlers });

  return new Promise((resolve, reject) => {
    let settled = false;
    let peerUnavailable = false;
    let timeoutHandle = null;

    const fail = (message) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeoutHandle);
      client.close(message);
      reject(new Error(message));
    };

    const succeed = (info) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeoutHandle);
      resolve({ client, ...info });
    };

    client.handlers = {
      ...handlers,
      onJoined: (info) => {
        handlers.onJoined?.(info);
        succeed(info);
      },
      onJoinRejected: (reason) => {
        handlers.onJoinRejected?.(reason);
        fail(reason);
      },
    };

    client._setupBroadcastChannel();
    client._setupLifecycleHooks();
    client._connectAllMqtt();
    client._connectNtfy();

    const peer = new Peer({
      debug: 0,
      config: { iceServers: ICE_SERVERS },
    });
    client.peer = peer;

    peer.on('open', () => {
      if (client.closed || client.opponent) return;
      const conn = peer.connect(`${PEER_PREFIX}${code}`, { reliable: true });
      client._bindPeerDataConnection(conn);
    });

    peer.on('error', (err) => {
      if (err?.type === 'peer-unavailable') {
        peerUnavailable = true;
      }
    });

    const sendJoin = () => {
      if (!client.closed && !client.opponent) {
        client._sendEnvelope(client._makeEnvelope('JOIN_REQ', { name: client.name }));
      }
    };
    sendJoin();
    client._joinRetryTimer = setInterval(sendJoin, 1100);

    timeoutHandle = setTimeout(() => {
      const relaysUp = client._hasOpenMqtt() || client.ntfyConnected;
      const hint =
        peerUnavailable && relaysUp
          ? `No active room found for code "${code}". Make sure the host still has the room open and double-check the code.`
          : `Timed out connecting to room "${code}". Make sure the host still has the room tab open and both players are online.`;
      fail(hint);
    }, 16000);
  });
}
