export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const ROOM_CODE_LENGTH = 5;

const ALLOWED_SET = new Set(ROOM_CODE_ALPHABET.split(''));

export function generateRoomCode(length = ROOM_CODE_LENGTH) {
  const bytes = new Uint8Array(length);
  if (globalThis.crypto?.getRandomValues) {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }

  let out = '';
  for (let i = 0; i < length; i += 1) {
    out += ROOM_CODE_ALPHABET[bytes[i] % ROOM_CODE_ALPHABET.length];
  }
  return out;
}

/**
 * Normalizes typed room codes or pasted invite URLs (?room=XXXXX).
 */
export function normalizeRoomCode(raw) {
  const input = String(raw || '').trim();
  if (!input) {
    return { valid: false, code: '', reason: 'Enter a 5-character room code.' };
  }

  let candidate = input;
  const urlMatch = input.match(/[?&]room=([A-Za-z0-9_-]+)/i);
  if (urlMatch) {
    candidate = urlMatch[1];
  }

  candidate = candidate.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (candidate.length !== ROOM_CODE_LENGTH) {
    return {
      valid: false,
      code: candidate,
      reason: `Room code must be ${ROOM_CODE_LENGTH} characters (got ${candidate.length}).`,
    };
  }

  for (const ch of candidate) {
    if (!ALLOWED_SET.has(ch)) {
      return {
        valid: false,
        code: candidate,
        reason: `Character "${ch}" is not used in room codes (no O, 0, I, 1, or L).`,
      };
    }
  }

  return { valid: true, code: candidate, reason: '' };
}

export function buildInviteUrl(code, locationObj = globalThis.location) {
  if (!locationObj) return `?room=${code}`;
  const url = new URL(locationObj.href);
  url.searchParams.set('room', code);
  return url.toString();
}
