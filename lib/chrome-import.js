'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');

/**
 * Import from an existing Chrome install on the same machine.
 *
 * Bookmarks are plain JSON. History is SQLite: we copy the file first so we never
 * hold a lock on Chrome's own database, then read it with node:sqlite read-only.
 * Passwords are NOT read: Chrome encrypts them with a DPAPI-protected key that
 * Electron's safeStorage cannot open, so they need either a CSV export from Chrome
 * or a native helper. We say that plainly instead of half-doing it.
 */

function candidateRoots() {
  const out = [];
  const home = os.homedir();
  if (process.platform === 'win32') {
    const local = process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local');
    out.push(path.join(local, 'Google', 'Chrome', 'User Data'));
    out.push(path.join(local, 'Google', 'Chrome Beta', 'User Data'));
    out.push(path.join(local, 'Chromium', 'User Data'));
    out.push(path.join(local, 'Microsoft', 'Edge', 'User Data'));
  } else if (process.platform === 'darwin') {
    out.push(path.join(home, 'Library', 'Application Support', 'Google', 'Chrome'));
  } else {
    out.push(path.join(home, '.config', 'google-chrome'));
    out.push(path.join(home, '.config', 'chromium'));
  }
  return out.filter((p) => { try { return fs.statSync(p).isDirectory(); } catch (_) { return false; } });
}

function profiles() {
  const found = [];
  for (const root of candidateRoots()) {
    let names = [];
    try { names = fs.readdirSync(root); } catch (_) { continue; }
    for (const name of names) {
      if (name !== 'Default' && !/^Profile \d+$/.test(name)) continue;
      const dir = path.join(root, name);
      const info = { name, dir, bookmarks: 0, history: 0, passwords: 0 };
      try {
        const b = JSON.parse(fs.readFileSync(path.join(dir, 'Bookmarks'), 'utf8'));
        info.bookmarks = countBookmarks(b.roots || {});
      } catch (_) {}
      try {
        const st = fs.statSync(path.join(dir, 'History'));
        if (st.size > 0) info.history = st.size;
      } catch (_) {}
      try {
        const st = fs.statSync(path.join(dir, 'Login Data'));
        if (st.size > 0) info.passwords = st.size;
      } catch (_) {}
      found.push(info);
    }
  }
  return found;
}

function countBookmarks(node) {
  let n = 0;
  const walk = (x) => {
    if (!x) return;
    if (x.type === 'url') n++;
    if (Array.isArray(x.children)) x.children.forEach(walk);
  };
  for (const k of Object.keys(node)) walk(node[k]);
  return n;
}

function readBookmarks(dir) {
  const out = [];
  let raw;
  try { raw = JSON.parse(fs.readFileSync(path.join(dir, 'Bookmarks'), 'utf8')); } catch (_) { return out; }
  const walk = (node) => {
    if (!node) return;
    if (node.type === 'url' && /^https?:/i.test(node.url || '')) {
      out.push({ url: node.url, title: node.name || node.url, added: Number(node.date_added) || 0 });
    }
    if (Array.isArray(node.children)) node.children.forEach(walk);
  };
  for (const k of Object.keys(raw.roots || {})) walk(raw.roots[k]);
  return out;
}

function readHistory(dir, limit) {
  const src = path.join(dir, 'History');
  const tmp = path.join(os.tmpdir(), 'nyx-chrome-history-' + process.pid + '.db');
  try {
    fs.copyFileSync(src, tmp);
    const { DatabaseSync } = require('node:sqlite');
    const db = new DatabaseSync(tmp, { readOnly: true });
    const rows = db.prepare(
      "SELECT url, title, visit_count, CAST(last_visit_time AS TEXT) AS lvt FROM urls WHERE url LIKE 'http%' ORDER BY last_visit_time DESC LIMIT ?"
    ).all(limit || 500);
    db.close();
    return rows.map((r) => ({
      url: r.url,
      title: r.title || r.url,
      visits: Number(r.visit_count) || 1,
      // Chrome stores microseconds since 1601-01-01
      at: Math.round(Number(r.lvt) / 1000 - 11644473600000)
    }));
  } catch (e) {
    console.log('[chrome-import] history read failed:', e && e.message);
    return [];
  } finally {
    try { fs.unlinkSync(tmp); } catch (_) {}
  }
}

module.exports = { profiles, readBookmarks, readHistory };
