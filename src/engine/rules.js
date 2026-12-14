export const NUMBERS = [1, 2, 3, 4, 5, 6];

export const GESTURES = {
  1: { num: 1, name: 'One', gesture: 'Index finger extended', tag: 'Single' },
  2: { num: 2, name: 'Two', gesture: 'Scissors (index & middle)', tag: 'Two Runs' },
  3: { num: 3, name: 'Three', gesture: 'Middle, ring & little fingers', tag: 'Three Runs' },
  4: { num: 4, name: 'Four', gesture: 'Four fingers extended', tag: 'FOUR!' },
  5: { num: 5, name: 'Five', gesture: 'Open palm (all 5 fingers)', tag: 'Five!' },
  6: { num: 6, name: 'Six', gesture: 'Fist with thumb extended', tag: 'MAXIMUM SIX!' },
};

export const PHASES = {
  TOSS_CALL: 'TOSS_CALL',
  TOSS_THROW: 'TOSS_THROW',
  BAT_BOWL_CHOICE: 'BAT_BOWL_CHOICE',
  INNINGS_1: 'INNINGS_1',
  INNINGS_BREAK: 'INNINGS_BREAK',
  INNINGS_2: 'INNINGS_2',
  MATCH_OVER: 'MATCH_OVER',
};

export const VALID_WICKETS = [1, 3, 5];
export const VALID_TURN_SECONDS = [0, 15, 25];

export function getOtherSide(side) {
  return side === 'host' ? 'guest' : 'host';
}

export function validateNumber(value) {
  return Number.isInteger(value) && value >= 1 && value <= 6;
}

function emptyInnings(battingSide = null) {
  return {
    battingSide,
    runs: 0,
    wicketsLost: 0,
    balls: 0,
    history: [],
  };
}

/**
 * Create a fresh Hand Cricket match state starting at the Odd/Even toss.
 */
export function createMatchState({
  hostName = 'Player 1',
  guestName = 'Player 2',
  wickets = 1,
  turnSeconds = 0,
  tossCaller = 'guest',
  matchNumber = 1,
} = {}) {
  const safeWickets = VALID_WICKETS.includes(wickets) ? wickets : 1;
  const safeTurnSeconds = VALID_TURN_SECONDS.includes(turnSeconds) ? turnSeconds : 0;
  const safeCaller = tossCaller === 'host' ? 'host' : 'guest';

  return {
    matchNumber,
    phase: PHASES.TOSS_CALL,
    players: {
      host: { id: 'host', name: String(hostName || 'Player 1').trim().slice(0, 20) || 'Player 1' },
      guest: { id: 'guest', name: String(guestName || 'Player 2').trim().slice(0, 20) || 'Player 2' },
    },
    settings: {
      wickets: safeWickets,
      turnSeconds: safeTurnSeconds,
    },
    toss: {
      caller: safeCaller,
      call: null,
      throws: { host: null, guest: null },
      sum: null,
      parity: null,
      winner: null,
      choice: null,
    },
    innings: 1,
    battingSide: null,
    bowlingSide: null,
    inningsData: {
      1: emptyInnings(null),
      2: emptyInnings(null),
    },
    target: null,
    result: null,
    lastEvent: null,
    roundId: `m${matchNumber}-toss-call`,
  };
}

export function applyTossCall(state, side, choice) {
  if (state.phase !== PHASES.TOSS_CALL) {
    throw new Error(`Cannot apply toss call in phase ${state.phase}`);
  }
  if (side !== state.toss.caller) {
    throw new Error(`Only ${state.toss.caller} can call Odd or Even`);
  }
  if (choice !== 'ODD' && choice !== 'EVEN') {
    throw new Error(`Invalid toss call: ${choice}`);
  }

  return {
    ...state,
    phase: PHASES.TOSS_THROW,
    toss: {
      ...state.toss,
      call: choice,
    },
    roundId: `m${state.matchNumber}-toss`,
  };
}

