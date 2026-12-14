import {
  PHASES,
  getOtherSide,
  validateNumber,
  createMatchState,
  applyTossCall,
  resolveTossThrow,
  applyBatBowlChoice,
  resolveBall,
  startSecondInnings,
  startRematch,
} from '../engine/rules.js';
import {
  generateSalt,
  computeCommitment,
  verifyCommitment,
} from '../engine/crypto.js';
import { pickCpuNumber } from '../engine/bot.js';
import { createHostedRoom, joinHostedRoom } from '../net/transport.js';

export const SCREENS = {
  HOME: 'HOME',
  ROOM_LOBBY: 'ROOM_LOBBY',
  MATCH: 'MATCH',
};

export class GameController {
  constructor({ onChange, onSound, onReaction } = {}) {
    this.onChange = onChange || (() => {});
    this.onSound = onSound || (() => {});
    this.onReaction = onReaction || (() => {});

    this.screen = SCREENS.HOME;
    this.mode = null; // 'pvp' | 'cpu'
    this.mySide = 'host'; // 'host' | 'guest'

    this.roomClient = null;
    this.roomCode = '';
    this.roomSettings = { wickets: 1, turnSeconds: 0 };
    this.hostName = 'Player 1';
    this.guestName = '';
    this.opponentJoined = false;
    this.transportInfo = { channel: 'local', p2pOpen: false, mqttConnected: false, pingMs: null };
    this.connectionWarning = '';
    this.busyAction = '';
    this.errorBanner = '';

    this.match = null;
    this.localPick = null; // { roundId, value, salt, commit, revealSent }
    this.remotePackets = new Map(); // roundId -> { commit, reveal }
    this.resolvingRound = false;
    this.shakingHands = false;
    this.rematchReady = { host: false, guest: false };

    this._shotClockLeft = 0;
    this._shotClockTimer = null;
    this._breakCountdown = 0;
    this._breakTimer = null;
    this._cpuTimer = null;
    this._shakeTimer = null;
  }

  _notify() {
    this.onChange(this.getViewModel());
  }

  getViewModel() {
    const roundId = this.match?.roundId || '';
    const remoteForRound = roundId ? this.remotePackets.get(roundId) : null;
    return {
      screen: this.screen,
      mode: this.mode,
      mySide: this.mySide,
      opponentSide: getOtherSide(this.mySide),
      roomCode: this.roomCode,
      roomSettings: this.roomSettings,
      hostName: this.hostName,
      guestName: this.guestName,
      opponentJoined: this.opponentJoined,
      transportInfo: this.transportInfo,
      connectionWarning: this.connectionWarning,
      busyAction: this.busyAction,
      errorBanner: this.errorBanner,
      match: this.match,
      localLocked: Boolean(this.localPick && this.localPick.roundId === roundId),
      localPickValue: this.localPick && this.localPick.roundId === roundId ? this.localPick.value : null,
      remoteLocked: Boolean(remoteForRound?.commit),
      shakingHands: this.shakingHands,
      shotClockLeft: this._shotClockLeft,
      breakCountdown: this._breakCountdown,
      rematchReady: { ...this.rematchReady },
    };
  }

  clearError() {
    this.errorBanner = '';
    this._notify();
  }

  _clearTimers() {
    if (this._shotClockTimer) {
      clearInterval(this._shotClockTimer);
      this._shotClockTimer = null;
    }
    if (this._breakTimer) {
      clearInterval(this._breakTimer);
      this._breakTimer = null;
    }
    if (this._cpuTimer) {
      clearTimeout(this._cpuTimer);
      this._cpuTimer = null;
    }
    if (this._shakeTimer) {
      clearTimeout(this._shakeTimer);
      this._shakeTimer = null;
    }
    this._shotClockLeft = 0;
    this._breakCountdown = 0;
  }

  _resetMatchTransient() {
    this.localPick = null;
    this.remotePackets.clear();
    this.resolvingRound = false;
    this.shakingHands = false;
    this.rematchReady = { host: false, guest: false };
    this._clearTimers();
  }

