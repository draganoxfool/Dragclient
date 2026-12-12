# Third-party software

Drag Client is GPL-3.0-only. These components are used at build time, in the
launcher, or in the documentation:

| Component | Version | License | Used for |
|---|---|---|---|
| Electron | 45.x | MIT | desktop launcher shell |
| Unbounded | variable | SIL Open Font License 1.1 | launcher display type |
| Hanken Grotesk | variable | SIL Open Font License 1.1 | launcher body type |
| Gradle Wrapper | as vendored | Apache-2.0 | Java build |
| Fabric Loom / Legacy Looming | as declared | Apache-2.0 | Minecraft build plugins |
| Fabric Loader | 0.18.x | Apache-2.0 | mod loader API |
| JUnit | 4.13.2 | EPL-1.0 | tests only |

The font licenses are bundled next to the fonts in
`launcher-app/renderer/assets/fonts/`. Electron's license is in
`launcher-app/node_modules/electron/LICENSE` after `npm install`.

The Java mod has no runtime dependencies beyond Minecraft, Fabric Loader and
the Java 8 standard library.
