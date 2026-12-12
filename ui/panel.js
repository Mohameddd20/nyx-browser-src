'use strict';
const root = document.getElementById('root');
let data = null;
const stack = [];

const act = (type, extra) => window.panel.act(Object.assign({ type }, extra || {}));

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
}

const NS = 'http://www.w3.org/2000/svg';
const PATHS = {
  plus: ['M8 3.2v9.6M3.2 8h9.6'],
  star: ['M8 2.2l1.75 3.9 4.15.45-3.1 2.85.87 4.2L8 11.4l-3.67 2.2.87-4.2L2.1 6.55l4.15-.45z'],
  clock: ['M8 2.8a5.2 5.2 0 1 0 0 10.4 5.2 5.2 0 0 0 0-10.4z', 'M8 4.9v3.4l2.3 1.4'],
  download: ['M8 2.8v7.6M4.9 7.3L8 10.4l3.1-3.1M3.2 13h9.6'],
  zoom: ['M7 2.8a4.2 4.2 0 1 0 0 8.4 4.2 4.2 0 0 0 0-8.4z', 'M10.2 10.2l3 3'],
  print: ['M4.2 6.2V3h7.6v3.2', 'M3 7.2h10v4.2h-1.2', 'M4.2 9.4h7.6v4.2H4.2z'],
  save: ['M3.2 3.2h7.2l2.4 2.4v7.2H3.2z', 'M5.6 3.2v3.2h4.4V3.2', 'M5.6 12.8V9.6h4.8v3.2'],
  code: ['M6.2 5L3.2 8l3 3M9.8 5l3 3-3 3'],
  translate: ['M2.6 4.4h5.2M5.2 2.9v1.5', 'M7.4 4.4c-.2 2.6-1.9 4.4-4.6 5.1', 'M4.4 6.9c.8 1.5 1.9 2.3 3.1 2.7', 'M8.9 13.2l2.1-5.2 2.1 5.2M9.6 11.5h2.8'],
  tools: ['M3 5.4h10M3 10.6h10M6.4 3.7v3.4M9.6 8.9v3.4'],
  gear: ['M8 5.9a2.1 2.1 0 1 0 0 4.2 2.1 2.1 0 0 0 0-4.2z', 'M8 2.6v1.7M8 11.7v1.7M2.6 8h1.7M11.7 8h1.7M4.2 4.2l1.2 1.2M10.6 10.6l1.2 1.2M11.8 4.2l-1.2 1.2M5.4 10.6l-1.2 1.2'],
  power: ['M8 2.9v4.6', 'M5.2 4.6a4.4 4.4 0 1 0 5.6 0'],
  minus: ['M3.5 8h9'],
  expand: ['M6.2 2.8H2.8v3.4M9.8 2.8h3.4v3.4M6.2 13.2H2.8v-3.4M9.8 13.2h3.4v-3.4'],
  chev: ['M9.4 3.8L6 8l3.4 4.2'],
  back: ['M6.6 3.8L10 8l-3.4 4.2'],
  sleep: ['M10.6 2.9a5.5 5.5 0 1 0 0 10.2 4.5 4.5 0 0 1 0-10.2z'],
  x: ['M4.4 4.4l7.2 7.2M11.6 4.4l-7.2 7.2']
};

function icon(name, cls) {
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('class', cls || 'ic');
  for (const d of (PATHS[name] || [])) {
    const p = document.createElementNS(NS, 'path');
    p.setAttribute('d', d);
    svg.appendChild(p);
  }
  return svg;
}

function row(o) {
  const b = el('button', 'item' + (o.sub ? ' has-sub' : ''));
  b.type = 'button';
  b.appendChild(icon(o.icon));
  b.appendChild(el('span', 'lbl', o.label));
  if (o.kbd) b.appendChild(el('span', 'kbd', o.kbd));
  if (o.sub) b.appendChild(icon('chev', 'ic chev'));
  b.addEventListener('click', () => {
    if (o.sub) { stack.push(o.sub); render(); return; }
    act(o.act);
  });
  return b;
}

function sep() { return el('div', 'sep'); }