  async createPvpRoom({ playerName, wickets = 1, turnSeconds = 0 }) {
    this.leaveToHome(false);
    this.busyAction = 'Creating room...';
    this.errorBanner = '';
    this._notify();

    try {
      const cleanName = String(playerName || 'Player 1').trim().slice(0, 20) || 'Player 1';
      this.mode = 'pvp';
      this.mySide = 'host';
      this.hostName = cleanName;
      this.guestName = '';
      this.opponentJoined = false;
      this.roomSettings = { wickets: Number(wickets) || 1, turnSeconds: Number(turnSeconds) || 0 };

      const client = await createHostedRoom({
        hostName: cleanName,
        handlers: this._buildTransportHandlers(),
      });

      this.roomClient = client;
      this.roomCode = client.code;
      this.screen = SCREENS.ROOM_LOBBY;
      this.busyAction = '';
      this._notify();
    } catch (err) {
      this.busyAction = '';
      this.errorBanner = err?.message || 'Failed to create room.';
      this._notify();
    }
  }

  async joinPvpRoom({ playerName, rawCode }) {
    this.leaveToHome(false);
    this.busyAction = 'Joining room...';
    this.errorBanner = '';
    this._notify();

    try {
      const cleanName = String(playerName || 'Challenger').trim().slice(0, 20) || 'Challenger';
      this.mode = 'pvp';
      this.mySide = 'guest';
      this.guestName = cleanName;

      const { client, host, snapshot } = await joinHostedRoom({
        rawCode,
        guestName: cleanName,
        handlers: this._buildTransportHandlers(),
      });

      this.roomClient = client;
      this.roomCode = client.code;
      this.hostName = host.name;
      this.opponentJoined = true;
      this.busyAction = '';

      if (snapshot?.match) {
        this.roomSettings = snapshot.roomSettings || this.roomSettings;
        this._applySyncedMatch(snapshot.match);
      } else {
        this.roomSettings = snapshot?.roomSettings || this.roomSettings;
        this.screen = SCREENS.ROOM_LOBBY;
        this._notify();
      }
    } catch (err) {
      this.busyAction = '';
      this.mode = null;
      this.errorBanner = err?.message || 'Could not join room.';
      this._notify();
    }
  }

  startCpuMatch({ playerName, wickets = 1, turnSeconds = 0 }) {
    this.leaveToHome(false);
    const cleanName = String(playerName || 'You').trim().slice(0, 20) || 'You';
    this.mode = 'cpu';
    this.mySide = 'host';
    this.hostName = cleanName;
    this.guestName = 'WillowBot';
    this.opponentJoined = true;
    this.roomSettings = { wickets: Number(wickets) || 1, turnSeconds: Number(turnSeconds) || 0 };

    this.match = createMatchState({
      hostName: cleanName,
      guestName: 'WillowBot',
      wickets: this.roomSettings.wickets,
      turnSeconds: this.roomSettings.turnSeconds,
      tossCaller: 'host',
    });
    this.screen = SCREENS.MATCH;
    this._onMatchPhaseEntered();
    this._notify();
  }

  _buildTransportHandlers() {
    return {
      getHostSnapshot: () => ({
        roomSettings: this.roomSettings,
        match: this.match,
      }),
      onTransport: (info) => {
        this.transportInfo = info;
        this._notify();
      },
      onOpponentJoined: (opponent) => {
        this.guestName = opponent.name;
        this.opponentJoined = true;
        this.connectionWarning = '';
        this.onSound('lock');
        this._notify();
      },
      onConnectionStale: (isStale) => {
        this.connectionWarning = isStale
          ? 'Connection looks quiet — waiting for opponent signal...'
          : '';
        this._notify();
      },
      onOpponentLeft: (reason) => {
        this.connectionWarning = reason || 'Opponent left the room.';
        this.opponentJoined = false;
        this._clearTimers();
        this._notify();
      },
      onMessage: (msg) => {
        this._handleRemoteGameMessage(msg);
      },
    };
  }

  startPvpMatch() {
    if (this.mode !== 'pvp' || this.mySide !== 'host' || !this.opponentJoined) return;
    this._resetMatchTransient();
    const state = createMatchState({
      hostName: this.hostName,
      guestName: this.guestName,
      wickets: this.roomSettings.wickets,
      turnSeconds: this.roomSettings.turnSeconds,
      tossCaller: 'guest',
      matchNumber: 1,
    });
    this.match = state;
    this.screen = SCREENS.MATCH;
    this.roomClient?.sendGame({ type: 'MATCH_START', state, roomSettings: this.roomSettings });
    this.onSound('tap');
    this._onMatchPhaseEntered();
    this._notify();
  }

