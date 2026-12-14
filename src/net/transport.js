import Peer from 'peerjs';
import mqtt from 'mqtt';
import { generateRoomCode, normalizeRoomCode } from './roomCode.js';

const PEER_PREFIX = 'oddoreven-hc-v1-';
const MQTT_BROKERS = [
  'wss://broker.emqx.io:8084/mqtt',
  'wss://broker.hivemq.com:8884/mqtt',
];
const ICE_SERVERS = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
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
 * - PeerJS WebRTC DataChannel (direct P2P)
 * - MQTT over WSS (firewall & strict-NAT fallback)
 * Deduplicates envelopes across channels so delivery is both reliable and fast.
 */
export class RoomClient {
  constructor({ role, code, name, handlers = {} }) {
    this.role = role; // 'host' | 'guest'
    this.code = code;
    this.name = name;
    this.clientId = `${role}-${randomToken(8)}`;
    this.sessionId = role === 'host' ? randomToken(10) : null;
    this.handlers = handlers;

    this.seq = 0;
    this.seenIds = new Set();
    this.seenOrder = [];
    this.closed = false;

    this.bc = null;
    this.peer = null;
    this.dataConn = null;
    this.mqttClient = null;
    this.mqttTopic = `oddoreven-hc/v1/rooms/${this.code}`;
    this.mqttConnected = false;
    this.peerReady = false;
    this.p2pOpen = false;

    this.opponent = null; // { clientId, name }
    this.activeChannel = null; // 'local' | 'p2p' | 'relay'
    this.lastSeenAt = 0;
    this.pingMs = null;

    this._pingTimer = null;
    this._joinRetryTimer = null;
    this._watchdogTimer = null;
    this._staleWarned = false;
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

  _makeEnvelope(type, payload = {}, target = null) {
    this.seq += 1;
    return {
      v: 1,
      id: `${this.clientId}:${this.seq}`,
      from: this.clientId,
      role: this.role,
      sessionId: this.sessionId,
      target,
      type,
      payload,
    };
  }

  _sendEnvelope(env) {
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

    if (this.mqttClient && this.mqttConnected) {
      try {
        this.mqttClient.publish(this.mqttTopic, raw, { qos: 1, retain: false });
      } catch {
        // Ignore transient MQTT publish errors
      }
    }
  }

  sendGame(payload) {
    const env = this._makeEnvelope('GAME', payload);
    this._sendEnvelope(env);
  }

  _updateChannelStatus() {
    let channel = this.activeChannel;
    if (this.p2pOpen) channel = 'p2p';
    else if (this.mqttConnected) channel = channel || 'relay';
    else if (this.peerReady) channel = channel || 'p2p-ready';
    this.activeChannel = channel;
    this._emit('onTransport', {
      channel: this.activeChannel || 'local',
      p2pOpen: this.p2pOpen,
      mqttConnected: this.mqttConnected,
      peerReady: this.peerReady,
      pingMs: this.pingMs,
    });
  }

  _handleRawEnvelope(env, via, incomingConn = null) {
    if (this.closed || !env || typeof env !== 'object') return;
    if (env.from === this.clientId) return;
    if (env.target && env.target !== this.clientId) return;
    if (!env.id || !this._markSeen(env.id)) return;

    this.lastSeenAt = Date.now();
    if (this._staleWarned) {
      this._staleWarned = false;
      this._emit('onConnectionStale', false);
    }

    if (via === 'p2p' && incomingConn && (!this.opponent || this.opponent.clientId === env.from)) {
      this.dataConn = incomingConn;
      this.p2pOpen = true;
      this.activeChannel = 'p2p';
    } else if (via === 'p2p' && !incomingConn) {
      this.p2pOpen = true;
      this.activeChannel = 'p2p';
    } else if (!this.p2pOpen) {
      this.activeChannel = via;
    }

    if (env.type === 'PING') {
      this._sendEnvelope(
        this._makeEnvelope('PONG', { ts: env.payload?.ts }, env.from),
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
        // Re-handshake from same opponent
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
        this._sendEnvelope(this._makeEnvelope('JOIN_REQ', { name: this.name }));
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

  _connectMqtt(brokerIndex = 0) {
    return new Promise((resolve) => {
      if (this.closed || brokerIndex >= MQTT_BROKERS.length) {
        resolve(false);
        return;
      }

      const url = MQTT_BROKERS[brokerIndex];
      let settled = false;
      const done = (ok) => {
        if (!settled) {
          settled = true;
          resolve(ok);
        }
      };

      const client = mqtt.connect(url, {
        clientId: `hc_${this.clientId}_${randomToken(4)}`,
        clean: true,
        connectTimeout: 4500,
        reconnectPeriod: 0,
      });

      const fallbackTimer = setTimeout(() => {
        if (!this.mqttConnected && !this.closed) {
          try { client.end(true); } catch { /* ignore */ }
          this._connectMqtt(brokerIndex + 1).then(done);
        }
      }, 4500);

      client.on('connect', () => {
        clearTimeout(fallbackTimer);
        if (this.closed) {
          client.end(true);
          done(false);
          return;
        }
        this.mqttClient = client;
        client.subscribe(this.mqttTopic, { qos: 1 }, (err) => {
          if (err) {
            this.mqttConnected = false;
            this._connectMqtt(brokerIndex + 1).then(done);
            return;
          }
          this.mqttConnected = true;
          this._updateChannelStatus();
          if (this.role === 'guest' && !this.opponent) {
            this._sendEnvelope(this._makeEnvelope('JOIN_REQ', { name: this.name }));
          }
          done(true);
        });
      });

      client.on('message', (topic, message) => {
        if (topic !== this.mqttTopic) return;
        try {
          const parsed = JSON.parse(message.toString());
          this._handleRawEnvelope(parsed, 'relay');
        } catch {
          // Ignore malformed payloads
        }
      });

      client.on('error', () => {
        clearTimeout(fallbackTimer);
        if (!this.mqttConnected) {
          try { client.end(true); } catch { /* ignore */ }
          this._connectMqtt(brokerIndex + 1).then(done);
        }
      });

      client.on('close', () => {
        if (this.mqttClient === client) {
          this.mqttConnected = false;
        }
      });
    });
  }

  _startHeartbeat() {
    if (this._pingTimer) return;
    this.lastSeenAt = Date.now();
    this._pingTimer = setInterval(() => {
      if (this.closed || !this.opponent) return;
      this._sendEnvelope(this._makeEnvelope('PING', { ts: Date.now() }, this.opponent.clientId));
    }, 3000);

    this._watchdogTimer = setInterval(() => {
      if (this.closed || !this.opponent) return;
      const silentMs = Date.now() - this.lastSeenAt;
      if (silentMs > 12000 && !this._staleWarned) {
        this._staleWarned = true;
        this._emit('onConnectionStale', true);
      }
    }, 2000);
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
    if (this.dataConn) {
      try { this.dataConn.close(); } catch { /* ignore */ }
    }
    if (this.peer) {
      try { this.peer.destroy(); } catch { /* ignore */ }
    }
    if (this.mqttClient) {
      try { this.mqttClient.end(true); } catch { /* ignore */ }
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

    const mqttPromise = client._connectMqtt(0);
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
    ]);

    if (firstStatus.kind === 'peer' && firstStatus.res === 'unavailable-id' && attempt === 0) {
      client.close('Code collision');
      continue;
    }

    // Wait briefly for either transport to report ready before showing room
    if (firstStatus.kind === 'peer' && firstStatus.res !== 'open') {
      await Promise.race([mqttPromise, new Promise((r) => setTimeout(r, 1200))]);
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
    client._connectMqtt(0);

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

    // Immediate send on BroadcastChannel + periodic retry across active channels
    const sendJoin = () => {
      if (!client.closed && !client.opponent) {
        client._sendEnvelope(client._makeEnvelope('JOIN_REQ', { name: client.name }));
      }
    };
    sendJoin();
    client._joinRetryTimer = setInterval(sendJoin, 1100);

    timeoutHandle = setTimeout(() => {
      const hint = peerUnavailable
        ? `No active room found for code "${code}". Check with your friend that the room is open.`
        : `Timed out connecting to room "${code}". Check your network or verify the code.`;
      fail(hint);
    }, 9000);
  });
}
