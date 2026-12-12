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

If a dependency is added later, list it here with its license and keep it
compatible with GPL-3.0 (MIT, BSD, Apache-2.0, ISC).
