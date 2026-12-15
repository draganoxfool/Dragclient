# Third-party code in `launcher-app/core`

The core has **no runtime npm dependencies**. It uses only Node.js built-ins
(`fetch`, `crypto`, `zlib`, `fs`, `path`, `child_process`, `string_decoder`) and
ships a small dependency-free ZIP reader for natives jars.

Downloaded at runtime, not bundled or redistributed:

| Component | Source | License |
|---|---|---|
| Minecraft 1.8.9 client, libraries, assets | Mojang / Microsoft | Minecraft EULA; assets are downloaded on the user's machine |
| Mojang `jre-legacy` Java 8 runtime | Mojang | Oracle Java SE / Mojang runtime terms |
| Legacy Fabric loader, intermediary, ASM, Mixin, patched LWJGL 2 | Legacy Fabric / FabricMC | Apache-2.0 (loader, ASM), MIT (Mixin), BSD-style (LWJGL) |
| Drag Client mod jar | this repository | GPL-3.0 |

Optional mods for 1.8.9 (downloaded only when the player asks, never bundled
with the launcher):

| Component | Source | License |
|---|---|---|
| Ksyxis 1.4.6 | https://github.com/VidTu/Ksyxis | MIT |
| Phosphor-Legacy 0.1.5+1.8.9 | https://github.com/Grayray75/phosphor-legacy | LGPL-3.0-only |
| OptiFabric 2.3.6 | https://github.com/tildejustin/optifabric | MPL-2.0 |
| OptiFine 1.8.9 HD U M5 | https://optifine.net/downloads | OptiFine License |

Each jar is pinned by file size and SHA-1 in `data/external-mods.json`; a
mismatch is rejected. OptiFabric comes from Modrinth. OptiFine is downloaded
from its official download page and is not bundled. Legacy VanillaFix was
evaluated and removed: its `PlayerEntityRendererMixin` merges the method our
arm-colour redirect targets, so the two cannot load together.

If a dependency is added later, list it here with its license and keep it
compatible with GPL-3.0 (MIT, BSD, Apache-2.0, ISC, LGPL-3.0 as a separate
optional download).
