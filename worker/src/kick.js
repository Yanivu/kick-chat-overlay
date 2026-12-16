// Kick webhook helpers for the relay (worker/src/index.js). Kept apart because
// the Workers runtime only allows handlers and Durable Object classes as
// exports of the main module, and the tests import these.

export const EVENT = 'channel.reward.redemption.updated';
const MAX_AGE_MS = 5 * 60 * 1000; // Kick's webhook timestamps may be this old at most

export function base64url(bytes) {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function fromBase64(b64) {
  const s = atob(String(b64).replace(/\s+/g, ''));
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

/** Kick's public key (PEM, or just its base64 body) as a WebCrypto key. */
export function importKey(pem) {
  const der = fromBase64(String(pem).replace(/-----(BEGIN|END) PUBLIC KEY-----/g, ''));
  return crypto.subtle.importKey('spki', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
}

/** Kick signs `<message id>.<timestamp>.<raw body>` with RSA-SHA256 (PKCS#1 v1.5), base64. */
export async function verifySignature(key, messageId, timestamp, body, signature) {
  if (!messageId || !timestamp || !signature) return false;
  try {
    return await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, fromBase64(signature), new TextEncoder().encode(`${messageId}.${timestamp}.${body}`));
  } catch {
    return false;
  }
}

/** True if a webhook timestamp (RFC 3339, or Unix seconds/milliseconds) is recent. */
export function isFresh(timestamp, now = Date.now()) {
  const t = /^\d+$/.test(timestamp) ? Number(timestamp) * (timestamp.length > 11 ? 1 : 1000) : Date.parse(timestamp);
  return Number.isFinite(t) && Math.abs(now - t) <= MAX_AGE_MS;
}
