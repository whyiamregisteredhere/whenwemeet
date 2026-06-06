import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

type ClaimPayload = {
  u: number;
  e: number;
  t: string;
};

function keyFromSecret(secret: string): Buffer {
  return createHash('sha256').update(secret, 'utf8').digest();
}

function encodePart(buf: Buffer): string {
  return buf.toString('base64url');
}

function decodePart(part: string): Buffer {
  return Buffer.from(part, 'base64url');
}

export function encodeClaim(input: {
  secret: string;
  userId: number;
  privateText: string;
  expiresAtMs: number;
}): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', keyFromSecret(input.secret), iv);
  const payload: ClaimPayload = {
    u: input.userId,
    e: input.expiresAtMs,
    t: input.privateText
  };
  const plaintext = Buffer.from(JSON.stringify(payload), 'utf8');
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1.${encodePart(iv)}.${encodePart(ciphertext)}.${encodePart(tag)}`;
}

export function decodeClaim(input: {
  secret: string;
  token: string;
  userId: number;
  nowMs: number;
}): string | null {
  try {
    const [version, ivPart, ciphertextPart, tagPart] = input.token.split('.');
    if (version !== 'v1' || !ivPart || !ciphertextPart || !tagPart) return null;
    const decipher = createDecipheriv('aes-256-gcm', keyFromSecret(input.secret), decodePart(ivPart));
    decipher.setAuthTag(decodePart(tagPart));
    const plaintext = Buffer.concat([decipher.update(decodePart(ciphertextPart)), decipher.final()]);
    const parsed = JSON.parse(plaintext.toString('utf8')) as Partial<ClaimPayload>;
    if (parsed.u !== input.userId) return null;
    if (typeof parsed.e !== 'number' || input.nowMs > parsed.e) return null;
    if (typeof parsed.t !== 'string' || parsed.t.trim() === '') return null;
    return parsed.t;
  } catch {
    return null;
  }
}
