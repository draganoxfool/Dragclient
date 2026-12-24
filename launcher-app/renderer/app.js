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
  let externalMods = [];
  let cosmetics = [];
  let accounts = [];
  let settings = {};
  let updateInfo = null;
  let maintenance = {};
  let modFilter = 'all';
  let modQuery = '';
  let cosmeticFilter = 'all';
  let playState = 'idle';
  let activeLayer = null;
  let layerOpener = null;
  let figure = null;
  let menuEl = null;

  const ART = {
    gauge: '<path d="M4 16a8 8 0 1 1 16 0"/><path d="M12 16l4-5"/>',
    keys: '<rect x="3" y="6" width="18" height="12" rx="2.5"/><path d="M7 10h.01M11 10h.01M15 10h.01M8 14h8"/>',
    click: '<path d="M6 4l12 6-5 2-2 5z"/>',
    shield: '<path d="M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6z"/>',
    bolt: '<path d="M13 3L5 14h6l-1 7 8-11h-6z"/>',
    zoom: '<circle cx="11" cy="11" r="6"/><path d="M20 20l-4.5-4.5M11 8v6M8 11h6"/>',
    flame: '<path d="M12 3c1 3 4 4.5 4 8.5a4 4 0 0 1-8 0c0-1.5.6-2.6 1.5-3.5.2 1 .9 1.7 1.7 2C11 7.5 11.2 5 12 3z"/>',
    drop: '<path d="M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z"/>',
    cross: '<circle cx="12" cy="12" r="6"/><path d="M12 3v5M12 16v5M3 12h5M16 12h5"/>',
    moon: '<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>',
    eye: '<path d="M2 12s3.5-6.5 10-6.5S22 12 22 12s-3.5 6.5-10 6.5S2 12 2 12z"/><circle cx="12" cy="12" r="2.8"/>',
    pin: '<path d="M12 21s-6.5-5.7-6.5-11a6.5 6.5 0 0 1 13 0c0 5.3-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.3"/>',
    ping: '<path d="M4 20V10M9 20V6M14 20V9M19 20V4"/>',
    clock: '<circle cx="12" cy="12" r="8"/><path d="M12 8v4l3 2"/>',
    chip: '<rect x="7" y="7" width="10" height="10" rx="2"/><path d="M12 3v4M12 17v4M3 12h4M17 12h4M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2"/>',
    bottle: '<path d="M10 3h4v3l3 4v10H7V10l3-4z"/><path d="M7 13h10"/>',
    compass: '<circle cx="12" cy="12" r="8"/><path d="M15 9l-2 5-4 2 2-5z"/>',
    list: '<path d="M4 6h16M4 12h16M4 18h16"/>',
    users: '<circle cx="9" cy="8" r="3"/><path d="M3 20a6 6 0 0 1 12 0"/><path d="M16 5.5a3 3 0 0 1 0 5M18 20a6 6 0 0 0-3-5"/>',
    chat: '<path d="M4 5h16v11H9l-5 4z"/>',
    gear: '<circle cx="12" cy="12" r="3"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.5 5.5l2 2M16.5 16.5l2 2M18.5 5.5l-2 2M7.5 16.5l-2 2"/>',
    sparkle: '<path d="M12 3l2 6 6 2-6 2-2 6-2-6-6-2 6-2z"/>',
    cube: '<path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z"/><path d="M12 12l8-4.5M12 12l-8-4.5M12 12v9"/>',
    tooltip: '<path d="M4 5h16v10H10l-6 4z"/><path d="M8 9h8M8 12h5"/>',
    grid: '<path d="M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z"/>',
    star: '<path d="M12 3l2.8 5.7 6.2.9-4.5 4.4 1 6.2-5.5-3-5.5 3 1-6.2L3 9.6l6.2-.9z"/>',
    sliders: '<path d="M4 8h10M18 8h2M4 16h4M12 16h8"/><circle cx="16" cy="8" r="2"/><circle cx="10" cy="16" r="2"/>',
  };

  const MOD_ICONS = {
    fps: ART.gauge, cps: ART.click, keystrokes: ART.keys, ping: ART.ping,
    coordinates: ART.compass, direction: ART.compass, clock: ART.clock, memory: ART.chip,
    armor_status: ART.shield, potion_effects: ART.bottle, combo_counter: ART.flame,
    speed: ART.bolt, toggle_sprint: ART.bolt, zoom: ART.zoom, freelook: ART.eye,
    waypoints: ART.pin, skybox: ART.moon, crosshair: ART.cross, hit_color: ART.drop,
    item_physics: ART.cube, chat: ART.chat, scoreboard: ART.list, tab_list: ART.users,
    tooltips: ART.tooltip, smart_fps: ART.sparkle, client: ART.gear, block_outline: ART.cube,
    held_item_info: ART.cube, item_counter: ART.grid, paperdoll: ART.users,
    discord_rich_presence: ART.chat,
  };

  const CATEGORY_ART = {
    hud: ART.grid,
    pvp: ART.star,
    visual: ART.eye,
    utility: ART.sliders,
    social: ART.chat,
    client: ART.gear,
    external: ART.sparkle,
  };

  const EXTERNAL_ICONS = {
    ksyxis: ART.sparkle,
    'phosphor-legacy': ART.moon,
    optifabric: ART.cube,
    optifine: ART.bolt,
  };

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
    if (figure) figure.setAccent(color);
    $$('#sw button').forEach((button) => {
      button.setAttribute('aria-pressed', String(button.dataset.a.toLowerCase() === color.toLowerCase()));
    });
  }

  function applySettings() {
    applyAccent(settings.accent);
    win.classList.toggle('calm', !settings.bgMotion);
    document.documentElement.classList.toggle('rm', Boolean(settings.reduceMotion));
    if (figure) figure.setReduceMotion(settings.reduceMotion);
    if (figure && figure.setShowMySkin) figure.setShowMySkin(settings.showMySkin !== false);
    $('#bgm').setAttribute('aria-checked', String(Boolean(settings.bgMotion)));
    $('#rm').setAttribute('aria-checked', String(Boolean(settings.reduceMotion)));
    $('#showSkin').setAttribute('aria-checked', String(settings.showMySkin !== false));
    $('#au').setAttribute('aria-checked', String(Boolean(settings.autoUpdate)));
    if (!$('#auStatus').dataset.state) {
      $('#auStatus').textContent = settings.autoUpdate ? 'On' : 'Off';
    }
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
    const modsOn = mods.filter((mod) => mod.enabled).length + externalMods.filter((mod) => mod.installed).length;
    const modsTotal = mods.length + externalMods.length;
    const worn = cosmetics.filter((cosmetic) => cosmetic.equipped).length;
    $('#setupVersion').textContent = state?.setup?.version || '1.8.9';
    $('#setupProfile').textContent = state?.setup?.profile || 'Default';
    $('#setupMods').textContent = `${modsOn} on`;
    $('#setupCosmetics').textContent = `${worn} worn`;
    $('#setupMemory').textContent = memoryLabel(settings.memoryMb);
    $('#memoryLabel').textContent = `Memory ${memoryLabel(settings.memoryMb)}`;
    $('#versionLabel').textContent = state?.setup?.version || '1.8.9';
    $('#mc').textContent = `${modsOn} of ${modsTotal} mods on. Optional add-ons download on demand.`;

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
      const art = MOD_ICONS[mod.id] || CATEGORY_ART[mod.category] || ART.grid;
      icon.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${art}</svg>`;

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
    for (const mod of externalMods) {
      const card = document.createElement('div');
      card.className = 'r g ext';
      card.dataset.c = 'external';
      card.dataset.id = `ext-${mod.id}`;

      const icon = document.createElement('span');
      icon.className = 'ico';
      const art = EXTERNAL_ICONS[mod.id] || ART.sparkle;
      icon.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${art}</svg>`;

      const text = document.createElement('div');
      text.textContent = mod.name;
      const desc = document.createElement('small');
      desc.textContent = mod.description;
      const stateEl = document.createElement('small');
      stateEl.className = 'ext-state';
      stateEl.textContent = mod.installed
        ? 'Installed — restart Minecraft to load'
        : `Download ${mod.version}`;
      text.append(desc, stateEl);

      const toggle = document.createElement('button');
      toggle.className = 'tg';
      toggle.setAttribute('role', 'switch');
      toggle.setAttribute('aria-checked', String(Boolean(mod.installed)));
      toggle.setAttribute('aria-label', mod.name);
      toggle.addEventListener('click', async () => {
        const next = toggle.getAttribute('aria-checked') !== 'true';
        toggle.disabled = true;
        stateEl.dataset.error = 'false';
        stateEl.textContent = next ? `Downloading ${mod.name}...` : `Removing ${mod.name}...`;
        try {
          if (next) await window.drag.mods.external.install(mod.id);
          else await window.drag.mods.external.remove(mod.id);
          externalMods = await window.drag.mods.external.list();
          renderMods();
          refreshSetup();
        } catch (error) {
          stateEl.textContent = error.message || `${mod.name} could not be changed.`;
          stateEl.dataset.error = 'true';
          toggle.disabled = false;
        }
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

  let cosmeticsObserver = null;
  const thumbnailQueue = [];
  let thumbnailBusy = false;

  function cosmeticGroup(cosmetic) {
    if (cosmetic.group) return cosmetic.group;
    const type = String(cosmetic.type || '').toUpperCase();
    if (type === 'CAPE') return 'capes';
    if (type === 'WINGS') return 'wings';
    if (type === 'AURA') return 'auras';
    return 'head';
  }

  async function pumpThumbnails() {
    if (thumbnailBusy) return;
    thumbnailBusy = true;
    while (thumbnailQueue.length) {
      const job = thumbnailQueue.shift();
      try {
        const renderer = window.CosmeticFigure && window.CosmeticFigure.renderThumbnail;
        const ok = renderer ? await renderer(job.canvas, job.cosmetic, { width: 128, height: 128, time: 0.65 }) : false;
        if (!ok) job.canvas.hidden = true;
      } catch (_) {
        job.canvas.hidden = true;
      }
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    thumbnailBusy = false;
  }

  function enqueueThumbnail(canvas, cosmetic) {
    thumbnailQueue.push({ canvas, cosmetic });
    pumpThumbnails();
  }

  function cosmeticPreview(cosmetic) {
    const box = document.createElement('i');
    box.className = 'pv';
    const face = cosmetic.cape && cosmetic.cape.face;
    if (face && face.path) {
      const img = new Image();
      img.alt = '';
      img.draggable = false;
      img.decoding = 'async';
      box.appendChild(img);
      return { box, fill() { if (!img.getAttribute('src')) img.src = 'cosmetics/' + face.path; } };
    }
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 128;
    box.appendChild(canvas);
    return { box, fill() { enqueueThumbnail(canvas, cosmetic); } };
  }

  function renderCosmetics() {
    const tiles = $('#cosTiles');
    tiles.textContent = '';
    if (cosmeticsObserver) cosmeticsObserver.disconnect();
    cosmeticsObserver = ('IntersectionObserver' in window)
      ? new IntersectionObserver((entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const tile = entry.target;
          if (tile._fillPreview) {
            const fill = tile._fillPreview;
            tile._fillPreview = null;
            fill();
          }
          cosmeticsObserver.unobserve(tile);
        }
      }, { root: tiles, rootMargin: '120px' })
      : null;

    cosmetics.forEach((cosmetic) => {
      const tile = document.createElement('button');
      tile.className = 'tile';
      tile.dataset.c = cosmeticGroup(cosmetic);
      tile.dataset.id = cosmetic.id;
      tile.setAttribute('aria-pressed', String(Boolean(cosmetic.equipped)));

      const preview = cosmeticPreview(cosmetic);

      const chips = document.createElement('div');
      chips.className = 'chips';
      const rarity = document.createElement('em');
      rarity.className = 'chip rarity';
      rarity.textContent = cosmetic.rarityName || cosmetic.rarity || '';
      rarity.style.setProperty('--chip', cosmetic.rarityColor || '#AAB2C4');
      chips.appendChild(rarity);
      if (cosmetic.season && cosmetic.season.name) {
        const season = document.createElement('em');
        season.className = 'chip season';
        season.textContent = cosmetic.season.name;
        season.style.setProperty('--chip', cosmetic.season.color || '#AAB2C4');
        if (cosmetic.season.chip) season.title = cosmetic.season.chip;
        chips.appendChild(season);
      }

      const name = document.createElement('b');
      name.textContent = cosmetic.name;
      const note = document.createElement('span');
      note.textContent = cosmetic.description || cosmetic.category || '';
      note.title = note.textContent;

      tile.append(preview.box, chips, name, note);
      tile._fillPreview = preview.fill;
      if (cosmeticsObserver) cosmeticsObserver.observe(tile);
      else preview.fill();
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
        showWornCosmetics();
      });
      tiles.appendChild(tile);
    });
    showWornCosmetics();
    applyCosmeticFilter();
  }

  function showWornCosmetics() {
    if (!figure) return;
    figure.setWorn(cosmetics.filter((cosmetic) => cosmetic.equipped));
  }

  function applyCosmeticFilter() {
    $$('#cosTiles .tile').forEach((tile) => {
      tile.hidden = !(cosmeticFilter === 'all' || tile.dataset.c === cosmeticFilter);
      if (!tile.hidden && cosmeticsObserver && tile._fillPreview) {
        cosmeticsObserver.unobserve(tile);
        cosmeticsObserver.observe(tile);
      }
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
        await window.drag.accounts.remove(account.id);
        accounts = await window.drag.accounts.list();
        renderAccounts();
        renderChip();
        refreshSetup();
      });
      remove.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          event.stopPropagation();
          remove.click();
        }
      });

      row.addEventListener('click', async () => {
        await window.drag.accounts.setActive(account.id);
        accounts = await window.drag.accounts.list();
        if (figure && figure.refreshSkin) figure.refreshSkin();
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

  function setAuStatus(text, state) {
    const status = $('#auStatus');
    status.dataset.state = state || 'idle';
    status.textContent = text;
  }

  function showUpdate(result) {
    const install = $('#updateInstall');
    if (!result) {
      updateInfo = null;
      install.hidden = true;
      setAuStatus(settings.autoUpdate ? 'On' : 'Off', 'idle');
      return;
    }
    updateInfo = result;
    const type = result.type || '';
    const version = result.version ? String(result.version) : '';

    if (type === 'checking') {
      install.hidden = true;
      setAuStatus('Checking...', 'checking');
      return;
    }
    if (type === 'available') {
      install.hidden = true;
      setAuStatus(`Version ${version} is available.`, 'available');
      return;
    }
    if (type === 'downloading') {
      install.hidden = true;
      setAuStatus('Downloading the update...', 'checking');
      return;
    }
    if (type === 'progress') {
      install.hidden = true;
      setAuStatus(`Downloading ${version}... ${Math.round(Number(result.percent) || 0)}%`, 'checking');
      return;
    }
    if (type === 'downloaded') {
      install.hidden = false;
      install.textContent = 'Restart to update';
      setAuStatus(`Version ${version} is ready. It installs when Drag Client closes.`, 'ready');
      return;
    }
    if (type === 'latest') {
      install.hidden = true;
      setAuStatus(`You have the latest version (${result.current || version || 'current'}).`, 'latest');
      return;
    }
    if (type === 'unavailable' || type === 'error' || result.ok === false) {
      install.hidden = true;
      setAuStatus(result.error || 'Could not check for updates.', 'error');
      return;
    }

    // Older result shape from a successful check.
    install.hidden = true;
    if (result.available) setAuStatus(`Version ${version} is available.`, 'available');
    else setAuStatus(`You have the latest version (${result.current || version || 'current'}).`, 'latest');
  }

  async function checkUpdates() {
    $('#updateInstall').hidden = true;
    setAuStatus('Checking...', 'checking');
    try {
      const result = await window.drag.updates.check();
      if (result && result.type) showUpdate(result);
    } catch (error) {
      showUpdate({ type: 'error', error: error.message || 'Could not check for updates.' });
    }
  }

  async function installUpdate() {
    $('#updateInstall').hidden = true;
    setAuStatus('Restarting to install the update...', 'checking');
    try {
      await window.drag.updates.install();
    } catch (error) {
      $('#updateInstall').hidden = false;
      setAuStatus(error.message || 'The update could not be installed.', 'error');
    }
  }

  window.drag.on('update', showUpdate);

  /* ---------- maintenance ---------- */

  function setMaintText(selector, text, error) {
    const element = $(selector);
    element.textContent = text;
    if (error) element.dataset.error = 'true';
    else delete element.dataset.error;
  }

  function applyMaintenance() {
    const info = maintenance || {};
    const launcherStatus = $('#launcherMaintStatus');
    if (!info.packaged) {
      setMaintText('#launcherMaintStatus', 'Reinstall and uninstall are available in the installed launcher.');
    } else if (info.portable) {
      setMaintText('#launcherMaintStatus', 'Portable build. Download a newer setup or delete the exe by hand.');
    } else {
      setMaintText('#launcherMaintStatus', `Launcher ${info.version || state?.launcherVersion || ''}. Reinstall or remove Drag Client.`);
    }
    $('#reinstallLauncher').disabled = !info.canReinstallLauncher;
    $('#uninstall').disabled = !info.canUninstall;
    $('#reinstallMod').disabled = false;
  }

  async function refreshMaintenance() {
    try {
      maintenance = await window.drag.maintenance.get();
      applyMaintenance();
    } catch (error) {
      setMaintText('#launcherMaintStatus', error.message || 'Maintenance status is not available.', true);
    }
  }

  function showMaintenance(payload) {
    if (!payload) return;
    if (payload.action === 'reinstall-launcher') {
      const percent = Math.round(Number(payload.percent) || 0);
      setMaintText('#launcherMaintStatus',
        payload.state === 'error'
          ? (payload.text || 'The launcher could not be reinstalled.')
          : `${payload.text || 'Working'}${payload.state === 'downloading' ? ` ${percent}%` : ''}`,
        payload.state === 'error');
      return;
    }
    if (payload.action === 'uninstall') {
      setMaintText('#launcherMaintStatus', payload.text || 'Starting the uninstaller.');
    }
  }

  async function reinstallModFiles() {
    const button = $('#reinstallMod');
    button.disabled = true;
    setMaintText('#modMaintStatus', 'Reinstalling the Drag Client jar...');
    try {
      const result = await window.drag.maintenance.reinstallMod();
      setMaintText('#modMaintStatus', result.changed
        ? 'Drag Client jar reinstalled.'
        : 'Drag Client jar is already up to date.');
    } catch (error) {
      setMaintText('#modMaintStatus', error.message || 'The Drag Client jar could not be reinstalled.', true);
    } finally {
      button.disabled = false;
    }
  }

  async function reinstallLauncher() {
    if (!window.confirm('Download the latest installer and run it? Drag Client will close first.')) return;
    const button = $('#reinstallLauncher');
    button.disabled = true;
    setMaintText('#launcherMaintStatus', 'Looking up the latest installer...');
    try {
      await window.drag.maintenance.reinstallLauncher();
    } catch (error) {
      setMaintText('#launcherMaintStatus', error.message || 'The launcher could not be reinstalled.', true);
      button.disabled = false;
    }
  }

  function openUninstall() {
    $('#maintError').hidden = true;
    $('#removeData').setAttribute('aria-checked', 'false');
    openLayer($('#uninstallModal'));
  }

  async function confirmUninstall() {
    const button = $('#confirmUninstall');
    button.disabled = true;
    $('#maintError').hidden = true;
    const removeData = $('#removeData').getAttribute('aria-checked') === 'true';
    try {
      await window.drag.maintenance.uninstall({ removeMod: true, removeData });
      setMaintText('#launcherMaintStatus', 'Starting the uninstaller...');
    } catch (error) {
      $('#maintError').textContent = error.message || 'Drag Client could not be uninstalled.';
      $('#maintError').hidden = false;
      button.disabled = false;
    }
  }

  window.drag.on('maintenance', showMaintenance);

  /* ---------- init ---------- */

  async function init() {
    state = await window.drag.state.get();
    mods = await window.drag.mods.list();
    externalMods = window.drag.mods.external ? await window.drag.mods.external.list() : [];
    cosmetics = await window.drag.cosmetics.list();
    accounts = state.accounts || (await window.drag.accounts.list());
    settings = state.settings || (await window.drag.settings.get());
    if (state.bundledMicrosoftSignIn && $('#msAppIdHint')) {
      $('#msAppIdHint').textContent = 'Leave empty to use the bundled app; if sign-in fails, paste your own Azure app ID';
    }

    maintenance = state.maintenance || (await window.drag.maintenance.get());
    const cosCanvas = $('#cosCanvas');
    figure = window.CosmeticFigure ? window.CosmeticFigure.create(cosCanvas) : null;
    if (!figure) {
      cosCanvas.hidden = true;
      $('#cosDoll').hidden = false;
    }
    applySettings();
    applyMaintenance();
    renderChip();
    renderMods();
    renderCosmetics();
    refreshSetup();
    if (state.update && state.update.type && state.update.type !== 'idle') showUpdate(state.update);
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
        if (figure) figure.setActive(button.dataset.v === 'cos');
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
        await window.drag.accounts.addOffline($('#welcomeName').value);
        $('#welcomeName').value = '';
        await finishWelcome(await window.drag.accounts.list());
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
        await window.drag.accounts.addOffline(input.value);
        accounts = await window.drag.accounts.list();
        input.value = '';
        renderAccounts();
        renderChip();
        refreshSetup();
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
    $('#showSkin').addEventListener('click', () => {
      const next = $('#showSkin').getAttribute('aria-checked') !== 'true';
      $('#showSkin').setAttribute('aria-checked', String(next));
      saveSettings({ showMySkin: next });
    });
    $('#au').addEventListener('click', async () => {
      const next = $('#au').getAttribute('aria-checked') !== 'true';
      $('#au').setAttribute('aria-checked', String(next));
      await saveSettings({ autoUpdate: next });
      if (next) checkUpdates();
      else showUpdate(null);
    });
    $('#updateCheck').addEventListener('click', checkUpdates);
    $('#updateInstall').addEventListener('click', installUpdate);
    $('#scale').addEventListener('change', (event) => saveSettings({ uiScale: Number(event.target.value) }));
    $('#scale').addEventListener('input', (event) => {
      window.drag.win.setZoom?.(Number(event.target.value));
    });
    $('#msAppId').addEventListener('change', (event) => saveSettings({ msAppId: event.target.value.trim() }));

    // maintenance
    $('#openLogs').addEventListener('click', async () => {
      try {
        const error = await window.drag.shell.openLogs();
        if (error) setMaintText('#launcherMaintStatus', error, true);
      } catch (error) {
        setMaintText('#launcherMaintStatus', error.message || 'The logs folder could not be opened.', true);
      }
    });
    $('#reinstallMod').addEventListener('click', reinstallModFiles);
    $('#reinstallLauncher').addEventListener('click', reinstallLauncher);
    $('#uninstall').addEventListener('click', openUninstall);
    $('#closeUninstall').addEventListener('click', () => closeLayer($('#uninstallModal')));
    $('#cancelUninstall').addEventListener('click', () => closeLayer($('#uninstallModal')));
    $('#uninstallModal').addEventListener('mousedown', (event) => {
      if (event.target === $('#uninstallModal')) closeLayer($('#uninstallModal'));
    });
    $('#removeData').addEventListener('click', () => {
      const next = $('#removeData').getAttribute('aria-checked') !== 'true';
      $('#removeData').setAttribute('aria-checked', String(next));
    });
    $('#confirmUninstall').addEventListener('click', confirmUninstall);
  }

  init().catch((error) => {
    console.error(error);
    statLine.textContent = 'The launcher interface could not start.';
    setPlayState('error');
    playErrorText.textContent = error.message || 'Something went wrong while loading the interface.';
  });
})();
