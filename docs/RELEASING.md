# Releasing

Read this before a public build. A tag starts `.github/workflows/release.yml`,
which builds the jars and the launcher on GitHub's machines, adds hashes and
opens a **draft** release. Review the draft, then publish it.

## One-time setup

1. **Code signing certificate** (OV or EV, Windows). Add two repository secrets:
   - `CSC_LINK`: the `.pfx` file, base64 encoded.
   - `CSC_KEY_PASSWORD`: its password.

   With both secrets the workflow signs the exe. Without them the build is
   unsigned and Windows SmartScreen will warn.
2. **Microsoft sign-in**: register a public client app in Azure, allow public
   client flows, and put the ID in the launcher defaults. Until then each user
   must paste their own ID under Settings.
3. **Updates**: the GitHub release is the update feed. electron-builder writes
   `latest.yml` and the blockmap; the workflow uploads both next to the setup
   exe. Keep `publish` in `launcher-app/package.json` on this repository.
   Prereleases are not offered to automatic updates. A manual reinstall can use
   the newest release, including a prerelease.
4. **Discord art**: upload `drag_logo`, `drag_v189` and `drag_v1214` in
   `discord-assets/` to the Discord application art assets.
5. **Legal**: lawyer check for selling a Minecraft client, privacy policy
   review, and the GPL-3.0 source offer for buyers.

## Version bump

Change these together:

- `gradle.properties`: `mod_version`
- `launcher-app/package.json`: `version`
- `README.md`: the exe and jar names
- `CHANGELOG.md`: add the release entry

```bash
JAVA_HOME=<jdk21> ./gradlew :platform:v1_8_9:build :platform:v1_21_4:build
cd launcher-app && npm test
cd launcher-app && npm ci && npm run dist
```

## Tag and publish

```bash
git tag -a v1.0.0 -m "Drag Client 1.0.0"
git push origin v1.0.0
```

The workflow needs about 10 minutes. It uploads:

- `Drag-Client-Setup-<version>.exe` and its `.blockmap`
- `Drag-Client-<version>-portable.exe`
- `latest.yml` for the updater
- the 1.8.9 and 1.21.4 jars
- `SHA256SUMS.txt`

Without `latest.yml` and the blockmap, the installed build cannot update. Keep
all of them together in one release.

Check the draft: install on a clean Windows PC, start the game, and test
Discord on and off. Then publish.

## Never ship

- local data, tokens, `.env`, `dist/` leftovers from an old version
- agent scratch files or prompts
- an unsigned build without saying so in the notes
