# Contributing

Drag Client is GPL-3.0. By sending a change you agree it can ship under that
licence with the existing copyright headers.

## Layout

```
core/            client core: modules, HUD, GUI, themes, Discord
platform/        version glue: v1_8_9, v1_21_4
launcher-app/    Tauri launcher, its Rust core (launcher-core), data and tools
docs/            user docs, dev notes, screenshots
discord-assets/  images for the Discord application
```

## Build and test

Needs JDK 21, Rust stable and Node 18 or newer.

```bash
./gradlew build
cd launcher-app
npm ci
npm run dev                   # Tauri launcher from source
npm test                      # Rust core tests
```

Change a module's name, category or default in Java, then regenerate the
launcher data. CI fails if it is stale:

```bash
node launcher-app/tools/generate-modules.js
node launcher-app/tools/generate-modules.js --check
```

## Rules

- Do not commit tokens, passwords, account data or local `dist/` output.
- Do not add telemetry, a bot token or a Drag Client server call.
- Keep 1.8.9 and 1.21.4 compiling. Both are checked.
- Keep the upstream credit in `NOTICE` and the names in `TRADEMARKS.md`.
- Small commits with a clear reason. One topic per commit.
- User-facing changes need a line in `CHANGELOG.md`.

## Pull requests

Say what changed, why, and what you tested. Screenshots help for UI changes.
A build passes does not mean the feature was seen working; say what you did not
test.