  _applySyncedMatch(state) {
    this._resetMatchTransient();
    this.match = state;
    this.screen = SCREENS.MATCH;
    this._onMatchPhaseEntered();
    this._notify();
  }

  chooseTossCall(choice) {
    if (!this.match || this.match.phase !== PHASES.TOSS_CALL) return;
    if (this.match.toss.caller !== this.mySide) return;

    this.match = applyTossCall(this.match, this.mySide, choice);
    this.onSound('lock');
    if (this.mode === 'pvp') {
      this.roomClient?.sendGame({ type: 'TOSS_CALL', call: choice });
    }
    this._onMatchPhaseEntered();
    this._notify();
  }

  chooseBatBowl(choice) {
    if (!this.match || this.match.phase !== PHASES.BAT_BOWL_CHOICE) return;
    if (this.match.toss.winner !== this.mySide) return;

    this.match = applyBatBowlChoice(this.match, this.mySide, choice);
    this.onSound('lock');
    if (this.mode === 'pvp') {
      this.roomClient?.sendGame({ type: 'BAT_BOWL_CHOICE', choice });
    }
    this._onMatchPhaseEntered();
    this._notify();
  }

  async pickNumber(num) {
    if (!this.match || !validateNumber(num)) return;
    const phase = this.match.phase;
    if (phase !== PHASES.TOSS_THROW && phase !== PHASES.INNINGS_1 && phase !== PHASES.INNINGS_2) return;
    if (this.resolvingRound) return;

    const roundId = this.match.roundId;
    if (this.localPick && this.localPick.roundId === roundId) return; // Already locked in

    const salt = generateSalt();
    const commit = await computeCommitment(roundId, this.mySide, num, salt);
    this.localPick = {
      roundId,
      value: num,
      salt,
      commit,
      revealSent: false,
    };
    this.onSound('lock');
    this._notify();

    if (this.mode === 'cpu') {
      const cpuVal = pickCpuNumber(this.match, 'guest');
      this._triggerShakeAndResolve(roundId, num, cpuVal);
      return;
    }

    this.roomClient?.sendGame({
      type: 'COMMIT',
      roundId,
      commit,
    });
    await this._checkPvpRoundProgress();
  }

  continueToSecondInnings() {
    if (!this.match || this.match.phase !== PHASES.INNINGS_BREAK) return;
    this._clearTimers();
    this.match = startSecondInnings(this.match);
    this.onSound('tap');
    if (this.mode === 'pvp') {
      this.roomClient?.sendGame({ type: 'START_INNINGS_2', matchNumber: this.match.matchNumber });
    }
    this._onMatchPhaseEntered();
    this._notify();
  }

  requestRematch() {
    if (!this.match || this.match.phase !== PHASES.MATCH_OVER) return;
    this.onSound('tap');

    if (this.mode === 'cpu') {
      this._resetMatchTransient();
      this.match = startRematch(this.match);
      this._onMatchPhaseEntered();
      this._notify();
      return;
    }

    this.rematchReady[this.mySide] = true;
    this.roomClient?.sendGame({ type: 'REMATCH_READY', matchNumber: this.match.matchNumber });
    this._maybeStartPvpRematch();
    this._notify();
  }

  sendReaction(emoji, label) {
    this.onSound('tap');
    this.onReaction({ side: this.mySide, emoji, label });
    if (this.mode === 'pvp') {
      this.roomClient?.sendGame({ type: 'REACTION', emoji, label });
    }
  }

  _maybeStartPvpRematch() {
    if (this.mySide === 'host' && this.rematchReady.host && this.rematchReady.guest) {
      const nextState = startRematch(this.match);
      this.roomClient?.sendGame({ type: 'MATCH_START', state: nextState, roomSettings: this.roomSettings });
      this._applySyncedMatch(nextState);
    }
  }