export function resolveTossThrow(state, hostNum, guestNum) {
  if (state.phase !== PHASES.TOSS_THROW) {
    throw new Error(`Cannot resolve toss throw in phase ${state.phase}`);
  }
  if (!validateNumber(hostNum) || !validateNumber(guestNum)) {
    throw new Error(`Toss numbers must be integers 1..6 (got ${hostNum}, ${guestNum})`);
  }

  const sum = hostNum + guestNum;
  const parity = sum % 2 === 1 ? 'ODD' : 'EVEN';
  const winner = parity === state.toss.call ? state.toss.caller : getOtherSide(state.toss.caller);
  const winnerName = state.players[winner].name;

  return {
    ...state,
    phase: PHASES.BAT_BOWL_CHOICE,
    toss: {
      ...state.toss,
      throws: { host: hostNum, guest: guestNum },
      sum,
      parity,
      winner,
    },
    lastEvent: {
      kind: 'TOSS',
      hostNum,
      guestNum,
      sum,
      parity,
      call: state.toss.call,
      caller: state.toss.caller,
      winner,
      commentary: `${hostNum} + ${guestNum} = ${sum} (${parity}). ${winnerName} wins the toss!`,
    },
    roundId: `m${state.matchNumber}-batbowl`,
  };
}

export function applyBatBowlChoice(state, side, choice) {
  if (state.phase !== PHASES.BAT_BOWL_CHOICE) {
    throw new Error(`Cannot apply bat/bowl choice in phase ${state.phase}`);
  }
  if (side !== state.toss.winner) {
    throw new Error(`Only toss winner (${state.toss.winner}) can choose Bat or Bowl`);
  }
  if (choice !== 'BAT' && choice !== 'BOWL') {
    throw new Error(`Invalid bat/bowl choice: ${choice}`);
  }

  const battingSide = choice === 'BAT' ? side : getOtherSide(side);
  const bowlingSide = getOtherSide(battingSide);
  const batterName = state.players[battingSide].name;

  return {
    ...state,
    phase: PHASES.INNINGS_1,
    toss: {
      ...state.toss,
      choice,
    },
    innings: 1,
    battingSide,
    bowlingSide,
    inningsData: {
      1: emptyInnings(battingSide),
      2: emptyInnings(bowlingSide),
    },
    lastEvent: {
      kind: 'CHOICE',
      winner: side,
      choice,
      battingSide,
      bowlingSide,
      commentary: `${state.players[side].name} elected to ${choice.toLowerCase()} first. ${batterName} takes guard!`,
    },
    roundId: `m${state.matchNumber}-i1-b1`,
  };
}

function buildBallCommentary({
  batNum,
  bowlNum,
  isOut,
  batterName,
  bowlerName,
  totalAfter,
  target,
  wicketsRemaining,
  innings,
}) {
  if (isOut) {
    if (wicketsRemaining === 0) {
      return `OUT! Both threw ${batNum}! ${bowlerName} cleans up ${batterName} — innings over at ${totalAfter}!`;
    }
    return `WICKET! Matched on ${batNum}! ${bowlerName} strikes (${wicketsRemaining} wicket${wicketsRemaining === 1 ? '' : 's'} left).`;
  }

  if (innings === 2 && target !== null && totalAfter >= target) {
    return `${batNum} RUN${batNum === 1 ? '' : 'S'}! ${batterName} seals the chase!`;
  }

  if (batNum === 6) return `SIX! ${batterName} launches 6 over long-on! (${bowlerName} threw ${bowlNum})`;
  if (batNum === 5) return `FIVE! Clever placement by ${batterName} for 5 runs!`;
  if (batNum === 4) return `FOUR! Cracked through the covers for 4!`;
  if (batNum === 3) return `Quick 3 runs pushed into the gap by ${batterName}.`;
  if (batNum === 2) return `Tidy 2 runs worked away on the leg side.`;
  return `Single! ${batterName} nudges 1 and keeps the scoreboard ticking.`;
}

