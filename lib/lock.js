'use strict';
/* Passphrase lock for the browser itself.
   We never keep the passphrase: only a scrypt hash plus its salt, in the encrypted store. */
const crypto = require('crypto');

const N = 16384;
const R = 8;
const P = 1;
const KEYLEN = 32;
const OPTS = { N, r: R, p: P, maxmem: 96 * 1024 * 1024 };

function hash(pass) {
  const salt = crypto.randomBytes(16);
  const key = crypto.scryptSync(String(pass), salt, KEYLEN, OPTS);
  return { salt: salt.toString('hex'), hash: key.toString('hex'), at: Date.now() };
}

function verify(pass, rec) {
  if (!rec || !rec.salt || !rec.hash) return false;
  try {
    const key = crypto.scryptSync(String(pass), Buffer.from(rec.salt, 'hex'), KEYLEN, OPTS);
    const want = Buffer.from(rec.hash, 'hex');
    return want.length === key.length && crypto.timingSafeEqual(want, key);
  } catch (_) {
    return false;
  }
}

module.exports = { hash, verify };
