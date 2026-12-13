'use strict';

(() => {
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

  const win = $('#win');
  const playButton = $('#play');
  const progressFill = $('#pf');
  const progressLabel = $('#pl');
  const progressPercent = $('#pp');
  const statLine = $('#stat');
  const playError = $('#playError');
  const playErrorText = $('#playErrorText');

  let state = null;
  let mods = [];
  let cosmetics = [];
  let accounts = [];
  let settings = {};
  let modFilter = 'all';
  let modQuery = '';
  let cosmeticFilter = 'all';
  let playState = 'idle';
  let activeLayer = null;
  let layerOpener = null;
  let menuEl = null;

  const MOD_ICONS = {
    'FPS display': '<path d="M4 16a8 8 0 1 1 16 0"/><path d="M12 16l4-5"/>',
    Keystrokes: '<rect x="3" y="6" width="18" height="12" rx="2.5"/><path d="M7 10h.01M11 10h.01M15 10h.01M8 14h8"/>',
    'CPS counter': '<path d="M6 4l12 6-5 2-2 5z"/>',
    'Armor status': '<path d="M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6z"/>',
    'Toggle sprint': '<path d="M13 3L5 14h6l-1 7 8-11h-6z"/>',
    Zoom: '<circle cx="11" cy="11" r="6"/><path d="M20 20l-4.5-4.5M11 8v6M8 11h6"/>',
    'Combo counter': '<path d="M12 3c1 3 4 4.5 4 8.5a4 4 0 0 1-8 0c0-1.5.6-2.6 1.5-3.5.2 1 .9 1.7 1.7 2C11 7.5 11.2 5 12 3z"/>',
    'Hit color': '<path d="M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z"/>',
    'Resource counter': '<path d="M7 4h10l4 5-9 11L3 9z"/><path d="M3 9h18M12 9l-3-5M12 9l3-5"/>',
    'Custom crosshair': '<circle cx="12" cy="12" r="6"/><path d="M12 3v5M12 16v5M3 12h5M16 12h5"/>',
    Skybox: '<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>',
    Freelook: '<path d="M2 12s3.5-6.5 10-6.5S22 12 22 12s-3.5 6.5-10 6.5S2 12 2 12z"/><circle cx="12" cy="12" r="2.8"/>',
    Waypoints: '<path d="M12 21s-6.5-5.7-6.5-11a6.5 6.5 0 0 1 13 0c0 5.3-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.3"/>',
  };

  const CAPE_PATH = 'M6 3h44l5 55c-18 6-36 6-54 0z';

  // Small original previews for the local cosmetics. currentColor follows the accent.
  const COSMETIC_ART = {
    cape_aurora: '<svg viewBox="0 0 56 64" aria-hidden="true"><path d="' + CAPE_PATH + '" fill="currentColor" opacity=".28"/><path d="M12 16c8 5 24 5 32 0M10 28c9 6 27 6 36 0M9 41c10 6 28 6 38 0" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"/></svg>',
    cape_galaxy: '<svg viewBox="0 0 56 64" aria-hidden="true"><path d="' + CAPE_PATH + '" fill="currentColor" opacity=".22"/><circle cx="18" cy="20" r="6" fill="currentColor" opacity=".5"/><circle cx="38" cy="38" r="9" fill="currentColor" opacity=".3"/><circle cx="16" cy="44" r="1.6" fill="currentColor"/><circle cx="30" cy="14" r="1.4" fill="currentColor"/><circle cx="42" cy="23" r="1.8" fill="currentColor"/><circle cx="24" cy="34" r="1.4" fill="currentColor"/></svg>',
    hat_crown: '<svg viewBox="0 0 56 64" aria-hidden="true"><path d="M6 44h44l-4-30-12 11L28 8 22 25 10 14z" fill="currentColor"/><path d="M8 48h40v7H8z" fill="currentColor" opacity=".7"/><circle cx="28" cy="34" r="3" fill="currentColor" opacity=".35"/></svg>',
    hat_horns: '<svg viewBox="0 0 56 64" aria-hidden="true"><path d="M8 54c-4-12-2-26 8-38 2 9 4 14 8 18-6 4-9 10-9 20zM48 54c4-12 2-26-8-38-2 9-4 14-8 18 6 4 9 10 9 20z" fill="currentColor"/><path d="M16 52h24v8H16z" fill="currentColor" opacity=".25"/></svg>',
    wings_angel: '<svg viewBox="0 0 56 64" aria-hidden="true"><path d="M26 56C12 50 4 38 4 22c8 3 14 8 18 15 2-9 4-16 4-22 1 6 3 13 5 22 4-7 10-12 18-15 0 16-8 28-22 34z" fill="currentColor"/><path d="M28 24v32" stroke="currentColor" stroke-width="2" opacity=".4"/></svg>',
    // Mock-only ids used by the selftest.
    'obsidian-cape': '<svg viewBox="0 0 56 64" aria-hidden="true"><path d="M6 3h44l5 55c-18 6-36 6-54 0z" fill="currentColor"/></svg>',
    'ghost-cape': '<svg viewBox="0 0 56 64" aria-hidden="true"><path d="M6 3h44l5 55c-18 6-36 6-54 0z" fill="none" stroke="currentColor" stroke-width="3" opacity=".6"/></svg>',
    hood: '<svg viewBox="0 0 56 64" aria-hidden="true"><path d="M8 56c0-20 8-34 20-34s20 14 20 34z" fill="currentColor" opacity=".7"/><path d="M20 56c0-10 3-17 8-17s8 7 8 17z" fill="currentColor"/></svg>',
  };
  COSMETIC_ART.crown = COSMETIC_ART.hat_crown;
  COSMETIC_ART.wings = COSMETIC_ART.wings_angel;

  function luminance(hex) {
    const value = hex.replace('#', '');
    const full = value.length === 3 ? value.split('').map((c) => c + c).join('') : value;
    const channel = (offset) => {
      const c = parseInt(full.slice(offset, offset + 2), 16) / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * channel(0) + 0.7152 * channel(2) + 0.0722 * channel(4);
  }

  function applyAccent(accent) {
    const color = accent || '#ffffff';
    const on = luminance(color) > 0.5 ? '#000000' : '#ffffff';
    const root = document.documentElement;
    root.style.setProperty('--accent', color);
    root.style.setProperty('--on', on);
    $$('#sw button').forEach((button) => {
      button.setAttribute('aria-pressed', String(button.dataset.a.toLowerCase() === color.toLowerCase()));
    });
  }

  function applySettings() {
    applyAccent(settings.accent);
    win.classList.toggle('calm', !settings.bgMotion);
    document.documentElement.classList.toggle('rm', Boolean(settings.reduceMotion));
    $('#bgm').setAttribute('aria-checked', String(Boolean(settings.bgMotion)));
    $('#rm').setAttribute('aria-checked', String(Boolean(settings.reduceMotion)));
    $('#scale').value = String(settings.uiScale || 100);
    $('#msAppId').value = settings.msAppId || '';
    window.drag.win.setZoom?.(settings.uiScale || 100);
  }

  function memoryLabel(mb) {
    const value = Number(mb) || 3072;
    if (value >= 1024 && value % 1024 === 0) return `${value / 1024} GB`;
    return `${Math.round(value / 1024)} GB`;
  }

  function refreshSetup() {
    const modsOn = mods.filter((mod) => mod.enabled).length;
    const worn = cosmetics.filter((cosmetic) => cosmetic.equipped).length;
    $('#setupVersion').textContent = state?.setup?.version || '1.8.9';
    $('#setupProfile').textContent = state?.setup?.profile || 'Default';
    $('#setupMods').textContent = `${modsOn} on`;
    $('#setupCosmetics').textContent = `${worn} worn`;
    $('#setupMemory').textContent = memoryLabel(settings.memoryMb);
    $('#memoryLabel').textContent = `Memory ${memoryLabel(settings.memoryMb)}`;
    $('#versionLabel').textContent = state?.setup?.version || '1.8.9';
    $('#mc').textContent = `${modsOn} of ${mods.length} mods on.`;

    const wornNames = cosmetics.filter((cosmetic) => cosmetic.equipped).map((cosmetic) => cosmetic.name);
    const previewNote = $('.prev .note');
    if (previewNote) previewNote.textContent = wornNames.length ? `Worn: ${wornNames.join(', ')}` : 'Only you can see cosmetics.';
  }

  function renderChip() {
    const active = accounts.find((account) => account.active) || accounts[0];
    $('#chipName').textContent = active ? active.name : 'No account';
    $('#chipAvatar').textContent = active ? active.name.slice(0, 1).toUpperCase() : '?';
  }

  /* ---------- mods ---------- */

  function renderMods() {
    const list = $('#modList');
    list.textContent = '';
    for (const mod of mods) {
      const card = document.createElement('div');
      card.className = 'r g';
      card.dataset.c = mod.category;
      card.dataset.id = mod.id;

      const icon = document.createElement('span');
      icon.className = 'ico';
      icon.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${MOD_ICONS[mod.name] || ''}</svg>`;

      const text = document.createElement('div');
      text.textContent = mod.name;
      const small = document.createElement('small');
      small.textContent = mod.description;
      text.appendChild(small);

      const toggle = document.createElement('button');
      toggle.className = 'tg';
      toggle.setAttribute('role', 'switch');
      toggle.setAttribute('aria-checked', String(Boolean(mod.enabled)));
      toggle.setAttribute('aria-label', mod.name);
      toggle.addEventListener('click', async () => {
        const next = toggle.getAttribute('aria-checked') !== 'true';
        mod.enabled = next;
        toggle.setAttribute('aria-checked', String(next));
        refreshSetup();
        await window.drag.mods.toggle(mod.id, next);
      });

      card.append(icon, text, toggle);
      list.appendChild(card);
    }
    applyModFilter();
  }

  function applyModFilter() {
    const query = modQuery.trim().toLowerCase();
    $$('#modList .r').forEach((card) => {
      const category = card.dataset.c;
      const text = card.textContent.toLowerCase();
      const matchesCategory = modFilter === 'all' || category === modFilter;
      const matchesQuery = !query || text.includes(query);
      card.hidden = !(matchesCategory && matchesQuery);
    });
  }

  /* ---------- cosmetics ---------- */

  function renderCosmetics() {
    const tiles = $('#cosTiles');
    tiles.textContent = '';
    cosmetics.forEach((cosmetic, index) => {
      const tile = document.createElement('button');
      tile.className = index === 0 ? 'tile wide' : 'tile';
      tile.dataset.c = cosmetic.category;
      tile.dataset.id = cosmetic.id;
      tile.setAttribute('aria-pressed', String(Boolean(cosmetic.equipped)));

      const glyph = document.createElement('i');
      glyph.className = 'pv';
      glyph.innerHTML = COSMETIC_ART[cosmetic.id] || COSMETIC_ART.cape_aurora;

      const name = document.createElement('b');
      name.textContent = cosmetic.name;
      const note = document.createElement('span');
      note.textContent = cosmetic.note || cosmetic.category;

      tile.append(glyph, name, note);
      tile.addEventListener('click', async () => {
        const next = tile.getAttribute('aria-pressed') !== 'true';
        cosmetic.equipped = next;
        tile.setAttribute('aria-pressed', String(next));
        refreshSetup();
        try {
          await window.drag.cosmetics.equip(cosmetic.id, next);
        } catch (error) {
          cosmetic.equipped = !next;
          tile.setAttribute('aria-pressed', String(!next));
          refreshSetup();
          statLine.textContent = error.message || 'The cosmetic could not be saved.';
        }
      });
      tiles.appendChild(tile);
    });
    applyCosmeticFilter();
  }

  function applyCosmeticFilter() {
    $$('#cosTiles .tile').forEach((tile) => {
      tile.hidden = !(cosmeticFilter === 'all' || tile.dataset.c === cosmeticFilter);
    });
  }

  /* ---------- accounts ---------- */

  function renderAccounts() {
    const list = $('#accountList');
    list.textContent = '';
    if (!accounts.length) {
      const empty = document.createElement('div');
      empty.className = 'acc';
      empty.textContent = 'No accounts yet. Add one below.';
      list.appendChild(empty);
      return;
    }
    for (const account of accounts) {
      const row = document.createElement('button');
      row.className = 'acc';
      row.dataset.id = account.id;
      row.setAttribute('aria-current', String(Boolean(account.active)));

      const dot = document.createElement('span');
      dot.className = 'dot';
      const avatar = document.createElement('span');
      avatar.className = 'av';
      avatar.textContent = account.name.slice(0, 1).toUpperCase();
      const name = document.createElement('span');
      name.className = 'acc-name';
      name.textContent = account.name;
      const type = document.createElement('span');
      type.className = 'acc-type';
      type.textContent = account.type === 'microsoft' ? 'Microsoft' : 'Offline';

      const remove = document.createElement('span');
      remove.className = 'ghost';
      remove.textContent = 'Remove';
      remove.setAttribute('role', 'button');
      remove.tabIndex = 0;
      remove.addEventListener('click', async (event) => {
        event.stopPropagation();
        accounts = await window.drag.accounts.remove(account.id);
        renderAccounts();
        renderChip();
      });
      remove.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          event.stopPropagation();
          remove.click();
        }
      });

      row.addEventListener('click', async () => {
        accounts = await window.drag.accounts.setActive(account.id);
        renderAccounts();
        renderChip();
      });

      row.append(dot, avatar, name, type, remove);
      list.appendChild(row);
    }
  }

  async function openAccounts() {
    $('#accErr').hidden = true;
    accounts = await window.drag.accounts.list();
    renderAccounts();
    openLayer($('#accountModal'));
  }

  /* ---------- first run ---------- */

  function openWelcome() {
    $('#welcomeErr').hidden = true;
    openLayer($('#welcome'));
    $('#welcomeName').focus();
  }

  async function finishWelcome(nextAccounts) {
    accounts = nextAccounts || (await window.drag.accounts.list());
    renderAccounts();
    renderChip();
    refreshSetup();
    closeLayer($('#welcome'));
  }

  function startPlay() {
    if (!accounts.length) {
      openWelcome();
      return;
    }
    window.drag.play();
  }

  /* ---------- layers ---------- */

  function openLayer(layer) {
    if (!activeLayer) layerOpener = document.activeElement;
    layer.hidden = false;
    activeLayer = layer;
    const focusable = layer.querySelector('button, input, [tabindex]');
    focusable?.focus();
  }

  function closeLayer(layer) {
    layer.hidden = true;
    if (activeLayer === layer) {
      activeLayer = null;
      if (layerOpener && document.contains(layerOpener)) layerOpener.focus();
      layerOpener = null;
    }
  }

  function closeTopLayer() {
    if (!activeLayer) return false;
    if (activeLayer === $('#msModal')) {
      window.drag.accounts.cancelMicrosoft?.();
      closeLayer(activeLayer);
      return true;
    }
    closeLayer(activeLayer);
    return true;
  }

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && menuEl && !activeLayer) {
      event.preventDefault();
      closeMenu();
      return;
    }
    if (!activeLayer) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      closeTopLayer();
      return;
    }
    if (event.key !== 'Tab') return;
    const focusable = $$('button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])', activeLayer)
      .filter((el) => el.offsetParent !== null);
    if (!focusable.length) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  });

  /* ---------- microsoft dialog ---------- */

  function openMicrosoft(payload) {
    const modal = $('#msModal');
    $('#msCode').textContent = payload.userCode || '----';
    $('#msLink').textContent = payload.verificationUri || '';
    $('#msWait').textContent = 'Waiting for you to finish in the browser';
    $('#msErr').hidden = true;
    $('#copyCode').textContent = 'Copy code';
    if (activeLayer && activeLayer !== modal) closeLayer(activeLayer);
    openLayer(modal);
  }

  window.drag.on('auth', async (payload) => {
    if (payload && payload.error) {
      $('#msErr').textContent = String(payload.error);
      $('#msErr').hidden = false;
      $('#msWait').textContent = 'Sign-in failed.';
      return;
    }
    if (payload && payload.done === true) {
      if (activeLayer === $('#msModal')) closeLayer($('#msModal'));
      accounts = await window.drag.accounts.list();
      renderChip();
      if (!$('#accountModal').hidden) renderAccounts();
      if (!$('#welcome').hidden && accounts.length) await finishWelcome(accounts);
      return;
    }
    if (payload && payload.userCode) openMicrosoft(payload);
  });

  /* ---------- dropdowns ---------- */

  function closeMenu() {
    if (menuEl) {
      menuEl.remove();
      menuEl = null;
    }
  }

  function openMenu(anchor, options, selected, onPick) {
    closeMenu();
    const menu = document.createElement('div');
    menu.className = 'menu';
    menu.setAttribute('role', 'listbox');
    for (const option of options) {
      const item = document.createElement('button');
      item.setAttribute('role', 'option');
      item.setAttribute('aria-selected', String(option.value === selected));
      const dot = document.createElement('span');
      dot.className = 'dot';
      dot.style.background = 'var(--accent)';
      dot.style.width = '6px';
      dot.style.height = '6px';
      dot.style.borderRadius = '50%';
      dot.style.flex = 'none';
      const label = document.createElement('span');
      label.textContent = option.label;
      item.append(dot, label);
      item.addEventListener('click', () => {
        closeMenu();
        onPick(option.value);
      });
      menu.appendChild(item);
    }
    win.appendChild(menu);
    const rect = anchor.getBoundingClientRect();
    const winRect = win.getBoundingClientRect();
    menu.style.left = `${rect.left - winRect.left}px`;
    menu.style.minWidth = `${rect.width}px`;
    menuEl = menu;
    // Flip above the field when the menu would leave the window.
    const below = rect.bottom - winRect.top + 6;
    if (below + menu.offsetHeight > winRect.height - 8) {
      menu.style.top = `${Math.max(8, rect.top - winRect.top - menu.offsetHeight - 6)}px`;
    } else {
      menu.style.top = `${below}px`;
    }
    menu.querySelector('button')?.focus();
  }

  document.addEventListener('mousedown', (event) => {
    if (menuEl && !menuEl.contains(event.target) && !event.target.closest('.field')) closeMenu();
  });

  /* ---------- play ---------- */

  function setProgress(percent) {
    const value = Math.max(0, Math.min(100, Number(percent) || 0));
    progressFill.style.width = `${value}%`;
    progressPercent.textContent = `${Math.round(value)}%`;
  }

  function setPlayState(next) {
    playState = next;
    const busy = next === 'installing' || next === 'launching';
    win.classList.toggle('busy', busy);
    win.classList.toggle('has-error', next === 'error');
    playError.hidden = next !== 'error';
    playButton.classList.toggle('is-playing', next === 'playing');
    playButton.textContent = next === 'playing' ? 'Playing' : 'Play';
    playButton.setAttribute('aria-disabled', String(next === 'playing'));
  }

  function handleStatus(next) {
    if (!next) return;
    if (next.state === 'error') {
      statLine.textContent = `Minecraft ${state.version || '1.8.9'}. Could not start.`;
    } else if (next.text) {
      statLine.textContent = next.text;
    }
    switch (next.state) {
      case 'installing':
        setPlayState('installing');
        break;
      case 'launching':
        setPlayState('launching');
        break;
      case 'playing':
        setPlayState('playing');
        break;
      case 'error':
        setPlayState('error');
        playErrorText.textContent = next.text || 'Something went wrong. Try again.';
        break;
      default:
        setPlayState('idle');
        setProgress(0);
        progressLabel.textContent = 'Downloading';
        break;
    }
  }

  window.drag.on('progress', (payload) => {
    if (!payload) return;
    win.classList.add('busy');
    progressLabel.textContent = payload.text || 'Downloading';
    setProgress(payload.percent);
  });

  window.drag.on('status', handleStatus);

  /* ---------- settings wiring ---------- */

  async function saveSettings(patch) {
    settings = await window.drag.settings.set(patch);
    applySettings();
    refreshSetup();
  }

  /* ---------- init ---------- */

  async function init() {
    state = await window.drag.state.get();
    mods = await window.drag.mods.list();
    cosmetics = await window.drag.cosmetics.list();
    accounts = state.accounts || (await window.drag.accounts.list());
    settings = state.settings || (await window.drag.settings.get());

    applySettings();
    renderChip();
    renderMods();
    renderCosmetics();
    refreshSetup();
    if (state.status) handleStatus(state.status);
    else setPlayState('idle');
    if (!accounts.length) openWelcome();

    // window controls
    $('#winMin').addEventListener('click', () => window.drag.win.minimize());
    $('#winMax').addEventListener('click', () => window.drag.win.maximize());
    $('#winClose').addEventListener('click', () => window.drag.win.close());

    // tabs
    $$('.nav button').forEach((button) => {
      button.addEventListener('click', () => {
        closeMenu();
        $$('.nav button').forEach((other) => other.setAttribute('aria-selected', String(other === button)));
        $$('.view').forEach((view) => view.classList.toggle('on', view.id === button.dataset.v));
      });
    });

    // play
    playButton.addEventListener('click', () => {
      if (playButton.getAttribute('aria-disabled') === 'true') return;
      startPlay();
    });
    $('#retry').addEventListener('click', () => {
      setPlayState('idle');
      startPlay();
    });

    // first run: offline name or Microsoft, no hidden default account
    $('#welcomeOffline').addEventListener('click', async () => {
      $('#welcomeErr').hidden = true;
      try {
        const next = await window.drag.accounts.addOffline($('#welcomeName').value);
        $('#welcomeName').value = '';
        await finishWelcome(next);
      } catch (error) {
        $('#welcomeErr').textContent = error.message || 'Could not add that account.';
        $('#welcomeErr').hidden = false;
      }
    });
    $('#welcomeName').addEventListener('keydown', (event) => {
      if (event.key === 'Enter') $('#welcomeOffline').click();
    });
    $('#welcomeMs').addEventListener('click', async () => {
      $('#welcomeErr').hidden = true;
      try {
        await window.drag.accounts.addMicrosoft();
      } catch (error) {
        $('#welcomeErr').textContent = error.message || 'Could not start Microsoft sign-in.';
        $('#welcomeErr').hidden = false;
      }
    });

    // version and memory
    $('#versionField').addEventListener('click', () => {
      openMenu($('#versionField'), [{ value: '1.8.9', label: '1.8.9' }], state.setup.version, () => {});
    });
    $('#memoryField').addEventListener('click', () => {
      const options = [1024, 2048, 3072, 4096, 6144, 8192].map((mb) => ({ value: mb, label: memoryLabel(mb) }));
      openMenu($('#memoryField'), options, Number(settings.memoryMb), async (value) => {
        await saveSettings({ memoryMb: value });
      });
    });

    $('#openFolder').addEventListener('click', () => window.drag.shell.openFolder());

    // mods search and categories
    $('#modSearch').addEventListener('input', (event) => {
      modQuery = event.target.value;
      applyModFilter();
    });
    $$('#mt button').forEach((button) => {
      button.addEventListener('click', () => {
        $$('#mt button').forEach((other) => other.setAttribute('aria-selected', String(other === button)));
        modFilter = button.dataset.f;
        applyModFilter();
      });
    });

    // cosmetics categories
    $$('#ct button').forEach((button) => {
      button.addEventListener('click', () => {
        $$('#ct button').forEach((other) => other.setAttribute('aria-selected', String(other === button)));
        cosmeticFilter = button.dataset.f;
        applyCosmeticFilter();
      });
    });

    // accounts
    $('#accountChip').addEventListener('click', openAccounts);
    $('#closeAccounts').addEventListener('click', () => closeLayer($('#accountModal')));
    $('#accountModal').addEventListener('mousedown', (event) => {
      if (event.target === $('#accountModal')) closeLayer($('#accountModal'));
    });
    $('#msModal').addEventListener('mousedown', (event) => {
      if (event.target === $('#msModal')) closeTopLayer();
    });
    $('#addOffline').addEventListener('click', async () => {
      const input = $('#offlineName');
      const errorEl = $('#accErr');
      errorEl.hidden = true;
      try {
        accounts = await window.drag.accounts.addOffline(input.value);
        input.value = '';
        renderAccounts();
      } catch (error) {
        errorEl.textContent = error.message || 'Could not add that account.';
        errorEl.hidden = false;
      }
    });
    $('#addMs').addEventListener('click', async () => {
      $('#accErr').hidden = true;
      try {
        await window.drag.accounts.addMicrosoft();
      } catch (error) {
        $('#accErr').textContent = error.message || 'Could not start Microsoft sign-in.';
        $('#accErr').hidden = false;
      }
    });
    $('#offlineName').addEventListener('keydown', (event) => {
      if (event.key === 'Enter') $('#addOffline').click();
    });

    // microsoft dialog
    $('#copyCode').addEventListener('click', async () => {
      const code = $('#msCode').textContent;
      try {
        if (window.drag.shell.copyText) await window.drag.shell.copyText(code);
        else await navigator.clipboard.writeText(code);
        $('#copyCode').textContent = 'Copied';
        setTimeout(() => {
          $('#copyCode').textContent = 'Copy code';
        }, 1400);
      } catch {
        $('#msErr').textContent = 'Copy the code above by hand.';
        $('#msErr').hidden = false;
      }
    });
    $('#cancelMs').addEventListener('click', () => {
      window.drag.accounts.cancelMicrosoft?.();
      closeLayer($('#msModal'));
    });

    // settings
    $$('#sw button').forEach((button) => {
      button.addEventListener('click', () => saveSettings({ accent: button.dataset.a }));
    });
    $('#bgm').addEventListener('click', () => {
      const next = $('#bgm').getAttribute('aria-checked') !== 'true';
      $('#bgm').setAttribute('aria-checked', String(next));
      saveSettings({ bgMotion: next });
    });
    $('#rm').addEventListener('click', () => {
      const next = $('#rm').getAttribute('aria-checked') !== 'true';
      $('#rm').setAttribute('aria-checked', String(next));
      saveSettings({ reduceMotion: next });
    });
    $('#scale').addEventListener('change', (event) => saveSettings({ uiScale: Number(event.target.value) }));
    $('#scale').addEventListener('input', (event) => {
      window.drag.win.setZoom?.(Number(event.target.value));
    });
    $('#msAppId').addEventListener('change', (event) => saveSettings({ msAppId: event.target.value.trim() }));
  }

  init().catch((error) => {
    console.error(error);
    statLine.textContent = 'The launcher interface could not start.';
    setPlayState('error');
    playErrorText.textContent = error.message || 'Something went wrong while loading the interface.';
  });
})();
