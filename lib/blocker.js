'use strict';
const fs = require('fs');
const path = require('path');
const https = require('https');

const LIST_URL = 'https://pgl.yoyo.org/adservers/serverlist.php?hostformat=plain&showintro=0&mimetype=plaintext';
const REFRESH_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Host-based ad and tracker blocker.
 *
 * Rules are plain hostnames (Peter Lowe's list, refreshed weekly), so a request is
 * blocked when its host is in the set or is a subdomain of one. Only top-level and
 * sub-frame requests are filtered; first-party navigation is never blocked.
 */
class Blocker {
  constructor(dir) {
    this.cacheFile = path.join(dir, 'blocklist.txt');
    this.bundled = path.join(__dirname, '..', 'data', 'ads.txt');
    this.hosts = new Set();
    this.updatedAt = 0;
    this.stats = new Map(); // host -> count for the active page
  }

  load() {
    let text = '';
    try {
      const st = fs.statSync(this.cacheFile);
      this.updatedAt = st.mtimeMs;
      text = fs.readFileSync(this.cacheFile, 'utf8');
    } catch (_) {
      try { text = fs.readFileSync(this.bundled, 'utf8'); } catch (_) { text = ''; }
    }
    this.hosts = parse(text);
    return this.hosts.size;
  }

  get size() { return this.hosts.size; }

  /** Refresh in the background if the cached list is older than a week. */
  refreshIfStale() {
    if (Date.now() - this.updatedAt < REFRESH_MS) return;
    https.get(LIST_URL, { headers: { 'user-agent': 'NyxBrowser/0.2' } }, (res) => {
      if (res.statusCode !== 200) { res.resume(); return; }
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (c) => { if (body.length < 4e6) body += c; });
      res.on('end', () => {
        const set = parse(body);
        if (set.size < 500) return; // keep the bundled list if the download looks wrong
        this.hosts = set;
        this.updatedAt = Date.now();
        try { fs.writeFileSync(this.cacheFile, body); } catch (_) {}
        console.log('blocklist updated:', set.size, 'hosts');
      });
    }).on('error', () => {});
  }

  /** A host is blocked when it, or any parent domain, is on the list. */
  isBlockedHost(host) {
    if (!host) return false;
    const h = host.toLowerCase();
    if (this.hosts.has(h)) return true;
    let idx = h.indexOf('.');
    while (idx !== -1) {
      if (this.hosts.has(h.slice(idx + 1))) return true;
      idx = h.indexOf('.', idx + 1);
    }
    return false;
  }
}

function parse(text) {
  const set = new Set();
  for (const line of String(text).split(/\r?\n/)) {
    const v = line.trim().toLowerCase();
    if (!v || v.startsWith('#') || v.startsWith('!')) continue;
    if (!/^[a-z0-9.-]+$/.test(v) || !v.includes('.')) continue;
    set.add(v);
  }
  return set;
}

module.exports = { Blocker };
