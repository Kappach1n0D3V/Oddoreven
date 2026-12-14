import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  ROOM_CODE_ALPHABET,
  ROOM_CODE_LENGTH,
  generateRoomCode,
  normalizeRoomCode,
  buildInviteUrl,
} from '../src/net/roomCode.js';

describe('Room Code utilities', () => {
  it('generates valid 5-character unambiguous codes', () => {
    for (let i = 0; i < 40; i += 1) {
      const code = generateRoomCode();
      assert.equal(code.length, ROOM_CODE_LENGTH);
      for (const ch of code) {
        assert.ok(ROOM_CODE_ALPHABET.includes(ch), `Unexpected char ${ch}`);
      }
    }
  });

  it('normalizes lowercase, hyphens, spaces, and full invite URLs', () => {
    assert.deepEqual(normalizeRoomCode('k7m-4p'), { valid: true, code: 'K7M4P', reason: '' });
    assert.deepEqual(normalizeRoomCode('  ab 34c '), { valid: true, code: 'AB34C', reason: '' });
    assert.deepEqual(
      normalizeRoomCode('https://kappach1n0d3v.github.io/Oddoreven/?room=x9y2z'),
      { valid: true, code: 'X9Y2Z', reason: '' },
    );
  });

  it('rejects empty, wrong-length, or ambiguous characters', () => {
    assert.equal(normalizeRoomCode('').valid, false);
    assert.equal(normalizeRoomCode('ABC').valid, false);
    assert.equal(normalizeRoomCode('AB0CD').valid, false);
    assert.equal(normalizeRoomCode('ABICD').valid, false);
  });

  it('builds a clean invite URL preserving path', () => {
    const fakeLoc = { href: 'https://kappach1n0d3v.github.io/Oddoreven/' };
    assert.equal(
      buildInviteUrl('K7M4P', fakeLoc),
      'https://kappach1n0d3v.github.io/Oddoreven/?room=K7M4P',
    );
  });
});
