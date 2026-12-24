# Launcher real cosmetics - progress

Branch: `feat/launcher-real-cosmetics`

## S1 - Exporter skeleton and recording renderer

### Changes
- Added `core/src/main/java/dev/dragclient/core/tools/RecordingModelRenderer.java`: `ModelRenderer` implementation that stores vertices as float x, y, z + int ARGB and an emissive flag per quad, keeping a column-major 4x4 matrix stack with post-multiplied translate/rotate/scale (same math as `platform/v1_8_9/.../ModelRenderer189`). Ignores u, v and normals.
- Added `core/src/main/java/dev/dragclient/core/tools/CosmeticExporter.java`: CLI skeleton with optional `--check` and output folder (default `launcher-app/renderer/cosmetics`). `--check` exports to a temp folder, compares every file byte for byte and exits with code 1 on any difference. S1 writes 0 files (meshes in S2, capes/catalog in S3).
- Added `exportCosmetics` JavaExec task in `core/build.gradle` (mainClass `dev.dragclient.core.tools.CosmeticExporter`, args `launcher-app/renderer/cosmetics`, working dir repo root).
- Added JUnit test `core/src/test/java/dev/dragclient/core/cosmetic/RecordingModelRendererTest.java`: renders `hat_horns` into `RecordingModelRenderer` and into a direct quad-counting `ModelRenderer`, asserts the quad counts match and every quad has 4 vertices.

### Checks

`$env:JAVA_HOME="D:\Python\Drag\.tools\jdk21"; .\gradlew.bat :core:build --console=plain`

```
Starting a Gradle Daemon, 1 incompatible Daemon could not be reused, use --status for details

> Configure project :platform:v1_21_4
Fabric Loom: 1.16.3

> Configure project :platform:v1_8_9
Fabric Loom: 1.16.3
Legacy Looming: 1.16.1

> Task :core:compileJava
warning: [options] source value 8 is obsolete and will be removed in a future release
warning: [options] target value 8 is obsolete and will be removed in a future release
warning: [options] To suppress warnings about obsolete options, use -Xlint:-options.
3 warnings

> Task :core:processResources UP-TO-DATE
> Task :core:classes
> Task :core:jar
> Task :core:assemble

> Task :core:compileTestJava
warning: [options] source value 8 is obsolete and will be removed in a future release
warning: [options] target value 8 is obsolete and will be removed in a future release
warning: [options] To suppress warnings about obsolete options, use -Xlint:-options.
3 warnings

> Task :core:processTestResources NO-SOURCE
> Task :core:testClasses
> Task :core:test
> Task :core:check
> Task :core:build

[Incubating] Problems report is available at: file:///D:/Python/Drag/build/reports/problems/problems-report.html

BUILD SUCCESSFUL in 47s
5 actionable tasks: 4 executed, 1 up-to-date
```

`$env:JAVA_HOME="D:\Python\Drag\.tools\jdk21"; .\gradlew.bat :core:test --tests dev.dragclient.core.cosmetic.RecordingModelRendererTest --console=plain --rerun-tasks`

```
> Configure project :platform:v1_21_4
Fabric Loom: 1.16.3

> Configure project :platform:v1_8_9
Fabric Loom: 1.16.3
Legacy Looming: 1.16.1

> Task :core:compileJava
warning: [options] source value 8 is obsolete and will be removed in a future release
warning: [options] target value 8 is obsolete and will be removed in a future release
warning: [options] To suppress warnings about obsolete options, use -Xlint:-options.
3 warnings

> Task :core:processResources
> Task :core:classes

> Task :core:compileTestJava
warning: [options] source value 8 is obsolete and will be removed in a future release
warning: [options] target value 8 is obsolete and will be removed in a future release
warning: [options] To suppress warnings about obsolete options, use -Xlint:-options.
3 warnings

> Task :core:processTestResources NO-SOURCE
> Task :core:testClasses
> Task :core:test

[Incubating] Problems report is available at: file:///D:/Python/Drag/build/reports/problems/problems-report.html

BUILD SUCCESSFUL in 7s
4 actionable tasks: 4 executed
```

Export task smoke run:

`.\gradlew.bat :core:exportCosmetics --console=plain`

```
> Task :core:exportCosmetics
Exported 0 file(s) to launcher-app\renderer\cosmetics

BUILD SUCCESSFUL in 1s
```

`.\gradlew.bat :core:exportCosmetics --args=--check --console=plain`

```
> Task :core:exportCosmetics
Cosmetics export matches committed files (0 file(s))

BUILD SUCCESSFUL in 1s
```

### Notes
- Gradle works with the repo-local JDK 21 (`D:\Python\Drag\.tools\jdk21`); no javac fallback needed.
- Unrelated working-tree files (`README.md`, `docs/spotify.md`, `SpotifyAuth.java`, `SpotifyClient.java` on the previous branch) were not touched; `knownbugs.md`, `drag_icon.png`, `drag_logo.png`, `package.json`, `package-lock.json` remain untracked and uncommitted.
- Nothing PENDING for S1.

### Status
DONE - awaiting go-ahead for S2.
