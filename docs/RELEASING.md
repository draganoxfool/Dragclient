# Releasing

Read this before a public build. A tag starts `.github/workflows/release.yml`,
which builds the jars and the launcher on GitHub's machines, adds hashes and
opens a **draft** release. Review the draft and run `docs/smoke-test.md`, then
publish it.

## One-time setup

1. **Code signing certificate** (OV or EV, Windows). Add two repository secrets:
   - `CSC_LINK`: the `.pfx` file, base64 encoded.
   - `CSC_KEY_PASSWORD`: its password.

   With both secrets the workflow signs the exe automatically. Without them the
   build is unsigned and Windows SmartScreen will warn. SignPath's free
   open-source program or Azure Trusted Signing are alternatives if you prefer
   not to keep a `.pfx` in repository secrets.
2. **Microsoft sign-in**: register a public client app in Azure, allow public
   client flows, and request Minecraft approval at `aka.ms/mce-reviewappid`.
   Add its client ID as the `MS_APP_ID` repository secret; the workflow embeds
   it as the bundled default. If the secret is empty or sign-in with the
   bundled app fails, the launcher asks users to paste their own ID in Settings.
   Do not reuse another launcher's app ID.
3. **Updates**: the GitHub release is the update feed. The Tauri launcher
   reads the newest release from the GitHub API, compares the tag with its own
   version, downloads the setup exe and checks it against `SHA256SUMS.txt` before
   running it. Prereleases are not offered to automatic updates. A manual
   reinstall can use the newest release, including a prerelease.
4. **Discord art**: upload `drag_logo`, `drag_v189` and `drag_v1214` in
   `discord-assets/` to the Discord application art assets.
5. **Legal**: lawyer check for selling a Minecraft client, privacy policy
   review, and the GPL-3.0 source offer for buyers.

## Version

The git tag is the single source of truth. The release workflow strips the
leading `v` from the tag and runs `node launcher-app/scripts/sync-version.js`,
which updates:

- `gradle.properties` (`mod_version`) and the Gradle build
- `launcher-app/package.json` and `package-lock.json`
- `launcher-app/src-tauri/Cargo.toml` and `tauri.conf.json`
- `launcher-app/launcher-core/Cargo.toml` (used by the HTTP user agent and launch args)
- `core/src/main/java/dev/dragclient/core/DragClient.java` (`VERSION`)

Do not bump these by hand for a release. For a local check without a tag, run
`node launcher-app/scripts/sync-version.js --check`. Update `CHANGELOG.md`
under `Unreleased` before tagging.

The release ships the **1.8.9** mod jar and launcher. The `platform/v1_21_4`
module still compiles in CI but is experimental and is not wired into the
launcher, so its jar is not attached to releases.

## Tag and publish

```bash
git tag -a v1.0.0 -m "Drag Client 1.0.0"
git push origin v1.0.0
```

The workflow needs about 10 minutes. It uploads:

- `Drag Client_<version>_x64-setup.exe` (Tauri NSIS installer)
- the 1.8.9 jar
- `SHA256SUMS.txt`

The Tauri build has no portable exe yet and no `latest.yml`; the launcher's own
updater reads the release assets directly. Old Electron installs cannot
auto-update to 2.26.0, so ask those users to install it once by hand.

Check the draft: install on a clean Windows PC, follow `docs/smoke-test.md`,
and scan the files on VirusTotal. Then publish.

## Never ship

- local data, tokens, `.env`, `dist/` leftovers from an old version
- agent scratch files or prompts
- an unsigned build without saying so in the notes