const MENU = [
  { label: 'تبويب جديد', icon: 'plus', kbd: 'Ctrl T', act: 'new-tab' },
  'sep',
  { label: 'المفضلة', icon: 'star', kbd: 'Ctrl ⇧ O', act: 'bookmarks' },
  { label: 'السجل', icon: 'clock', kbd: 'Ctrl H', act: 'history' },
  { label: 'التنزيلات', icon: 'download', kbd: 'Ctrl J', act: 'downloads' },
  'sep',
  { label: 'التكبير / التصغير', icon: 'zoom', sub: 'zoom' },
  { label: 'طباعة', icon: 'print', kbd: 'Ctrl P', act: 'print' },
  { label: 'حفظ الصفحة باسم', icon: 'save', kbd: 'Ctrl S', act: 'save' },
  { label: 'عرض مصدر الصفحة', icon: 'code', kbd: 'Ctrl U', act: 'source' },
  { label: 'ترجمة الصفحة', icon: 'translate', act: 'translate' },
  { label: 'التابات والرام', icon: 'clock', act: 'tabs-panel' },
  { label: 'استيراد من كروم', icon: 'download', act: 'import-panel' },
  'sep',
  { label: 'أدوات أخرى', icon: 'tools', sub: 'tools' },
  'sep',
  { label: 'الإعدادات', icon: 'gear', kbd: 'Ctrl ,', act: 'settings' },
  { label: 'خروج', icon: 'power', act: 'quit' }
];

function view(name) {
  if (name === 'zoom') {
    const pct = Math.round((data && data.zoom) || 100);
    return [
      { label: 'تكبير', icon: 'plus', kbd: 'Ctrl +', act: 'zoom-in' },
      { label: 'تصغير', icon: 'minus', kbd: 'Ctrl −', act: 'zoom-out' },
      { label: 'الحجم الأصلي', icon: 'zoom', kbd: 'Ctrl 0', act: 'zoom-reset' },
      'sep',
      { label: 'ملء الشاشة', icon: 'expand', kbd: 'F11', act: 'fullscreen' },
      { note: 'الحجم الحالي ' + pct + '٪' }
    ];
  }
  if (name === 'tools') {
    return [
      { label: 'الإضافات', icon: 'tools', act: 'extensions' },
      { label: 'الاختصارات', icon: 'code', act: 'shortcuts' },
      { label: 'أدوات المطوّر', icon: 'gear', kbd: 'F12', act: 'devtools' }
    ];
  }
  return menuItems();
}

function menuItems() {
  if (!data || !data.lockOn) return MENU;
  const i = MENU.findIndex((o) => o && o.act === 'quit');
  const copy = MENU.slice();
  copy.splice(i, 0, { label: 'اقفل المتصفح', icon: 'power', kbd: 'Ctrl ⇧ L', act: 'lock-now' });
  return copy;
}

