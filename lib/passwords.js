'use strict';

/**
 * Saved logins, single device.
 *
 * The records live inside the app's SecureStore: DPAPI through Electron safeStorage
 * on Windows and macOS, and the AES-256-GCM fallback the store already uses when no
 * OS key store exists. Nothing here ever touches settings.json, the history store or
 * any log: the plaintext password exists only inside this object while it is needed.
 *
 * Record shape: { origin, username, password, createdAt, updatedAt }
 * Lookups are by exact origin (scheme + host), never by substring, so a lookalike
 * domain cannot inherit a saved login.
 */
class PasswordStore {
  constructor(secure) {
    this.secure = secure;
    this.key = 'savedLogins';
  }

  _all() { return this.secure.get(this.key) || {}; }

  _origin(url) {
    try {
      const u = new URL(url);
      if (u.protocol !== 'https:' && u.hostname !== '127.0.0.1' && u.hostname !== 'localhost') return '';
      return u.origin;
    } catch (_) { return ''; }
  }

  _write(map) { this.secure.set(this.key, map); }

  list() {
    const all = this._all();
    return Object.keys(all).map((k) => {
      const r = all[k];
      return { origin: r.origin, username: r.username, updatedAt: r.updatedAt, count: (r.entries || []).length };
    });
  }

  /** Saved usernames for one origin, never the passwords. */
  usernames(url) {
    const origin = this._origin(url);
    const rec = this._all()[origin];
    if (!rec) return [];
    return (rec.entries || []).map((e) => e.username);
  }

  save(url, username, password) {
    const origin = this._origin(url);
    if (!origin || !username || !password) return false;
    const all = Object.assign({}, this._all());
    const rec = all[origin] || { origin, entries: [] };
    const entries = (rec.entries || []).filter((e) => e.username !== username);
    entries.push({ username, password, updatedAt: Date.now() });
    all[origin] = { origin, entries };
    this._write(all);
    return true;
  }

  /** The password for one origin and username. Only called to fill a field. */
  password(url, username) {
    const origin = this._origin(url);
    const rec = this._all()[origin];
    if (!rec) return '';
    const hit = (rec.entries || []).find((e) => e.username === username);
    return hit ? hit.password : '';
  }

  remove(url, username) {
    const origin = this._origin(url);
    const all = Object.assign({}, this._all());
    const rec = all[origin];
    if (!rec) return false;
    rec.entries = (rec.entries || []).filter((e) => e.username !== username);
    if (!rec.entries.length) delete all[origin];
    this._write(all);
    return true;
  }

  count() {
    const all = this._all();
    return Object.keys(all).reduce((n, k) => n + ((all[k].entries || []).length), 0);
  }
}

module.exports = { PasswordStore };