  async _handleRemoteGameMessage(msg) {
    if (!msg || typeof msg !== 'object') return;

    switch (msg.type) {
      case 'MATCH_START': {
        if (msg.roomSettings) this.roomSettings = msg.roomSettings;
        this._applySyncedMatch(msg.state);
        break;
      }

      case 'TOSS_CALL': {
        if (this.match?.phase === PHASES.TOSS_CALL && this.match.toss.caller === getOtherSide(this.mySide)) {
          this.match = applyTossCall(this.match, this.match.toss.caller, msg.call);
          this.onSound('tap');
          this._onMatchPhaseEntered();
          this._notify();
        }
        break;
      }

      case 'BAT_BOWL_CHOICE': {
        if (this.match?.phase === PHASES.BAT_BOWL_CHOICE && this.match.toss.winner === getOtherSide(this.mySide)) {
          this.match = applyBatBowlChoice(this.match, this.match.toss.winner, msg.choice);
          this.onSound('tap');
          this._onMatchPhaseEntered();
          this._notify();
        }
        break;
      }

      case 'COMMIT': {
        const { roundId, commit } = msg;
        if (!roundId || !commit) return;
        const entry = this.remotePackets.get(roundId) || { commit: null, reveal: null };
        entry.commit = commit;
        this.remotePackets.set(roundId, entry);
        this.onSound('tap');
        this._notify();
        await this._checkPvpRoundProgress();
        break;
      }

      case 'REVEAL': {
        const { roundId, value, salt } = msg;
        if (!roundId) return;
        const entry = this.remotePackets.get(roundId) || { commit: null, reveal: null };
        entry.reveal = { value, salt };
        this.remotePackets.set(roundId, entry);
        await this._checkPvpRoundProgress();
        break;
      }

      case 'START_INNINGS_2': {
        if (this.match?.phase === PHASES.INNINGS_BREAK && this.match.matchNumber === msg.matchNumber) {
          this._clearTimers();
          this.match = startSecondInnings(this.match);
          this.onSound('tap');
          this._onMatchPhaseEntered();
          this._notify();
        }
        break;
      }

      case 'REMATCH_READY': {
        if (this.match?.phase === PHASES.MATCH_OVER && this.match.matchNumber === msg.matchNumber) {
          this.rematchReady[getOtherSide(this.mySide)] = true;
          this.onSound('tap');
          this._maybeStartPvpRematch();
          this._notify();
        }
        break;
      }

      case 'REACTION': {
        this.onReaction({
          side: getOtherSide(this.mySide),
          emoji: msg.emoji,
          label: msg.label,
        });
        break;
      }

      default:
        break;
    }
  }

  async _checkPvpRoundProgress() {
    if (!this.match || this.resolvingRound) return;
    const roundId = this.match.roundId;
    if (!this.localPick || this.localPick.roundId !== roundId) return;

    const remote = this.remotePackets.get(roundId);
    if (!remote?.commit) return;

    // Both committed: reveal our move now!
    if (!this.localPick.revealSent) {
      this.localPick.revealSent = true;
      this.roomClient?.sendGame({
        type: 'REVEAL',
        roundId,
        value: this.localPick.value,
        salt: this.localPick.salt,
      });
    }

    if (!remote.reveal) return;

    const opponentSide = getOtherSide(this.mySide);
    const valid = await verifyCommitment(
      remote.commit,
      roundId,
      opponentSide,
      remote.reveal.value,
      remote.reveal.salt,
    );

    if (!valid || !validateNumber(remote.reveal.value)) {
      this.errorBanner = 'Commitment verification failed — invalid opponent reveal rejected.';
      this._notify();
      return;
    }

    const hostNum = this.mySide === 'host' ? this.localPick.value : remote.reveal.value;
    const guestNum = this.mySide === 'guest' ? this.localPick.value : remote.reveal.value;
    this._triggerShakeAndResolve(roundId, hostNum, guestNum);
  }

  _triggerShakeAndResolve(roundId, hostNum, guestNum) {
    if (this.resolvingRound || !this.match || this.match.roundId !== roundId) return;
    this.resolvingRound = true;
    this.shakingHands = true;
    if (this._shotClockTimer) {
      clearInterval(this._shotClockTimer);
      this._shotClockTimer = null;
      this._shotClockLeft = 0;
    }
    this.onSound('tick');
    this._notify();

    this._shakeTimer = setTimeout(() => {
      this.shakingHands = false;
      this.resolvingRound = false;
      if (!this.match || this.match.roundId !== roundId) return;

      if (this.match.phase === PHASES.TOSS_THROW) {
        this.match = resolveTossThrow(this.match, hostNum, guestNum);
        this.onSound('tap');
      } else if (this.match.phase === PHASES.INNINGS_1 || this.match.phase === PHASES.INNINGS_2) {
        this.match = resolveBall(this.match, hostNum, guestNum);
        const ev = this.match.lastEvent;
        if (this.match.phase === PHASES.MATCH_OVER) {
          if (this.match.result?.winner === this.mySide) {
            this.onSound('win');
          } else if (ev?.isOut) {
            this.onSound('wicket');
          } else {
            this.onSound('run', ev?.runsScored || 1);
          }
        } else if (ev?.isOut) {
          this.onSound('wicket');
        } else {
          this.onSound('run', ev?.runsScored || 1);
        }
      }

      this.localPick = null;
      this._onMatchPhaseEntered();
      this._notify();
    }, 360);
  }

