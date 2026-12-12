'use strict';
const { safeStorage } = require('electron');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

/**
 * Secrets (the model API key today, saved logins later) are encrypted with the
 * operating system's own key store through Electron safeStorage: DPAPI on Windows,
 * the login keychain on macOS, libsecret on Linux. The file on disk only ever holds
 * ciphertext; there is no plaintext copy and no way to read one back out of the UI.
 */
class SecureStore {
  constructor(dir, name) {
    this.file = path.join(dir, name + '.bin');
    this.data = {};
    this._read();
  }

  _read() {
    try {
      const buf = fs.readFileSync(this.file);
      if (!buf.length) return;
      let json;
      if (safeStorage.isEncryptionAvailable()) json = safeStorage.decryptString(buf);
      else if (buf.slice(0, 4).toString('utf8') === 'NYX1') json = this._aesDecrypt(buf.slice(4));
      else json = buf.toString('utf8');
      this.data = JSON.parse(json);
    } catch (_) {
      this.data = {};
    }
  }

  /* Fallback when the OS key store is missing (a Linux box with no keyring).
     Same protection class Chromium itself gives cookies there: a random key in a
     0600 file next to the data, AES-256-GCM. On Windows and macOS this path is
     never used, safeStorage (DPAPI / Keychain) always answers. */
  _fallbackKey() {
    const keyFile = this.file + '.key';
    try {
      const existing = fs.readFileSync(keyFile);
      if (existing.length === 32) return existing;
    } catch (_) {}
    const key = crypto.randomBytes(32);
    fs.mkdirSync(path.dirname(keyFile), { recursive: true });
    fs.writeFileSync(keyFile, key, { mode: 0o600 });
    try { fs.chmodSync(keyFile, 0o600); } catch (_) {}
    return key;
  }

  _aesEncrypt(json) {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', this._fallbackKey(), iv);
    const enc = Buffer.concat([cipher.update(json, 'utf8'), cipher.final()]);
    return Buffer.concat([Buffer.from('NYX1'), iv, cipher.getAuthTag(), enc]);
  }

  _aesDecrypt(buf) {
    const iv = buf.slice(0, 12);
    const tag = buf.slice(12, 28);
    const enc = buf.slice(28);
    const decipher = crypto.createDecipheriv('aes-256-gcm', this._fallbackKey(), iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(enc), decipher.final()]).toString('utf8');
  }

  available() { return true; }

  get(key) { return this.data[key]; }

  set(key, value) {
    if (value == null || value === '') delete this.data[key];
    else this.data[key] = value;
    this._write();
    return !!this.data[key];
  }

  _write() {
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      const json = JSON.stringify(this.data);
      const buf = safeStorage.isEncryptionAvailable()
        ? safeStorage.encryptString(json)
        : this._aesEncrypt(json);
      fs.writeFileSync(this.file, buf, { mode: 0o600 });
    } catch (err) {
      console.error('secure store write failed', err.message);
    }
  }
}

module.exports = { SecureStore };