function render() {
  if (!data) return;
  root.replaceChildren();

  if (data.kind === 'shield') {
    const head = el('div', 'shield-head');
    head.appendChild(el('div', 'shield-num', String(data.count || 0)));
    const right = el('div');
    right.appendChild(el('div', 'shield-site', data.site || '—'));
    right.appendChild(el('div', 'shield-site', data.blockerOnSite ? 'محجوب على هذا الموقع' : 'مش محجوب على الموقع ده'));
    head.appendChild(right);
    root.appendChild(head);

    const r = el('div', 'row');
    const text = el('div');
    text.appendChild(el('div', 'label', 'الحجب على هذا الموقع'));
    text.appendChild(el('div', 'sub', data.blockerOnSite
      ? 'شغّال'
      : (data.blockerGlobal === false ? 'مانع الإعلانات مقفول من الإعدادات' : 'إنت سمحت للموقع ده')));
    r.appendChild(text);
    const sw = el('button', 'switch' + (data.blockerOnSite ? ' on' : ''));
    sw.type = 'button';
    sw.addEventListener('click', () => act('toggle-site'));
    r.appendChild(sw);
    root.appendChild(r);

    if ((data.trackers || []).length) {
      root.appendChild(sep());
      root.appendChild(el('div', 'label', 'مين بيتبعك في الصفحة دي'));
      for (const t of data.trackers) {
        const row = el('div', 'row');
        const text = el('div');
        text.appendChild(el('div', 'label', t.host));
        text.appendChild(el('div', 'sub', t.n + ' طلب'));
        row.appendChild(text);
        root.appendChild(row);
      }
    }
    root.appendChild(el('div', 'note',
      'القائمة: ' + (data.listSize || 0) + ' نطاق · محجوب في الجلسة: ' + (data.blockedTotal || 0)));
    root.appendChild(sep());
    const cs = el('button', 'item');
    cs.type = 'button';
    cs.appendChild(icon('power'));
    cs.appendChild(el('span', 'lbl', 'امسح بيانات الموقع ده'));
    cs.addEventListener('click', () => act('clear-site'));
    root.appendChild(cs);
    root.appendChild(sep());
    const b = el('button', 'item');
    b.type = 'button';
    b.appendChild(icon('star'));
    b.appendChild(el('span', 'lbl', data.bookmarked ? 'إزالة من المفضلة' : 'أضف الصفحة للمفضلة'));
    b.appendChild(el('span', 'kbd', 'Ctrl D'));
    b.addEventListener('click', () => act('bookmark'));
    root.appendChild(b);
    fitHeight();
    return;
  }

  if (data.kind === 'import') {
    const head = el('div', 'imp-head');
    head.appendChild(el('div', 'imp-title', 'استيراد من كروم'));
    head.appendChild(el('div', 'imp-sub', 'بننقل مفضلتك وسجلك من كروم للمتصفح ده. مرة واحدة وخلاص.'));
    root.appendChild(head);

    const list = data.chromeProfiles || [];
    if (!list.length) {
      const empty = el('div', 'imp-empty');
      empty.appendChild(el('div', 'imp-empty-t', 'مفيش كروم على الجهاز ده'));
      empty.appendChild(el('div', 'imp-empty-s', 'لو كروم متسطّب في مكان تاني، قولّي وأنا أدوّر عليه.'));
      root.appendChild(empty);
      fitHeight();
      return;
    }

    for (const pr of list) {
      const card = el('div', 'imp-card');
      const top = el('div', 'imp-top');
      const av = el('div', 'imp-av', String(pr.name || 'D').slice(0, 1).toUpperCase());
      top.appendChild(av);
      const meta = el('div', 'imp-meta');
      meta.appendChild(el('div', 'imp-name', pr.name));
      const chips = el('div', 'imp-chips');
      chips.appendChild(el('span', 'chip', pr.bookmarks + ' مفضلة'));
      chips.appendChild(el('span', 'chip' + (pr.history ? '' : ' dim'), pr.history ? 'فيه سجل' : 'مفيش سجل'));
      chips.appendChild(el('span', 'chip dim', pr.passwords ? 'فيه باسوردات' : 'مفيش باسوردات'));
      meta.appendChild(chips);
      top.appendChild(meta);
      card.appendChild(top);

      const go = el('button', 'imp-go');
      go.type = 'button';
      go.appendChild(el('span', null, 'استورد من الملف ده'));
      go.addEventListener('click', () => {
        go.disabled = true;
        go.textContent = 'بينقل…';
        act('import-chrome', { dir: pr.dir });
      });
      card.appendChild(go);
      root.appendChild(card);
    }
    root.appendChild(el('div', 'note', 'المفضلة والسجل بيتنقلوا. الباسوردات مش بتتقري من كروم لأن مفتاحها مربوط بويندوز. تصدّرها CSV من إعدادات كروم وأنا أستوردها.'));
    fitHeight();
    return;
  }

  if (data.kind === 'tabs') {
    const st = data.sleepStats || { total: 0, saved: 0, sleeping: 0 };
    const head = el('div', 'tab-head');
    const big = el('div', 'tab-num');
    big.appendChild(el('span', 'tab-num-v', String(st.total)));
    big.appendChild(el('span', 'tab-num-u', 'م.ب'));
    head.appendChild(big);
    const right = el('div', 'tab-head-r');
    right.appendChild(el('div', 'tab-head-t', 'شغال دلوقتي · ' + (data.tabs || []).length + ' تاب'));
    right.appendChild(el('div', 'tab-head-s', st.sleeping ? (st.sleeping + ' نايم · وفّرت ' + st.saved + ' م.ب') : 'مفيش تابات نايمة'));
    head.appendChild(right);
    root.appendChild(head);

    const sleepRow = el('div', 'row');
    const stText = el('div');
    stText.appendChild(el('div', 'label', 'تنويم التابات البعيدة'));
    stText.appendChild(el('div', 'sub', 'بعد ' + (data.sleepAfterMin || 30) + ' دقيقة من غير استخدام'));
    sleepRow.appendChild(stText);
    const sw = el('button', 'switch' + (data.sleepOn ? ' on' : ''));
    sw.type = 'button';
    sw.addEventListener('click', () => act('toggle-sleep'));
    sleepRow.appendChild(sw);
    root.appendChild(sleepRow);

    const now = el('button', 'item');
    now.type = 'button';
    now.appendChild(icon('sleep'));
    now.appendChild(el('span', 'lbl', 'نوّم البعيد دلوقتي'));
    now.addEventListener('click', () => act('sleep-now'));
    root.appendChild(now);
    root.appendChild(sep());

    for (const t of (data.tabs || []).slice(0, 7)) {
      const row = el('div', 'row');
      const text = el('div', 'tab-row-t');
      text.appendChild(el('div', 'label', t.title || 'تبويب'));
      const bits = [];
      if (t.active) bits.push('الحالي');
      if (t.audible) bits.push('صوته شغال');
      if (t.sleeping) bits.push('نايم · كان بياخد ' + (t.mb || 0) + ' م.ب');
      else bits.push((t.mb || 0) + ' م.ب');
      text.appendChild(el('div', 'sub', bits.join(' · ')));
      row.appendChild(text);
      if (t.sleeping) {
        const w = el('button', 'mini', 'صحّي');
        w.type = 'button';
        w.addEventListener('click', () => act('wake-tab', { id: t.id }));
        row.appendChild(w);
      } else if (!t.active) {
        const x = el('button', 'mini icon-mini');
        x.type = 'button';
        x.title = 'اقفل التاب';
        x.appendChild(icon('x', 'ic'));
        x.addEventListener('click', () => act('close-tab-id', { id: t.id }));
        row.appendChild(x);
      }
      root.appendChild(row);
    }
    root.appendChild(el('div', 'note', 'الأرقام من نظام التشغيل مباشرة. التاب النايم بيقفل صفحته ويسيب مكانه، وبيرجع أول ما تدوس عليه.'));
    fitHeight();
    return;
  }

  if (data.kind === 'video') {
    const v = data.video || { status: 'none', items: [] };
    if (v.status !== 'ready') {
      root.appendChild(el('div', 'note', 'مش متاح على الموقع ده'));
      if (v.drm) root.appendChild(el('div', 'note', 'الفيديو محمي بـ DRM، ومش ممكن يتنزّل في المتصفح.'));
      fitHeight();
      return;
    }
    const head = el('div', 'shield-head');
    head.appendChild(el('div', 'shield-num', String((v.items || []).length)));
    const right = el('div');
    right.appendChild(el('div', 'shield-site', 'فيديو على الصفحة'));
    right.appendChild(el('div', 'shield-site', 'هيتحفظ في التنزيلات'));
    head.appendChild(right);
    root.appendChild(head);
    for (const it of (v.items || []).slice(0, 3)) {
      let name = 'فيديو';
      try {
        const last = new URL(it.url).pathname.split('/').filter(Boolean).pop() || '';
        name = decodeURIComponent(last).split('?')[0] || 'فيديو';
      } catch (_) {}
      const b = el('button', 'item');
      b.type = 'button';
      b.appendChild(icon('download'));
      b.appendChild(el('span', 'lbl', name.length > 24 ? name.slice(0, 23) + '…' : name));
      b.addEventListener('click', () => act('video-get', { url: it.url }));
      root.appendChild(b);
    }
    fitHeight();
    return;
  }

  if (data.kind === 'profile') {
    const head = el('div', 'prof-head');
    const av = el('div', 'prof-av', (data.profileName || 'n').slice(0, 1).toUpperCase());
    head.appendChild(av);
    const who = el('div');
    who.appendChild(el('div', 'prof-name', data.profileName || 'ملف بدون اسم'));
    who.appendChild(el('div', 'prof-sub', 'ملف شخصي محلي على الجهاز ده'));
    head.appendChild(who);
    root.appendChild(head);
    root.appendChild(sep());

    const edit = el('button', 'item');
    edit.type = 'button';
    edit.appendChild(icon('gear'));
    edit.appendChild(el('span', 'lbl', 'تخصيص الملف الشخصي'));
    edit.addEventListener('click', () => act('edit-profile'));
    root.appendChild(edit);

    const st = el('button', 'item');
    st.type = 'button';
    st.appendChild(icon('tools'));
    st.appendChild(el('span', 'lbl', 'الإعدادات'));
    st.appendChild(el('span', 'kbd', 'Ctrl ,'));
    st.addEventListener('click', () => act('settings'));
    root.appendChild(st);
    fitHeight();
    return;
  }

  const here = stack[stack.length - 1] || null;
  if (here) {
    const head = el('button', 'item back');
    head.type = 'button';
    head.appendChild(icon('back', 'ic'));
    head.appendChild(el('span', 'lbl', here === 'zoom' ? 'التكبير / التصغير' : 'أدوات أخرى'));
    head.addEventListener('click', () => { stack.pop(); render(); });
    root.appendChild(head);
    root.appendChild(sep());
  }

  for (const o of view(here)) {
    if (o === 'sep') { root.appendChild(sep()); continue; }
    if (o.note) { root.appendChild(el('div', 'note', o.note)); continue; }
    root.appendChild(row(o));
  }
  fitHeight();
}

let fitTimer = null;
let lastFit = 0;
function fitHeight() {
  if (fitTimer) cancelAnimationFrame(fitTimer);
  fitTimer = requestAnimationFrame(() => {
    fitTimer = null;
    const h = Math.ceil(root.getBoundingClientRect().height) + 14;
    if (h && h !== lastFit) { lastFit = h; act('resize', { h }); }
  });
}

// keep the panel sized to its content as fonts, rows and submenus settle
if (window.ResizeObserver) new ResizeObserver(() => fitHeight()).observe(root);
if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => fitHeight()).catch(() => {});

window.panel.onData((next) => { data = next; render(); });

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { if (stack.length) { stack.pop(); render(); } else act('close'); }
});
