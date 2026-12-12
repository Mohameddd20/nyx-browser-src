'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

/**
 * nyx extension package v1: one JSON file, so the browser can verify it and
 * unpack it with no third-party tooling on any OS.
 *
 * {
 *   "nyxPackage": 1,
 *   "manifest": { "id": "...", "name": "...", "version": "1.0.0", "description": "...",
 *                 "permissions": ["..."], "action": "capture-full-page" | "none" },
 *   "files": { "relative/path.js": "<base64>", ... }
 * }
 */
class NyxPackage {
  static sha256(file) {
    const buf = fs.readFileSync(file);
    return crypto.createHash('sha256').update(buf).digest('hex');
  }

  static read(file) {
    const raw = fs.readFileSync(file, 'utf8');
    let pkg;
    try { pkg = JSON.parse(raw); } catch (_) { throw new Error('الملف مش JSON صالح'); }
    if (!pkg || pkg.nyxPackage !== 1) throw new Error('صيغة الحزمة مش مدعومة');
    const m = pkg.manifest || {};
    if (!m.id || !m.name || !m.version) throw new Error('المانيفست ناقص id أو name أو version');
    if (!/^[a-z0-9._-]+$/i.test(m.id)) throw new Error('الـ id فيه حروف مش مسموحة');
    return {
      sha256: NyxPackage.sha256(file),
      manifest: {
        id: String(m.id),
        name: String(m.name),
        version: String(m.version),
        description: m.description ? String(m.description) : '',
        permissions: Array.isArray(m.permissions) ? m.permissions.map(String) : [],
        action: m.action ? String(m.action) : 'none',
        icon: m.icon ? String(m.icon) : ''
      },
      files: pkg.files && typeof pkg.files === 'object' ? pkg.files : {}
    };
  }

  static unpack(pkg, dir) {
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(dir, { recursive: true });
    const names = Object.keys(pkg.files);
    if (!names.length) throw new Error('الحزمة مفيش فيها ملفات');
    for (const rel of names) {
      const target = path.resolve(dir, rel);
      if (!target.startsWith(path.resolve(dir) + path.sep)) throw new Error('مسار غير مسموح: ' + rel);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, Buffer.from(String(pkg.files[rel]), 'base64'));
    }
    fs.writeFileSync(path.join(dir, 'nyx-manifest.json'), JSON.stringify(pkg.manifest, null, 2));
    return dir;
  }
}

module.exports = { NyxPackage };
