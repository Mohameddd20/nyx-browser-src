'use strict';
const fs = require('fs');
const path = require('path');

/**
 * Small JSON store with atomic writes. One file per concern.
 * Writes are debounced so a busy session does not thrash the disk.
 */
class Store {
  constructor(dir, name, fallback) {
    this.file = path.join(dir, name + '.json');
    this.fallback = fallback;
    this.data = this._read();
    this.timer = null;
  }

  _read() {
    try {
      const raw = fs.readFileSync(this.file, 'utf8');
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : structuredClone(this.fallback);
    } catch (_) {
      return structuredClone(this.fallback);
    }
  }

  get() { return this.data; }

  set(next) {
    this.data = next;
    this.save();
    return this.data;
  }

  save() {
    if (this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.flush();
    }, 400);
  }

  flush() {
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      const tmp = this.file + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(this.data));
      fs.renameSync(tmp, this.file);
    } catch (err) {
      console.error('store write failed', this.file, err.message);
    }
  }
}

module.exports = { Store };