  _onMatchPhaseEntered() {
    this._clearTimers();
    if (!this.match) return;
    const phase = this.match.phase;

    // CPU auto-choices during Toss Call & Bat/Bowl choice
    if (this.mode === 'cpu') {
      if (phase === PHASES.TOSS_CALL && this.match.toss.caller === 'guest') {
        this._cpuTimer = setTimeout(() => {
          const call = Math.random() < 0.5 ? 'ODD' : 'EVEN';
          this.match = applyTossCall(this.match, 'guest', call);
          this.onSound('tap');
          this._onMatchPhaseEntered();
          this._notify();
        }, 550);
        return;
      }
      if (phase === PHASES.BAT_BOWL_CHOICE && this.match.toss.winner === 'guest') {
        this._cpuTimer = setTimeout(() => {
          const choice = Math.random() < 0.55 ? 'BAT' : 'BOWL';
          this.match = applyBatBowlChoice(this.match, 'guest', choice);
          this.onSound('tap');
          this._onMatchPhaseEntered();
          this._notify();
        }, 650);
        return;
      }
    }

    // Innings Break auto-continue countdown (4s)
    if (phase === PHASES.INNINGS_BREAK) {
      this._breakCountdown = 4;
      this._breakTimer = setInterval(() => {
        this._breakCountdown -= 1;
        if (this._breakCountdown <= 0) {
          clearInterval(this._breakTimer);
          this._breakTimer = null;
          if (this.mode === 'cpu' || this.mySide === 'host') {
            this.continueToSecondInnings();
          }
        } else {
          this._notify();
        }
      }, 1000);
      return;
    }

    // Optional Shot Clock during active selection phases
    const limit = this.match.settings.turnSeconds;
    const needsPick =
      phase === PHASES.TOSS_THROW ||
      phase === PHASES.INNINGS_1 ||
      phase === PHASES.INNINGS_2 ||
      (phase === PHASES.TOSS_CALL && this.match.toss.caller === this.mySide) ||
      (phase === PHASES.BAT_BOWL_CHOICE && this.match.toss.winner === this.mySide);

    if (limit > 0 && needsPick) {
      this._shotClockLeft = limit;
      this._shotClockTimer = setInterval(() => {
        this._shotClockLeft -= 1;
        if (this._shotClockLeft <= 0) {
          clearInterval(this._shotClockTimer);
          this._shotClockTimer = null;
          this._autoTimeoutMove();
        } else {
          this._notify();
        }
      }, 1000);
    }
  }

  _autoTimeoutMove() {
    if (!this.match) return;
    const phase = this.match.phase;
    if (phase === PHASES.TOSS_CALL && this.match.toss.caller === this.mySide) {
      this.chooseTossCall(Math.random() < 0.5 ? 'ODD' : 'EVEN');
    } else if (phase === PHASES.BAT_BOWL_CHOICE && this.match.toss.winner === this.mySide) {
      this.chooseBatBowl('BAT');
    } else if (
      (phase === PHASES.TOSS_THROW || phase === PHASES.INNINGS_1 || phase === PHASES.INNINGS_2) &&
      (!this.localPick || this.localPick.roundId !== this.match.roundId)
    ) {
      const randomNum = Math.floor(Math.random() * 6) + 1;
      this.pickNumber(randomNum);
    }
  }

  leaveToHome(notify = true) {
    this._resetMatchTransient();
    if (this.roomClient) {
      this.roomClient.close('Left room');
      this.roomClient = null;
    }
    this.screen = SCREENS.HOME;
    this.mode = null;
    this.match = null;
    this.roomCode = '';
    this.opponentJoined = false;
    this.connectionWarning = '';
    this.busyAction = '';
    if (notify) this._notify();
  }
}