export function resolveBall(state, hostNum, guestNum) {
  if (state.phase !== PHASES.INNINGS_1 && state.phase !== PHASES.INNINGS_2) {
    throw new Error(`Cannot resolve ball in phase ${state.phase}`);
  }
  if (!validateNumber(hostNum) || !validateNumber(guestNum)) {
    throw new Error(`Ball numbers must be integers 1..6 (got ${hostNum}, ${guestNum})`);
  }

  const innings = state.innings;
  const current = state.inningsData[innings];
  const batNum = state.battingSide === 'host' ? hostNum : guestNum;
  const bowlNum = state.bowlingSide === 'host' ? hostNum : guestNum;
  const isOut = batNum === bowlNum;
  const runsScored = isOut ? 0 : batNum;

  const nextBalls = current.balls + 1;
  const nextRuns = current.runs + runsScored;
  const nextWicketsLost = current.wicketsLost + (isOut ? 1 : 0);
  const wicketsRemaining = state.settings.wickets - nextWicketsLost;

  const ballEntry = {
    ballNo: nextBalls,
    hostNum,
    guestNum,
    batNum,
    bowlNum,
    isOut,
    runsScored,
    totalAfter: nextRuns,
    wicketsAfter: nextWicketsLost,
  };

  const updatedInnings = {
    ...current,
    runs: nextRuns,
    wicketsLost: nextWicketsLost,
    balls: nextBalls,
    history: [...current.history, ballEntry],
  };

  const commentary = buildBallCommentary({
    batNum,
    bowlNum,
    isOut,
    batterName: state.players[state.battingSide].name,
    bowlerName: state.players[state.bowlingSide].name,
    totalAfter: nextRuns,
    target: state.target,
    wicketsRemaining,
    innings,
  });

  const nextInningsData = {
    ...state.inningsData,
    [innings]: updatedInnings,
  };

  const lastEvent = {
    kind: 'BALL',
    innings,
    battingSide: state.battingSide,
    bowlingSide: state.bowlingSide,
    hostNum,
    guestNum,
    batNum,
    bowlNum,
    isOut,
    runsScored,
    totalAfter: nextRuns,
    wicketsAfter: nextWicketsLost,
    commentary,
  };

  if (innings === 1) {
    if (nextWicketsLost >= state.settings.wickets) {
      return {
        ...state,
        phase: PHASES.INNINGS_BREAK,
        inningsData: nextInningsData,
        target: nextRuns + 1,
        lastEvent,
        roundId: `m${state.matchNumber}-break`,
      };
    }

    return {
      ...state,
      inningsData: nextInningsData,
      lastEvent,
      roundId: `m${state.matchNumber}-i1-b${nextBalls + 1}`,
    };
  }

  // Innings 2 chase checks
  if (nextRuns >= state.target) {
    const rem = state.settings.wickets - nextWicketsLost;
    return {
      ...state,
      phase: PHASES.MATCH_OVER,
      inningsData: nextInningsData,
      lastEvent,
      result: {
        winner: state.battingSide,
        reason: 'CHASE_COMPLETE',
        marginText: `Won by ${rem} wicket${rem === 1 ? '' : 's'}`,
      },
      roundId: `m${state.matchNumber}-over`,
    };
  }

  if (nextWicketsLost >= state.settings.wickets) {
    const firstInningsRuns = state.inningsData[1].runs;
    if (nextRuns === firstInningsRuns) {
      return {
        ...state,
        phase: PHASES.MATCH_OVER,
        inningsData: nextInningsData,
        lastEvent,
        result: {
          winner: 'TIE',
          reason: 'SCORES_LEVEL',
          marginText: `Match tied at ${nextRuns} run${nextRuns === 1 ? '' : 's'}!`,
        },
        roundId: `m${state.matchNumber}-over`,
      };
    }

    const margin = firstInningsRuns - nextRuns;
    return {
      ...state,
      phase: PHASES.MATCH_OVER,
      inningsData: nextInningsData,
      lastEvent,
      result: {
        winner: state.bowlingSide,
        reason: 'DEFENDED',
        marginText: `Won by ${margin} run${margin === 1 ? '' : 's'}`,
      },
      roundId: `m${state.matchNumber}-over`,
    };
  }

  return {
    ...state,
    inningsData: nextInningsData,
    lastEvent,
    roundId: `m${state.matchNumber}-i2-b${nextBalls + 1}`,
  };
}

export function startSecondInnings(state) {
  if (state.phase !== PHASES.INNINGS_BREAK) {
    throw new Error(`Cannot start 2nd innings in phase ${state.phase}`);
  }

  const nextBat = state.bowlingSide;
  const nextBowl = state.battingSide;

  return {
    ...state,
    phase: PHASES.INNINGS_2,
    innings: 2,
    battingSide: nextBat,
    bowlingSide: nextBowl,
    inningsData: {
      ...state.inningsData,
      2: {
        ...state.inningsData[2],
        battingSide: nextBat,
      },
    },
    roundId: `m${state.matchNumber}-i2-b1`,
  };
}

export function startRematch(state) {
  return createMatchState({
    hostName: state.players.host.name,
    guestName: state.players.guest.name,
    wickets: state.settings.wickets,
    turnSeconds: state.settings.turnSeconds,
    tossCaller: getOtherSide(state.toss.caller),
    matchNumber: state.matchNumber + 1,
  });
}
