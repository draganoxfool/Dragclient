# Plan

Drag Client is a GPL-3.0 fork of Cool Client for Minecraft 1.8.9 and 1.21.4.
It is a legit PvP client: visual and quality-of-life modules only.

## Scope

| Part | What it is | Status |
|---|---|---|
| Java mod | 97 modules, drag-and-drop HUD, themes, shader menu and skybox UI, local cosmetics | works; builds as `dragclient-<mc>-<version>.jar` |
| Electron launcher | frameless 1120x700 UI wired to the Node core (1.8.9 installer, accounts, launch, optional GitHub updates) | working; 1.21.4 not wired in |
| Sharing | none: no server, no store, no telemetry; updates are opt-in from GitHub Releases | by design |

## Layout

- `core/`: version-independent Java 8 code (modules, HUD, menus, cosmetics,
  config, renderer interfaces).
- `platform/v1_8_9`, `platform/v1_21_4`: thin per-version layers (renderer and
  mixins).
- `launcher-app/`: the Electron launcher; plain HTML/CSS/JS renderer, secure
  preload, mock API.
- `core/src/main/resources/assets/dragclient/`: shaders, icon and UI assets.

## Roadmap

1. Finish the launcher core: install Minecraft, Java and Legacy Fabric, add
   Microsoft and offline accounts, launch the game. The API is fixed in
   `.agents/00-CONTRACT.md`.
2. Wire the launcher UI to that core and package it.
3. Keep the mod offline-only; add built-in cosmetics and modules.

## Rules

- GPL-3.0, upstream headers and attribution stay.
- No cheating modules, no token logging, no telemetry; only optional GitHub
  Releases updates.
- Allowed hosts: Mojang/Minecraft, Legacy Fabric and Fabric, Microsoft/Xbox,
  `textures.minecraft.net`, `api.github.com` and GitHub Releases.
