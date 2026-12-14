import './styles/main.css';
import { NUMBERS, GESTURES, PHASES } from './engine/rules.js';
import { buildInviteUrl, normalizeRoomCode } from './net/roomCode.js';
import { renderHandSvg } from './ui/hands.js';
import { sfx } from './ui/audio.js';
import { GameController, SCREENS } from './game/controller.js';
import { Stadium3DStage } from './three/stadiumScene.js';

const appEl = document.getElementById('app');
const bg3dRoot = document.getElementById('bg-3d-root');

const stage3d = new Stadium3DStage();
stage3d.mountTo(bg3dRoot);

const ui = {
  playerName: localStorage.getItem('hc_player_name') || '',
  wickets: Number(localStorage.getItem('hc_wickets')) || 1,
  turnSeconds: Number(localStorage.getItem('hc_turn_seconds')) || 0,
  motionEnabled: localStorage.getItem('hc_motion') !== '0',
  joinCode: '',
  showRulesModal: false,
  toastText: '',
  toastTimer: null,
  reactions: { host: null, guest: null },
  reactionTimers: { host: null, guest: null },
  lastRenderedScreen: null,
  lastEventRef: null,
};

stage3d.setMotionEnabled(ui.motionEnabled);

// Check ?room=XXXXX invite parameter on load
const urlParams = new URLSearchParams(window.location.search);
const invitedRoom = urlParams.get('room');
if (invitedRoom) {
  const parsed = normalizeRoomCode(invitedRoom);
  ui.joinCode = parsed.valid ? parsed.code : invitedRoom.toUpperCase().slice(0, 10);
}

