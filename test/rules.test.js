import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  PHASES,
  createMatchState,
  applyTossCall,
  resolveTossThrow,
  applyBatBowlChoice,
  resolveBall,
  startSecondInnings,
  startRematch,
} from '../src/engine/rules.js';
import {
  generateSalt,
  computeCommitment,
  verifyCommitment,
} from '../src/engine/crypto.js';

describe('Hand Cricket rules (1 to 6)', () => {
  it('resolves Odd/Even toss correctly for both odd and even sums', () => {
    let s = createMatchState({ hostName: 'Alice', guestName: 'Bob', tossCaller: 'guest' });
    assert.equal(s.phase, PHASES.TOSS_CALL);

    s = applyTossCall(s, 'guest', 'ODD');
    assert.equal(s.phase, PHASES.TOSS_THROW);

    // 4 + 3 = 7 (ODD) -> caller (guest) wins
    s = resolveTossThrow(s, 4, 3);
    assert.equal(s.toss.sum, 7);
    assert.equal(s.toss.parity, 'ODD');
    assert.equal(s.toss.winner, 'guest');
    assert.equal(s.phase, PHASES.BAT_BOWL_CHOICE);

    // Test EVEN result when caller picked ODD -> non-caller wins
    let s2 = createMatchState({ tossCaller: 'host' });
    s2 = applyTossCall(s2, 'host', 'ODD');
    s2 = resolveTossThrow(s2, 2, 6); // 8 (EVEN)
    assert.equal(s2.toss.parity, 'EVEN');
    assert.equal(s2.toss.winner, 'guest');
  });

  it('rejects numbers outside 1..6', () => {
    let s = createMatchState();
    s = applyTossCall(s, 'guest', 'EVEN');
    assert.throws(() => resolveTossThrow(s, 0, 5), /1\.\.6/);
    assert.throws(() => resolveTossThrow(s, 3, 7), /1\.\.6/);
  });

  it('scores batsman runs on mismatch and records wicket on match (1-wicket classic)', () => {
    let s = createMatchState({ hostName: 'Alice', guestName: 'Bob', wickets: 1 });
    s = applyTossCall(s, 'guest', 'EVEN');
    s = resolveTossThrow(s, 2, 4); // sum 6 EVEN -> guest wins
    s = applyBatBowlChoice(s, 'guest', 'BAT'); // guest bats, host bowls

    assert.equal(s.phase, PHASES.INNINGS_1);
    assert.equal(s.battingSide, 'guest');

    // Ball 1: host bowls 2, guest bats 6 -> 6 runs
    s = resolveBall(s, 2, 6);
    assert.equal(s.inningsData[1].runs, 6);
    assert.equal(s.inningsData[1].wicketsLost, 0);
    assert.equal(s.phase, PHASES.INNINGS_1);

    // Ball 2: host bowls 5, guest bats 4 -> 4 runs (total 10)
    s = resolveBall(s, 5, 4);
    assert.equal(s.inningsData[1].runs, 10);

    // Ball 3: both throw 3 -> OUT! Innings ends with target 11
    s = resolveBall(s, 3, 3);
    assert.equal(s.inningsData[1].runs, 10);
    assert.equal(s.inningsData[1].wicketsLost, 1);
    assert.equal(s.target, 11);
    assert.equal(s.phase, PHASES.INNINGS_BREAK);

    // Innings 2: host chases 11
    s = startSecondInnings(s);
    assert.equal(s.phase, PHASES.INNINGS_2);
    assert.equal(s.battingSide, 'host');

    s = resolveBall(s, 6, 1); // 6
    assert.equal(s.phase, PHASES.INNINGS_2);
    s = resolveBall(s, 5, 2); // 11 -> immediate chase win!
    assert.equal(s.phase, PHASES.MATCH_OVER);
    assert.equal(s.result.winner, 'host');
    assert.equal(s.result.marginText, 'Won by 1 wicket');
  });

  it('handles defended win, tie, multi-wicket, and rematch caller swap', () => {
    let s = createMatchState({ wickets: 3, tossCaller: 'guest' });
    s = applyTossCall(s, 'guest', 'EVEN');
    s = resolveTossThrow(s, 1, 1);
    s = applyBatBowlChoice(s, 'guest', 'BOWL'); // host bats first

    s = resolveBall(s, 4, 2); // 4
    s = resolveBall(s, 3, 3); // wicket 1
    assert.equal(s.phase, PHASES.INNINGS_1);
    s = resolveBall(s, 6, 6); // wicket 2
    assert.equal(s.phase, PHASES.INNINGS_1);
    s = resolveBall(s, 1, 1); // wicket 3 -> innings over at 4, target 5
    assert.equal(s.target, 5);
    assert.equal(s.phase, PHASES.INNINGS_BREAK);

    s = startSecondInnings(s);
    s = resolveBall(s, 1, 4); // guest scores 4 (scores level!)
    s = resolveBall(s, 5, 5); // w1
    s = resolveBall(s, 2, 2); // w2
    s = resolveBall(s, 3, 3); // w3 -> TIE!
    assert.equal(s.phase, PHASES.MATCH_OVER);
    assert.equal(s.result.winner, 'TIE');

    // Rematch swaps toss caller
    const r = startRematch(s);
    assert.equal(r.matchNumber, 2);
    assert.equal(r.toss.caller, 'host');
    assert.equal(r.phase, PHASES.TOSS_CALL);
  });
});

describe('Commit-Reveal verification', () => {
  it('commits and verifies valid number + salt and rejects tampering', async () => {
    const salt = generateSalt();
    const commit = await computeCommitment('m1-i1-b1', 'host', 6, salt);

    assert.equal(await verifyCommitment(commit, 'm1-i1-b1', 'host', 6, salt), true);
    assert.equal(await verifyCommitment(commit, 'm1-i1-b1', 'host', 5, salt), false);
    assert.equal(await verifyCommitment(commit, 'm1-i1-b2', 'host', 6, salt), false);
    assert.equal(await verifyCommitment(commit, 'm1-i1-b1', 'guest', 6, salt), false);
  });
});
