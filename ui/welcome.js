'use strict';

const call = (method, args) => window.nyx.call(method, args || {});
let theme = 'dark';

const step1 = document.getElementById('step1');
const step2 = document.getElementById('step2');
const step3 = document.getElementById('step3');
let mode = 'pro';

document.getElementById('start').addEventListener('click', () => {
  step1.hidden = true;
  step2.hidden = false;
  document.getElementById('name').focus();
});

document.getElementById('back').addEventListener('click', () => {
  step2.hidden = true;
  step1.hidden = false;
});

document.getElementById('back2').addEventListener('click', () => {
  step3.hidden = true;
  step2.hidden = false;
});

for (const b of document.querySelectorAll('.mode')) {
  b.addEventListener('click', () => {
    mode = b.dataset.mode;
    for (const o of document.querySelectorAll('.mode')) o.classList.toggle('on', o === b);
  });
}

document.getElementById('skip').addEventListener('click', () => {
  call('profile:save', { name: '', theme: 'dark', mode });
});

for (const b of document.querySelectorAll('.sw')) {
  if (b.dataset.theme === theme) b.classList.add('on');
  b.addEventListener('click', () => {
    theme = b.dataset.theme;
    for (const o of document.querySelectorAll('.sw')) o.classList.toggle('on', o === b);
    preview();
  });
}

document.getElementById('done').addEventListener('click', () => {
  step2.hidden = true;
  step3.hidden = false;
});

document.getElementById('finish').addEventListener('click', () => {
  const name = document.getElementById('name').value.trim();
  call('profile:save', { name, theme, mode });
});

document.getElementById('name').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') document.getElementById('done').click();
});

function preview() {
  document.body.dataset.theme = theme === 'light' ? 'light' : 'dark';
}

window.nyx.get().then((d) => {
  theme = (d.settings && d.settings.theme) || 'dark';
  for (const o of document.querySelectorAll('.sw')) o.classList.toggle('on', o.dataset.theme === theme);
  preview();
});