function escapeHtml(text) {
  return String(text ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function showToast(msg) {
  ui.toastText = msg;
  if (ui.toastTimer) clearTimeout(ui.toastTimer);
  ui.toastTimer = setTimeout(() => {
    ui.toastText = '';
    render(controller.getViewModel());
  }, 2200);
  render(controller.getViewModel());
}

const controller = new GameController({
  onChange: (vm) => render(vm),
  onSound: (kind, arg) => {
    if (kind === 'tap') sfx.playTap();
    else if (kind === 'lock') sfx.playLock();
    else if (kind === 'tick') sfx.playTick();
    else if (kind === 'run') sfx.playRun(arg);
    else if (kind === 'wicket') sfx.playWicket();
    else if (kind === 'win') sfx.playWin();
  },
  onReaction: ({ side, emoji, label }) => {
    ui.reactions[side] = `${emoji} ${label}`;
    if (ui.reactionTimers[side]) clearTimeout(ui.reactionTimers[side]);
    ui.reactionTimers[side] = setTimeout(() => {
      ui.reactions[side] = null;
      render(controller.getViewModel());
    }, 2300);
    render(controller.getViewModel());
  },
});

window.addEventListener('beforeunload', () => {
  controller.roomClient?.close('Tab closed');
  stage3d.dispose();
});

// Keyboard shortcuts 1..6 for speedy desktop throws
window.addEventListener('keydown', (e) => {
  const tag = e.target?.tagName;
  if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
  if (ui.showRulesModal && e.key === 'Escape') {
    ui.showRulesModal = false;
    render(controller.getViewModel());
    return;
  }
  const num = Number(e.key);
  if (num >= 1 && num <= 6) {
    controller.pickNumber(num);
  }
});

function formatTransportPill(vm) {
  if (vm.mode === 'cpu') return `<span class="pill pill-sky">🤖 Solo vs CPU</span>`;
  const { channel, pingMs } = vm.transportInfo || {};
  const label =
    channel === 'p2p'
      ? '⚡ Direct P2P'
      : channel === 'relay'
        ? '🌐 Live Relay'
        : channel === 'ntfy'
          ? '🛡️ HTTPS Relay'
          : channel === 'p2p-ready'
            ? '⚡ Room Live'
            : '🖥️ Local Ready';
  const ping = pingMs ? ` · ${pingMs}ms` : '';
  return `<span class="pill pill-green">${label}${ping}</span>`;
}

function renderTopBar(vm) {
  const muteLabel = sfx.muted ? '🔇' : '🔊';
  const motionLabel = ui.motionEnabled ? '✨ 3D' : '🌙 Calm';
  const backBtn =
    vm.screen !== SCREENS.HOME
      ? `<button class="ghost-btn" data-action="leave-home">← Leave</button>`
      : '';
  return `
    <header class="topbar">
      <div class="brand">
        <div class="brand-badge">🏏</div>
        <div>
          <div class="brand-title">HAND CRICKET <span style="color:var(--gold)">1–6</span></div>
          <div class="brand-sub">3D Odd or Even · PvP</div>
        </div>
      </div>
      <div class="topbar-actions">
        ${backBtn}
        <button class="icon-btn" data-action="toggle-motion" title="Toggle 3D motion intensity">${motionLabel}</button>
        <button class="icon-btn" data-action="open-rules">📖 Rules</button>
        <button class="icon-btn" data-action="toggle-mute" aria-label="Toggle sound">${muteLabel}</button>
      </div>
    </header>
  `;
}

function renderHome(vm) {
  const inviteNotice = invitedRoom
    ? `<div class="pill pill-gold" style="margin-top:8px">🎟️ Room code <strong>${escapeHtml(ui.joinCode)}</strong> pre-filled from invite link!</div>`
    : '';

  const gestureCards = NUMBERS.map(
    (n) => `
      <div class="gesture-chip">
        ${renderHandSvg(n, { size: 42 })}
        <span>${n}</span>
        <small>${escapeHtml(GESTURES[n].tag)}</small>
      </div>
    `,
  ).join('');

  return `
    <section class="hero-header motion-enter">
      <div class="hero-kicker">✋ 3D Floodlit Pitch · Numbers 1 to 6</div>
      <h1 class="hero-title">Classic <span>Odd or Even</span> Hand Cricket</h1>
      <p class="hero-sub">
        Create a 2-player PvP room, share your 5-letter code, toss the 3D coin, and throw fingers 1–6
        to smash sixes or shatter your opponent's stumps.
      </p>
      ${inviteNotice}
    </section>

    <section class="home-grid motion-enter">
      <div class="panel ${invitedRoom ? '' : 'panel-highlight'}">
        <div class="panel-header">
          <h2 class="panel-title">🏟️ Create Room</h2>
          <span class="pill pill-gold">Host 2P Match</span>
        </div>
        <div class="field">
          <label for="host-name">Your Name</label>
          <input
            id="host-name"
            class="input"
            type="text"
            maxlength="20"
            placeholder="e.g. Virat"
            value="${escapeHtml(ui.playerName)}"
            data-input="player-name"
          />
        </div>
        <div class="row-2">
          <div class="field">
            <label for="wickets-select">Wickets</label>
            <select id="wickets-select" class="select" data-input="wickets">
              <option value="1" ${ui.wickets === 1 ? 'selected' : ''}>1 Wkt (Classic)</option>
              <option value="3" ${ui.wickets === 3 ? 'selected' : ''}>3 Wickets</option>
              <option value="5" ${ui.wickets === 5 ? 'selected' : ''}>5 Wickets</option>
            </select>
          </div>
          <div class="field">
            <label for="clock-select">Shot Clock</label>
            <select id="clock-select" class="select" data-input="turn-seconds">
              <option value="0" ${ui.turnSeconds === 0 ? 'selected' : ''}>No Timer</option>
              <option value="15" ${ui.turnSeconds === 15 ? 'selected' : ''}>15s Blitz</option>
              <option value="25" ${ui.turnSeconds === 25 ? 'selected' : ''}>25s Standard</option>
            </select>
          </div>
        </div>
        <button
          class="btn btn-primary"
          data-action="create-room"
          ${vm.busyAction ? 'disabled' : ''}
        >
          ${vm.busyAction === 'Creating room...' ? 'Creating Room...' : 'Create Room & Get Code'}
        </button>
      </div>

      <form class="panel ${invitedRoom ? 'panel-highlight' : ''}" id="join-form">
        <div class="panel-header">
          <h2 class="panel-title">🎟️ Join Room</h2>
          <span class="pill pill-sky">Enter Code</span>
        </div>
        <div class="field">
          <label for="guest-name">Your Name</label>
          <input
            id="guest-name"
            class="input"
            type="text"
            maxlength="20"
            placeholder="e.g. Bumrah"
            value="${escapeHtml(ui.playerName)}"
            data-input="player-name"
          />
        </div>
        <div class="field">
          <label for="room-code-input">Room Code</label>
          <input
            id="room-code-input"
            class="input code-input"
            type="text"
            maxlength="120"
            autocomplete="off"
            spellcheck="false"
            placeholder="K7M4P"
            value="${escapeHtml(ui.joinCode)}"
            data-input="join-code"
          />
        </div>
        <button
          type="submit"
          class="btn btn-emerald"
          ${vm.busyAction ? 'disabled' : ''}
        >
          ${vm.busyAction === 'Joining room...' ? 'Connecting to Room...' : 'Enter Room'}
        </button>
      </form>
    </section>

    <section class="solo-bar motion-enter">
      <div class="solo-copy">
        <strong>Playing solo or warming up?</strong> Try the full 3D 1–6 Odd/Even match against WillowBot right away.
      </div>
      <button class="btn btn-secondary" data-action="play-cpu">🤖 Practice vs CPU</button>
    </section>

    <section class="panel motion-enter" style="padding:14px 16px">
      <div class="panel-header">
        <span style="font-weight:800;font-size:0.9rem">✋ Official 1–6 Hand Signals</span>
        <span class="pill">Match number = OUT!</span>
      </div>
      <div class="gesture-strip">${gestureCards}</div>
    </section>
  `;
}

function renderRoomLobby(vm) {
  const isHost = vm.mySide === 'host';
  const rulesText = `${vm.roomSettings.wickets} Wicket${vm.roomSettings.wickets > 1 ? 's' : ''} · Numbers 1–6${
    vm.roomSettings.turnSeconds > 0 ? ` · ${vm.roomSettings.turnSeconds}s Shot Clock` : ''
  }`;

  return `
    <section class="panel room-card motion-enter">
      <div class="panel-header">
        <h2 class="panel-title">🏟️ Match Room Ready</h2>
        ${formatTransportPill(vm)}
      </div>

      <div class="code-showcase">
        <span style="font-size:0.78rem;color:var(--text-muted);text-transform:uppercase;letter-spacing:0.08em;font-weight:700">
          Share this room code with your opponent
        </span>
        <div class="code-big" id="room-code-display">${escapeHtml(vm.roomCode)}</div>
        <div class="copy-actions">
          <button class="btn btn-secondary" data-action="copy-code">📋 Copy Code</button>
          <button class="btn btn-secondary" data-action="copy-link">🔗 Copy Invite Link</button>
        </div>
      </div>

      <div class="players-versus">
        <div class="player-slot ready">
          <span class="pill pill-gold" style="align-self:flex-start">Host ${isHost ? '(You)' : ''}</span>
          <strong style="font-size:1.1rem">${escapeHtml(vm.hostName)}</strong>
          <small style="color:#86efac">Connected ✓</small>
        </div>
        <div class="vs-badge">VS</div>
        <div class="player-slot ${vm.opponentJoined ? 'ready' : ''}">
          <span class="pill ${vm.opponentJoined ? 'pill-sky' : ''}" style="align-self:flex-start">
            Challenger ${!isHost ? '(You)' : ''}
          </span>
          <strong style="font-size:1.1rem">${vm.opponentJoined ? escapeHtml(vm.guestName) : 'Waiting for opponent...'}</strong>
          <small style="color:${vm.opponentJoined ? '#86efac' : 'var(--text-muted)'}">
            ${vm.opponentJoined ? 'Entered room ✓' : 'Tell them to type the code above'}
          </small>
        </div>
      </div>

      <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;padding-top:4px">
        <span class="pill">📜 ${rulesText}</span>
        ${
          isHost
            ? `<button class="btn btn-primary" data-action="start-pvp-match" ${vm.opponentJoined ? '' : 'disabled'}>
                ${vm.opponentJoined ? '🪙 Start Toss & Match!' : 'Waiting for Opponent to Join...'}
              </button>`
            : `<span class="pill pill-gold">⏳ Waiting for ${escapeHtml(vm.hostName)} to start the toss...</span>`
        }
      </div>
    </section>
  `;
}

function renderScoreboard(vm) {
  const m = vm.match;
  const isToss =
    m.phase === PHASES.TOSS_CALL ||
    m.phase === PHASES.TOSS_THROW ||
    m.phase === PHASES.BAT_BOWL_CHOICE;

  if (isToss) {
    return `
      <section class="scoreboard">
        <div class="score-side">
          <div class="score-name-row">
            <span>${escapeHtml(m.players[vm.mySide].name)}</span>
            <span class="pill pill-gold">You</span>
          </div>
          <div class="score-meta">Match #${m.matchNumber} · ${m.settings.wickets} Wkt</div>
        </div>
        <div class="score-center">
          <div class="target-box">🪙 ODD OR EVEN TOSS</div>
          ${formatTransportPill(vm)}
        </div>
        <div class="score-side right">
          <div class="score-name-row">
            <span class="pill">${vm.mode === 'cpu' ? 'CPU' : 'Opp'}</span>
            <span>${escapeHtml(m.players[vm.opponentSide].name)}</span>
          </div>
          <div class="score-meta">${m.toss.call ? `${m.toss.caller === vm.mySide ? 'You' : escapeHtml(m.players[m.toss.caller].name)} picked ${m.toss.call}` : 'Choosing Odd/Even...'}</div>
        </div>
      </section>
    `;
  }

  const inn = m.inningsData[m.innings];
  const batSide = m.battingSide;
  const inn1 = m.inningsData[1];

  const renderSideScore = (side, alignRight) => {
    const isBat = side === batSide;
    const isYou = side === vm.mySide;
    const badge = isBat
      ? `<span class="pill pill-green">🏏 BAT</span>`
      : `<span class="pill pill-sky">⚾ BOWL</span>`;
    const roleTag = isYou ? `<span class="pill pill-gold">You</span>` : '';

    let bigLine = '';
    let subLine = '';
    if (isBat) {
      bigLine = `${inn.runs}/${inn.wicketsLost}`;
      subLine = `${inn.balls}b · ${m.settings.wickets - inn.wicketsLost} wkt left`;
    } else if (m.innings === 2) {
      bigLine = `${inn1.runs}/${inn1.wicketsLost}`;
      subLine = `1st Inn (${inn1.balls}b)`;
    } else {
      bigLine = `${inn.wicketsLost}/${m.settings.wickets}`;
      subLine = `Wickets taken`;
    }

    return `
      <div class="score-side ${alignRight ? 'right' : ''}">
        <div class="score-name-row">
          ${alignRight ? `${roleTag}${badge}<span>${escapeHtml(m.players[side].name)}</span>` : `<span>${escapeHtml(m.players[side].name)}</span>${badge}${roleTag}`}
        </div>
        <div class="score-digits">${bigLine}</div>
        <div class="score-meta">${subLine}</div>
      </div>
    `;
  };

  let centerTag = `<div class="target-box">INNINGS 1</div>`;
  let subCenter = '';
  let progressBar = '';
  if (m.innings === 2 && m.target !== null) {
    const needed = Math.max(0, m.target - inn.runs);
    const pct = Math.min(100, Math.round((inn.runs / Math.max(1, m.target)) * 100));
    centerTag = `<div class="target-box">TARGET ${m.target}</div>`;
    subCenter = `<span style="font-size:0.74rem;color:var(--gold-bright);font-weight:700">Need ${needed} run${needed === 1 ? '' : 's'}</span>`;
    progressBar = `<div class="chase-track"><div class="chase-fill" style="width:${pct}%"></div></div>`;
  }

  return `
    <section class="scoreboard">
      ${renderSideScore(vm.mySide, false)}
      <div class="score-center">
        ${centerTag}
        ${subCenter}
        ${progressBar}
        ${formatTransportPill(vm)}
      </div>
      ${renderSideScore(vm.opponentSide, true)}
    </section>
  `;
}

function getStageHudState(vm) {
  const m = vm.match;
  const mySide = vm.mySide;
  const oppSide = vm.opponentSide;
  const phase = m.phase;

  const isPlayableRound =
    phase === PHASES.TOSS_THROW || phase === PHASES.INNINGS_1 || phase === PHASES.INNINGS_2;

  if (vm.shakingHands) {
    return {
      myHand: 'fist',
      oppHand: 'fist',
      myStatus: 'Throwing...',
      oppStatus: 'Throwing...',
      centerBadge: `<div class="outcome-badge outcome-runs">1 · 2 · 3 · THROW!</div>`,
    };
  }

  if (isPlayableRound && (vm.localLocked || vm.remoteLocked)) {
    return {
      myHand: vm.localLocked ? vm.localPickValue : 'fist',
      oppHand: 'fist',
      myStatus: vm.localLocked ? `Locked: ${vm.localPickValue} 🔒` : 'Pick 1–6',
      oppStatus: vm.remoteLocked ? 'Locked In 🔒' : 'Thinking...',
      centerBadge: `<div class="pill pill-gold">SIMULTANEOUS LOCK</div>`,
    };
  }

  const ev = m.lastEvent;
  if (ev && (ev.kind === 'BALL' || ev.kind === 'TOSS')) {
    const myVal = mySide === 'host' ? ev.hostNum : ev.guestNum;
    const oppVal = oppSide === 'host' ? ev.hostNum : ev.guestNum;

    if (ev.kind === 'TOSS') {
      return {
        myHand: myVal,
        oppHand: oppVal,
        myStatus: `Threw ${myVal}`,
        oppStatus: `Threw ${oppVal}`,
        centerBadge: `<div class="outcome-badge outcome-six">🪙 SUM ${ev.sum} · ${ev.parity}</div>`,
      };
    }

    let badgeClass = 'outcome-runs';
    let badgeText = `+${ev.runsScored} RUN${ev.runsScored === 1 ? '' : 'S'}`;
    if (ev.isOut) {
      badgeClass = 'outcome-out';
      badgeText = 'OUT! WICKET';
    } else if (ev.runsScored === 6) {
      badgeClass = 'outcome-six';
      badgeText = 'SIX! +6';
    } else if (ev.runsScored === 4) {
      badgeClass = 'outcome-runs';
      badgeText = 'FOUR! +4';
    }

    return {
      myHand: myVal,
      oppHand: oppVal,
      myStatus: `Threw ${myVal}`,
      oppStatus: `Threw ${oppVal}`,
      centerBadge: `<div class="outcome-badge ${badgeClass}">${badgeText}</div>`,
    };
  }

  return {
    myHand: 'fist',
    oppHand: 'fist',
    myStatus: 'Ready',
    oppStatus: 'Ready',
    centerBadge: m.phase === PHASES.TOSS_CALL ? `<div class="pill pill-gold">🪙 COIN TOSS</div>` : `<div class="pill">VS</div>`,
  };
}

function renderArenaOverlayHtml(vm) {
  const m = vm.match;
  const hud = getStageHudState(vm);
  const myLabel =
    m.battingSide === vm.mySide
      ? `🏏 ${escapeHtml(m.players[vm.mySide].name)}`
      : m.bowlingSide === vm.mySide
        ? `⚾ ${escapeHtml(m.players[vm.mySide].name)}`
        : `${escapeHtml(m.players[vm.mySide].name)} (You)`;
  const oppLabel =
    m.battingSide === vm.opponentSide
      ? `🏏 ${escapeHtml(m.players[vm.opponentSide].name)}`
      : m.bowlingSide === vm.opponentSide
        ? `⚾ ${escapeHtml(m.players[vm.opponentSide].name)}`
        : escapeHtml(m.players[vm.opponentSide].name);

  const myBubble = ui.reactions[vm.mySide]
    ? `<div class="reaction-bubble">${escapeHtml(ui.reactions[vm.mySide])}</div>`
    : '';
  const oppBubble = ui.reactions[vm.opponentSide]
    ? `<div class="reaction-bubble">${escapeHtml(ui.reactions[vm.opponentSide])}</div>`
    : '';

  const commentary =
    m.lastEvent?.commentary ||
    (m.phase === PHASES.TOSS_CALL
      ? 'Call Odd or Even to spin the toss coin!'
      : 'Pick 1–6 simultaneously — drag stage to tilt 3D view');

  return `
    <div class="hud-top-row">
      <div class="hud-player-chip ${vm.localLocked ? 'locked' : ''}">
        <span class="hud-chip-name">${myLabel}</span>
        <span class="hud-chip-status">${escapeHtml(hud.myStatus)}</span>
        ${myBubble}
      </div>
      <div class="hud-player-chip right ${vm.remoteLocked ? 'locked' : ''}">
        <span class="hud-chip-name">${oppLabel}</span>
        <span class="hud-chip-status">${escapeHtml(hud.oppStatus)}</span>
        ${oppBubble}
      </div>
    </div>

    <div class="hud-bottom-row">
      ${hud.centerBadge}
      <div class="commentary-bar">${escapeHtml(commentary)}</div>
    </div>
    ${stage3d.supported ? '<div class="tilt-hint">Drag to tilt 3D camera</div>' : ''}
  `;
}

function renderActionPanel(vm) {
  const m = vm.match;
  const clockBadge =
    vm.shotClockLeft > 0
      ? `<span class="clock-pill ${vm.shotClockLeft <= 5 ? 'urgent' : ''}">⏱ ${vm.shotClockLeft}s</span>`
      : '';

  if (m.phase === PHASES.TOSS_CALL) {
    const isMyCall = m.toss.caller === vm.mySide;
    return `
      <section class="action-panel ${isMyCall ? 'turn-live' : ''}">
        <div class="action-header">
          <div class="action-title">
            ${isMyCall ? '🪙 Your Call: Pick Odd or Even!' : `🪙 Waiting for ${escapeHtml(m.players[m.toss.caller].name)} to call Odd or Even...`}
          </div>
          ${clockBadge}
        </div>
        ${
          isMyCall
            ? `<div class="choice-pair">
                <button class="choice-btn" data-action="toss-call" data-value="ODD">
                  <span>ODD</span>
                  <small>Sum is 3, 5, 7, 9, 11</small>
                </button>
                <button class="choice-btn" data-action="toss-call" data-value="EVEN">
                  <span>EVEN</span>
                  <small>Sum is 2, 4, 6, 8, 10, 12</small>
                </button>
              </div>`
            : `<p style="margin:0;color:var(--text-muted)">Once they call, both players throw 1–6 simultaneously.</p>`
        }
      </section>
    `;
  }

  if (m.phase === PHASES.BAT_BOWL_CHOICE) {
    const isWinner = m.toss.winner === vm.mySide;
    return `
      <section class="action-panel ${isWinner ? 'turn-live' : ''}">
        <div class="action-header">
          <div class="action-title">
            ${
              isWinner
                ? '🏆 You won the toss! Choose Bat or Bowl first'
                : `🏆 ${escapeHtml(m.players[m.toss.winner].name)} won the toss — choosing Bat or Bowl...`
            }
          </div>
          ${clockBadge}
        </div>
        ${
          isWinner
            ? `<div class="choice-pair">
                <button class="choice-btn" data-action="bat-bowl" data-value="BAT">
                  <span>🏏 BAT FIRST</span>
                  <small>Set the target score</small>
                </button>
                <button class="choice-btn" data-action="bat-bowl" data-value="BOWL">
                  <span>⚾ BOWL FIRST</span>
                  <small>Hunt wickets & chase later</small>
                </button>
              </div>`
            : `<p style="margin:0;color:var(--text-muted)">Get ready — play starts immediately after their choice.</p>`
        }
      </section>
    `;
  }

  if (m.phase === PHASES.INNINGS_BREAK) {
    const inn1 = m.inningsData[1];
    const chaserName = m.players[m.bowlingSide].name;
    return `
      <section class="action-panel turn-live">
        <div class="summary-box">
          <span class="pill pill-gold">🔄 Innings Break</span>
          <h3 style="margin:0;font-size:1.35rem">Target to Win: <span style="color:var(--gold-bright)">${m.target} Runs</span></h3>
          <p style="margin:0;color:var(--text-muted)">
            ${escapeHtml(m.players[m.battingSide].name)} scored <strong>${inn1.runs}/${inn1.wicketsLost}</strong> in ${inn1.balls} ball${inn1.balls === 1 ? '' : 's'}.
            Now <strong>${escapeHtml(chaserName)}</strong> comes out to bat!
          </p>
          <button class="btn btn-primary" data-action="start-innings-2">
            Start 2nd Innings Now ${vm.breakCountdown > 0 ? `(${vm.breakCountdown}s)` : ''}
          </button>
        </div>
      </section>
    `;
  }

  if (m.phase === PHASES.MATCH_OVER) {
    const res = m.result;
    let headline = '🤝 Match Tied!';
    let pillClass = 'pill-gold';
    if (res.winner !== 'TIE') {
      const winnerName = m.players[res.winner].name;
      const iWon = res.winner === vm.mySide;
      headline = iWon ? '🏆 Victory! You Won!' : `🏏 ${escapeHtml(winnerName)} Wins!`;
      pillClass = iWon ? 'pill-green' : 'pill-sky';
    }

    const i1 = m.inningsData[1];
    const i2 = m.inningsData[2];
    const myRematch = vm.rematchReady[vm.mySide];
    const oppRematch = vm.rematchReady[vm.opponentSide];

    let rematchLabel = '🔁 Play Rematch';
    if (vm.mode === 'pvp') {
      if (myRematch && !oppRematch) rematchLabel = '⏳ Waiting for Opponent Rematch...';
      else if (!myRematch && oppRematch) rematchLabel = '🔥 Accept Opponent Rematch!';
    }

    return `
      <section class="action-panel turn-live">
        <div class="summary-box">
          <span class="pill ${pillClass}">${escapeHtml(res.marginText)}</span>
          <h2 style="margin:0;font-size:1.6rem">${headline}</h2>
          <div class="summary-cards">
            <div class="summary-card">
              <h4>1st Innings · ${escapeHtml(m.players[i1.battingSide].name)}</h4>
              <div class="big">${i1.runs}/${i1.wicketsLost}</div>
              <small style="color:var(--text-muted)">${i1.balls} balls</small>
            </div>
            <div class="summary-card">
              <h4>2nd Innings · ${escapeHtml(m.players[i2.battingSide].name)}</h4>
              <div class="big">${i2.runs}/${i2.wicketsLost}</div>
              <small style="color:var(--text-muted)">${i2.balls} balls</small>
            </div>
          </div>
          <div style="display:flex;gap:10px;flex-wrap:wrap;justify-content:center;margin-top:4px">
            <button
              class="btn btn-primary"
              data-action="rematch"
              ${myRematch && vm.mode === 'pvp' ? 'disabled' : ''}
            >
              ${rematchLabel}
            </button>
            <button class="btn btn-secondary" data-action="leave-home">🏠 Back to Lobby</button>
          </div>
        </div>
      </section>
    `;
  }

  const isTossThrow = m.phase === PHASES.TOSS_THROW;
  const amBatting = m.battingSide === vm.mySide;
  const promptTitle = isTossThrow
    ? `🪙 Toss Throw (${m.toss.caller === vm.mySide ? `You called ${m.toss.call}` : `${escapeHtml(m.players[m.toss.caller].name)} called ${m.toss.call}`}) — Pick 1 to 6`
    : amBatting
      ? '🏏 Your Bat! Pick 1–6 to score runs'
      : '⚾ Your Bowl! Pick 1–6 to trap a wicket';

  const buttons = NUMBERS.map((num) => {
    const selected = vm.localLocked && vm.localPickValue === num;
    const disabled = vm.localLocked || vm.shakingHands;
    return `
      <button
        class="num-btn ${selected ? 'selected' : ''}"
        data-action="pick-num"
        data-value="${num}"
        ${disabled ? 'disabled' : ''}
      >
        ${renderHandSvg(num, { size: 42 })}
        <span class="num-digit">${num}</span>
        <span class="num-caption">${isTossThrow ? 'Throw' : amBatting ? `+${num} runs` : `Trap ${num}`}</span>
      </button>
    `;
  }).join('');

  return `
    <section class="action-panel ${!vm.localLocked ? 'turn-live' : ''}">
      <div class="action-header">
        <div class="action-title">${promptTitle}</div>
        <div style="display:flex;align-items:center;gap:8px">
          ${clockBadge}
          <span class="pill">Keys 1–6</span>
        </div>
      </div>
      <div class="number-grid">${buttons}</div>
    </section>
  `;
}

function renderMatchFooter(vm) {
  const m = vm.match;
  const inn = m.inningsData[m.innings];
  const recentBalls = inn?.history?.slice(-12) || [];

  const timelineHtml =
    recentBalls.length > 0
      ? recentBalls
          .map((b) => {
            const cls = b.isOut ? 'out' : b.runsScored === 6 ? 'six' : b.runsScored === 4 ? 'four' : '';
            return `<span class="ball-dot ${cls}" title="Ball ${b.ballNo}: Bat ${b.batNum} vs Bowl ${b.bowlNum}">${b.isOut ? 'W' : b.runsScored}</span>`;
          })
          .join('')
      : `<span style="color:var(--text-dim);font-size:0.82rem">No balls bowled yet.</span>`;

  const emotes = [
    { emoji: '👏', label: 'Nice!' },
    { emoji: '🔥', label: '6!!' },
    { emoji: '😈', label: 'Gotcha!' },
    { emoji: '😅', label: 'Close!' },
    { emoji: '🤝', label: 'GG' },
  ];

  const emotesHtml = emotes
    .map(
      (e) =>
        `<button class="emote-btn" data-action="emote" data-emoji="${e.emoji}" data-label="${e.label}">${e.emoji} ${e.label}</button>`,
    )
    .join('');

  return `
    <section class="footer-strip">
      <div class="ball-timeline">${timelineHtml}</div>
      <div class="reactions-bar">${emotesHtml}</div>
    </section>
  `;
}

function renderRulesModal() {
  if (!ui.showRulesModal) return '';
  const legend = NUMBERS.map(
    (n) => `
      <div class="gesture-chip">
        ${renderHandSvg(n, { size: 46 })}
        <span>${n}</span>
        <small>${escapeHtml(GESTURES[n].gesture)}</small>
      </div>
    `,
  ).join('');

  return `
    <div class="modal-backdrop" data-action="close-rules-backdrop">
      <div class="modal-card" role="dialog" aria-modal="true" aria-label="How to Play Hand Cricket">
        <div class="panel-header">
          <h2 class="panel-title">📖 How to Play Hand Cricket (1–6)</h2>
          <button class="ghost-btn" data-action="close-rules">✕ Close</button>
        </div>
        <ol class="rules-list">
          <li><strong>Create or Join Room:</strong> One player creates a room to get a 5-letter code and shares it; the opponent types the code (or opens the invite link) to enter.</li>
          <li><strong>The Odd or Even Toss:</strong> One player calls <strong>Odd</strong> or <strong>Even</strong>, then both simultaneously throw a number from <strong>1 to 6</strong>. The 3D gold coin flips and lands on the winning parity!</li>
          <li><strong>Choose Bat or Bowl:</strong> The toss winner decides whether to <strong>Bat</strong> or <strong>Bowl</strong> first.</li>
          <li><strong>Scoring Runs (1–6):</strong> On every ball, both players secretly lock in 1–6 and reveal together. If the numbers differ, the batter scores their thrown number!</li>
          <li><strong>Wickets (Getting Out):</strong> If both throw the <strong>exact same number</strong>, the ball smashes the stumps — <strong>OUT!</strong></li>
          <li><strong>Switching Innings & Winning:</strong> Once all agreed wickets fall (default 1 wicket), players swap roles. The chaser needs <strong>1st Innings Score + 1</strong> to win!</li>
        </ol>
        <div class="gesture-strip">${legend}</div>
      </div>
    </div>
  `;
}

function renderFallback2dArena(vm) {
  const hud = getStageHudState(vm);
  return `
    <div class="fallback-2d-duel">
      <div>${renderHandSvg(hud.myHand, { size: 84 })}</div>
      <div></div>
      <div>${renderHandSvg(hud.oppHand, { size: 84, mirrored: true })}</div>
    </div>
  `;
}

function sync3dEvents(vm) {
  stage3d.syncFromViewModel(vm);
  const ev = vm.match?.lastEvent || null;
  if (ev && ev !== ui.lastEventRef) {
    ui.lastEventRef = ev;
    if (ev.kind === 'TOSS') {
      sfx.playToss();
      stage3d.triggerCoinToss({ parity: ev.parity });
    } else if (ev.kind === 'BALL') {
      stage3d.triggerBallOutcome({ isOut: ev.isOut, runsScored: ev.runsScored });
    }
  }
  if (vm.match?.phase === PHASES.MATCH_OVER && vm.match.result?.winner === vm.mySide) {
    stage3d.triggerVictoryFireworks();
  }
  if (!vm.match) {
    ui.lastEventRef = null;
  }
}

function render(vm) {
  const errHtml = vm.errorBanner
    ? `<div class="banner-error">
        <span>⚠️ ${escapeHtml(vm.errorBanner)}</span>
        <button class="ghost-btn" data-action="clear-error">Dismiss</button>
      </div>`
    : '';

  const warnHtml = vm.connectionWarning
    ? `<div class="banner-warn">
        <span>⚠️ ${escapeHtml(vm.connectionWarning)}</span>
        <button class="ghost-btn" data-action="leave-home">Exit Room</button>
      </div>`
    : '';

  // Fast incremental update during MATCH so #arena-3d-slot canvas never gets wiped/re-mounted!
  if (vm.screen === SCREENS.MATCH && vm.match && ui.lastRenderedScreen === SCREENS.MATCH) {
    const topSlot = document.getElementById('match-top-slot');
    const alertSlot = document.getElementById('match-alert-slot');
    const scoreSlot = document.getElementById('match-scoreboard-slot');
    const overlaySlot = document.getElementById('arena-hud-overlay');
    const actionSlot = document.getElementById('match-action-slot');
    const footerSlot = document.getElementById('match-footer-slot');
    const modalSlot = document.getElementById('modal-root');
    const toastSlot = document.getElementById('toast-root');

    if (topSlot && scoreSlot && overlaySlot && actionSlot && footerSlot) {
      topSlot.innerHTML = renderTopBar(vm);
      alertSlot.innerHTML = `${errHtml}${warnHtml}`;
      scoreSlot.innerHTML = renderScoreboard(vm);
      overlaySlot.innerHTML = renderArenaOverlayHtml(vm);
      actionSlot.innerHTML = renderActionPanel(vm);
      footerSlot.innerHTML = renderMatchFooter(vm);
      modalSlot.innerHTML = renderRulesModal();
      toastSlot.innerHTML = ui.toastText ? `<div class="toast">${escapeHtml(ui.toastText)}</div>` : '';
      if (!stage3d.supported) {
        const slot = document.getElementById('arena-3d-slot');
        if (slot) slot.innerHTML = renderFallback2dArena(vm);
      }
      sync3dEvents(vm);
      return;
    }
  }

  // Park 3D canvas safely in bg3dRoot before replacing #app innerHTML
  stage3d.mountTo(bg3dRoot);

  let bodyHtml = '';
  if (vm.screen === SCREENS.HOME) {
    bodyHtml = `${errHtml}${warnHtml}${renderHome(vm)}`;
  } else if (vm.screen === SCREENS.ROOM_LOBBY) {
    bodyHtml = `${errHtml}${warnHtml}${renderRoomLobby(vm)}`;
  } else if (vm.screen === SCREENS.MATCH && vm.match) {
    appEl.innerHTML = `
      <div class="app-shell">
        <div id="match-top-slot">${renderTopBar(vm)}</div>
        <div id="match-alert-slot">${errHtml}${warnHtml}</div>
        <div id="match-scoreboard-slot">${renderScoreboard(vm)}</div>
        <div class="arena-3d-frame">
          <div id="arena-3d-slot" class="arena-3d-slot">${stage3d.supported ? '' : renderFallback2dArena(vm)}</div>
          <div id="arena-hud-overlay" class="arena-hud-overlay">${renderArenaOverlayHtml(vm)}</div>
        </div>
        <div id="match-action-slot">${renderActionPanel(vm)}</div>
        <div id="match-footer-slot">${renderMatchFooter(vm)}</div>
      </div>
      <div id="modal-root">${renderRulesModal()}</div>
      <div id="toast-root">${ui.toastText ? `<div class="toast">${escapeHtml(ui.toastText)}</div>` : ''}</div>
    `;
    ui.lastRenderedScreen = SCREENS.MATCH;
    const arenaSlot = document.getElementById('arena-3d-slot');
    if (stage3d.supported && arenaSlot) {
      stage3d.mountTo(arenaSlot);
    }
    sync3dEvents(vm);
    return;
  }

  appEl.innerHTML = `
    <div class="app-shell">
      ${renderTopBar(vm)}
      ${bodyHtml}
    </div>
    <div id="modal-root">${renderRulesModal()}</div>
    <div id="toast-root">${ui.toastText ? `<div class="toast">${escapeHtml(ui.toastText)}</div>` : ''}</div>
  `;
  ui.lastRenderedScreen = vm.screen;
  sync3dEvents(vm);
}

// Event delegation
appEl.addEventListener('input', (e) => {
  const target = e.target;
  const role = target.dataset?.input;
  if (role === 'player-name') {
    ui.playerName = target.value;
    localStorage.setItem('hc_player_name', ui.playerName);
    appEl.querySelectorAll('[data-input="player-name"]').forEach((el) => {
      if (el !== target) el.value = ui.playerName;
    });
  } else if (role === 'join-code') {
    ui.joinCode = target.value;
  }
});

appEl.addEventListener('change', (e) => {
  const target = e.target;
  const role = target.dataset?.input;
  if (role === 'wickets') {
    ui.wickets = Number(target.value) || 1;
    localStorage.setItem('hc_wickets', String(ui.wickets));
  } else if (role === 'turn-seconds') {
    ui.turnSeconds = Number(target.value) || 0;
    localStorage.setItem('hc_turn_seconds', String(ui.turnSeconds));
  }
});

appEl.addEventListener('submit', (e) => {
  if (e.target.id === 'join-form') {
    e.preventDefault();
    controller.joinPvpRoom({
      playerName: ui.playerName || 'Challenger',
      rawCode: ui.joinCode,
    });
  }
});

appEl.addEventListener('click', async (e) => {
  const btn = e.target.closest('[data-action]');
  if (!btn) return;
  const action = btn.dataset.action;

  switch (action) {
    case 'create-room':
      controller.createPvpRoom({
        playerName: ui.playerName || 'Player 1',
        wickets: ui.wickets,
        turnSeconds: ui.turnSeconds,
      });
      break;

    case 'play-cpu':
      controller.startCpuMatch({
        playerName: ui.playerName || 'You',
        wickets: ui.wickets,
        turnSeconds: ui.turnSeconds,
      });
      break;

    case 'copy-code': {
      const code = controller.roomCode;
      try {
        await navigator.clipboard.writeText(code);
        showToast(`Copied room code ${code}!`);
      } catch {
        showToast(`Room code: ${code}`);
      }
      break;
    }

    case 'copy-link': {
      const link = buildInviteUrl(controller.roomCode);
      try {
        await navigator.clipboard.writeText(link);
        showToast('Invite link copied!');
      } catch {
        showToast(link);
      }
      break;
    }

    case 'start-pvp-match':
      controller.startPvpMatch();
      break;

    case 'toss-call':
      controller.chooseTossCall(btn.dataset.value);
      break;

    case 'bat-bowl':
      controller.chooseBatBowl(btn.dataset.value);
      break;

    case 'pick-num':
      controller.pickNumber(Number(btn.dataset.value));
      break;

    case 'start-innings-2':
      controller.continueToSecondInnings();
      break;

    case 'rematch':
      controller.requestRematch();
      break;

    case 'emote':
      controller.sendReaction(btn.dataset.emoji, btn.dataset.label);
      break;

    case 'leave-home':
      controller.leaveToHome(true);
      break;

    case 'clear-error':
      controller.clearError();
      break;

    case 'toggle-mute':
      sfx.toggleMute();
      render(controller.getViewModel());
      break;

    case 'toggle-motion':
      ui.motionEnabled = !ui.motionEnabled;
      localStorage.setItem('hc_motion', ui.motionEnabled ? '1' : '0');
      stage3d.setMotionEnabled(ui.motionEnabled);
      render(controller.getViewModel());
      break;

    case 'open-rules':
      ui.showRulesModal = true;
      render(controller.getViewModel());
      break;

    case 'close-rules':
      ui.showRulesModal = false;
      render(controller.getViewModel());
      break;

    case 'close-rules-backdrop':
      if (e.target === btn) {
        ui.showRulesModal = false;
        render(controller.getViewModel());
      }
      break;

    default:
      break;
  }
});

// Initial render
render(controller.getViewModel());
