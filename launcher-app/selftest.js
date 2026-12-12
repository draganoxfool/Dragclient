'use strict';

const fs = require('node:fs');
const path = require('node:path');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Drives the renderer through every tab, the accent presets, the account and
 * Microsoft dialogs and the Play states, writing screenshots to
 * launcher-app/selftest/. The window is transparent, so screenshots are taken
 * after two animation frames plus a short settle and a discarded first capture.
 */
async function runSelftest(win) {
  const outDir = path.join(__dirname, 'selftest');
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });

  win.show();
  win.focus();

  const contents = win.webContents;
  if (contents.isLoading()) {
    await new Promise((resolve) => contents.once('did-finish-load', resolve));
  }
  await sleep(1500); // fonts, first paint and the setup slab's one load animation

  const js = (code) => contents.executeJavaScript(code, true);
  const settle = async () => {
    try {
      await js('new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve(1))))');
    } catch {
      // the page can be mid-navigation; the sleep below still settles it
    }
    await sleep(500);
  };
  const shot = async (name) => {
    await settle();
    await contents.capturePage(); // discard a possibly stale frame
    await sleep(150);
    const image = await contents.capturePage();
    fs.writeFileSync(path.join(outDir, `${name}.png`), image.toPNG());
    console.log(`screenshot ${name}.png`);
  };
  const waitFor = async (expression, timeout = 8000) => {
    const start = Date.now();
    while (Date.now() - start < timeout) {
      if (await js(`Boolean(${expression})`)) return;
      await sleep(120);
    }
    throw new Error(`selftest timeout: ${expression}`);
  };
  const tab = async (view) => {
    await js(`[...document.querySelectorAll('.nav button')].find((b) => b.dataset.v === '${view}').click()`);
    await sleep(700);
  };
  const report = async (label) => {
    const state = await js(`({
      view: document.querySelector('.view.on')?.id || null,
      accountModal: !document.querySelector('#accountModal').hidden,
      msModal: !document.querySelector('#msModal').hidden,
      accent: getComputedStyle(document.documentElement).getPropertyValue('--accent').trim(),
      stat: document.querySelector('#stat').textContent,
      busy: document.querySelector('#win').classList.contains('busy'),
      error: document.querySelector('#win').classList.contains('has-error'),
      menu: Boolean(document.querySelector('.menu'))
    })`);
    console.log(`state ${label}: ${JSON.stringify(state)}`);
    return state;
  };

  await report('play');
  await shot('01-play');

  await tab('cos');
  await shot('02-cosmetics');

  await tab('mods');
  await shot('03-mods');

  await tab('set');
  await shot('04-settings');

  await js(`document.querySelector('.s-crimson').click()`);
  await sleep(700);
  await shot('05-accent-crimson');
  await report('crimson');

  await js(`document.querySelector('.s-violet').click()`);
  await sleep(700);
  await shot('06-accent-violet');

  await js(`document.querySelector('.s-white').click()`);
  await sleep(500);

  await js(`document.querySelector('#accountChip').click()`);
  await sleep(700);
  await shot('07-accounts');
  await report('accounts');

  await js(`document.querySelector('#addMs').click()`);
  await sleep(900);
  await shot('08-microsoft-signin');
  await report('microsoft');

  await js(`document.querySelector('#cancelMs').click()`);
  await sleep(500);
  await js(`document.querySelector('#closeAccounts').click()`);
  await sleep(500);

  await tab('home');
  await js(`document.querySelector('#memoryField').click()`);
  await sleep(500);
  await shot('09-memory-menu');
  await js(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`);
  await sleep(400);

  await js(`document.querySelector('#play').click()`);
  await waitFor(`document.querySelector('#win').classList.contains('busy') && document.querySelector('#pf').style.width !== '0%'`);
  await shot('10-progress');
  await report('progress');

  await waitFor(`document.querySelector('#stat').textContent.includes('Launching')`);
  await shot('11-launching');

  await waitFor(`document.querySelector('#stat').textContent.includes('Running')`);
  await shot('12-playing');
  await report('playing');

  await js(`window.drag._mock.emit('status', { state: 'error', text: 'Minecraft could not start because Java 21 is missing. Install Java 21 and try again.' })`);
  await sleep(150);
  await shot('13-error');
  await report('error');

  await js(`window.drag._mock.emit('status', { state: 'idle', text: 'Minecraft 1.8.9. Up to date.' })`);
  await sleep(500);

  console.log(`selftest wrote ${fs.readdirSync(outDir).length} screenshots to ${outDir}`);
}

module.exports = { runSelftest };
