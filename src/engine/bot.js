import { NUMBERS } from './rules.js';

function weightedPick(weights) {
  const total = weights.reduce((sum, w) => sum + w, 0);
  let r = Math.random() * total;
  for (let i = 0; i < NUMBERS.length; i += 1) {
    r -= weights[i];
    if (r <= 0) return NUMBERS[i];
  }
  return NUMBERS[NUMBERS.length - 1];
}

/**
 * Picks a fair, slightly tactical 1..6 throw for Solo Practice vs CPU mode.
 */
export function pickCpuNumber(state, cpuSide) {
  if (state.phase === 'TOSS_THROW') {
    return NUMBERS[Math.floor(Math.random() * NUMBERS.length)];
  }

  const isBatting = state.battingSide === cpuSide;
  const currentInnings = state.inningsData[state.innings];
  const recentOpponentNums = currentInnings.history
    .slice(-4)
    .map((ball) => (isBatting ? ball.bowlNum : ball.batNum));

  if (isBatting) {
    // Slightly favors higher runs while staying unpredictable
    const weights = [0.9, 1.0, 1.15, 1.25, 1.2, 1.35];
    if (state.innings === 2 && state.target !== null) {
      const needed = state.target - currentInnings.runs;
      if (needed >= 1 && needed <= 6) {
        // Slightly wary of obvious exact winning shot, mixes it up
        weights[needed - 1] *= 0.85;
      }
    }
    return weightedPick(weights);
  }

  // Bowling: slightly mirrors common human picks (4, 5, 6) + recent batter tendencies
  const weights = [0.85, 0.95, 1.05, 1.2, 1.15, 1.35];
  for (const num of recentOpponentNums) {
    weights[num - 1] += 0.22;
  }
  return weightedPick(weights);
}
