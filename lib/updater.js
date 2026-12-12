'use strict';
const { app } = require('electron');

let autoUpdater = null;
try {
  ({ autoUpdater } = require('electron-updater'));
} catch (_) {
  autoUpdater = null;
}

/**
 * Auto-update over GitHub Releases.
 *
 * The app checks a public release feed, downloads the new installer in the
 * background and installs it on restart - no manual reinstall. The owner and repo
 * come from settings because the build is not tied to one account, and the feed is
 * a plain public repository: the person publishing only uploads two files per
 * release (the installer and latest.yml).
 */
class Updater {
  constructor(getSettings, onState) {
    this.getSettings = getSettings;
    this.onState = onState;
    this.state = { status: 'idle', current: app.getVersion(), version: '', percent: 0, message: '', feed: '' };
    if (!autoUpdater) return;
    autoUpdater.autoDownload = true;
    autoUpdater.autoInstallOnAppQuit = true;
    autoUpdater.logger = null;

    autoUpdater.on('checking-for-update', () => this.set({ status: 'checking', message: 'بيدوّر على تحديث…' }));
    autoUpdater.on('update-available', (info) => this.set({ status: 'available', version: info.version, message: 'فيه إصدار جديد ' + info.version + '، بينزّل دلوقتي' }));
    autoUpdater.on('update-not-available', () => this.set({ status: 'current', message: 'أنت على آخر إصدار' }));
    autoUpdater.on('download-progress', (p) => this.set({ status: 'downloading', percent: Math.round(p.percent || 0), message: 'بينزّل ' + Math.round(p.percent || 0) + '%' }));
    autoUpdater.on('update-downloaded', (info) => this.set({ status: 'ready', version: info.version, percent: 100, message: 'التحديث جاهز — أعد التشغيل عشان يتثبت' }));
    autoUpdater.on('error', (err) => this.set({ status: 'error', message: String(err && err.message ? err.message : err).slice(0, 300) }));
  }

  set(patch) {
    this.state = Object.assign({}, this.state, patch);
    if (this.onState) this.onState(this.state);
  }

  feed() {
    const s = this.getSettings();
    const owner = String(s.updateOwner || '').trim();
    const repo = String(s.updateRepo || '').trim();
    return owner && repo ? { owner, repo } : null;
  }

  configured() {
    if (!app.isPackaged) return false;
    return !!this.feed();
  }

  status() {
    return Object.assign({}, this.state, {
      packaged: app.isPackaged,
      configured: this.configured(),
      auto: !!this.getSettings().updateAuto
    });
  }

  async check(manual) {
    if (!autoUpdater) {
      this.set({ status: 'error', message: 'وحدة التحديث مش موجودة في النسخة دي' });
      return this.status();
    }
    if (!app.isPackaged) {
      this.set({ status: 'dev', message: 'التحديث بيشتغل في النسخة المثبتة بس، مش في نسخة التطوير' });
      return this.status();
    }
    const feed = this.feed();
    if (!feed) {
      this.set({ status: 'unconfigured', message: 'حدّد حساب GitHub والريبو في الإعدادات عشان التحديث يشتغل' });
      return this.status();
    }
    try {
      autoUpdater.setFeedURL({ provider: 'github', owner: feed.owner, repo: feed.repo, releaseType: 'release' });
      this.set({ feed: feed.owner + '/' + feed.repo });
      await autoUpdater.checkForUpdates();
    } catch (err) {
      this.set({ status: 'error', message: String(err && err.message ? err.message : err).slice(0, 300) });
    }
    return this.status();
  }

  quitAndInstall() {
    if (!autoUpdater || this.state.status !== 'ready') return false;
    setImmediate(() => autoUpdater.quitAndInstall(false, true));
    return true;
  }
}

module.exports = { Updater };
