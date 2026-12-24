'use strict';

/*
 * Pure decoder for the generated cosmetic preview files.
 *
 * No DOM or WebGL here: this module only turns the gzipped DCM1/DCA1 files under
 * renderer/cosmetics/ into plain numbers, and builds the neutral fallback skin.
 * It is loaded before figure3d.js in the launcher and can also be require()d in
 * Node for the tests in launcher-app/tools/cosmetics.test.js.
 *
 * File layouts (little-endian):
 *   mesh:   "DCM1" | u8 flags (bit0 animated) | u8 loopMode (0 loop, 1 pingpong)
 *           | u16 frameCount | f32 fps | f32 minX,minY,minZ,maxX,maxY,maxZ
 *           | f32 headroom | frame0
 *   anim:   "DCA1" | frames 1..frameCount-1
 *   frame:  u16 quadCount | quadCount * (u8 flags bit0 emissive
 *           | 4 * (i16 x,y,z + u32 ARGB))
 * Coordinates are quantized as round(coord * 64).
 */
(function (root) {
  const MESH_MAGIC = 'DCM1';
  const ANIM_MAGIC = 'DCA1';
  const COORD_SCALE = 64;
  const MAX_COORD = 500;
  const MAX_RAW_BYTES = 32 * 1024 * 1024;

  function fail(message) {
    throw new Error('Cosmetic preview data: ' + message);
  }

  function asBytes(value, what) {
    if (value instanceof Uint8Array) return value;
    if (value instanceof ArrayBuffer) return new Uint8Array(value);
    if (ArrayBuffer.isView(value)) return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
    fail(what + ' is not binary data');
  }

  /** Inflates one gzip member with the platform DecompressionStream. */
  async function gunzip(data) {
    const bytes = asBytes(data, 'gzip input');
    if (typeof DecompressionStream !== 'function' || typeof Blob !== 'function' || typeof Response !== 'function') {
      fail('gzip decompression (DecompressionStream) is not available');
    }
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
    const out = new Uint8Array(await new Response(stream).arrayBuffer());
    if (out.byteLength > MAX_RAW_BYTES) fail('uncompressed file is too large');
    return out;
  }

  function ascii(view, offset, length) {
    let text = '';
    for (let i = 0; i < length; i++) text += String.fromCharCode(view.getUint8(offset + i));
    return text;
  }

  /** Normal of a quad, matching Mesh.quad: (b - a) x (d - a), fallback up. */
  function computeQuadNormal(vertices) {
    const a = vertices[0];
    const b = vertices[1];
    const d = vertices[3];
    const ux = b.x - a.x;
    const uy = b.y - a.y;
    const uz = b.z - a.z;
    const vx = d.x - a.x;
    const vy = d.y - a.y;
    const vz = d.z - a.z;
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const length = Math.hypot(nx, ny, nz);
    if (length < 1e-6) return { x: 0, y: -1, z: 0 };
    nx /= length;
    ny /= length;
    nz /= length;
    return { x: nx, y: ny, z: nz };
  }

  /** Decodes one frame starting at offset; returns the frame and the next offset. */
  function parseFrame(view, offset, limit, what) {
    const end = limit === undefined ? view.byteLength : limit;
    if (offset < 0 || offset + 2 > end) fail(what + ' is truncated before its quad count');
    const quadCount = view.getUint16(offset, true);
    offset += 2;
    const needed = quadCount * (1 + 4 * 10); // flags + 4 * (3 x i16 + u32 ARGB)
    if (offset + needed > end) fail(what + ' has ' + quadCount + ' quads but is truncated');
    const quads = new Array(quadCount);
    for (let q = 0; q < quadCount; q++) {
      const flags = view.getUint8(offset);
      offset += 1;
      if ((flags & ~1) !== 0) fail(what + ' quad ' + q + ' has unknown flags');
      const vertices = new Array(4);
      for (let v = 0; v < 4; v++) {
        const qx = view.getInt16(offset, true);
        const qy = view.getInt16(offset + 2, true);
        const qz = view.getInt16(offset + 4, true);
        const argb = view.getUint32(offset + 6, true);
        offset += 10;
        const x = qx / COORD_SCALE;
        const y = qy / COORD_SCALE;
        const z = qz / COORD_SCALE;
        if (!(Math.abs(x) < MAX_COORD && Math.abs(y) < MAX_COORD && Math.abs(z) < MAX_COORD)) {
          fail(what + ' quad ' + q + ' has a coordinate out of range');
        }
        vertices[v] = { x, y, z, argb };
      }
      quads[q] = {
        emissive: (flags & 1) !== 0,
        vertices,
        normal: computeQuadNormal(vertices),
      };
    }
    return { frame: { quads }, offset };
  }

  function parseMesh(rawInput) {
    const raw = asBytes(rawInput, 'mesh file');
    if (raw.byteLength < 40) fail('mesh file is too short for the DCM1 header');
    const view = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
    const magic = ascii(view, 0, 4);
    if (magic !== MESH_MAGIC) fail('mesh magic is "' + magic + '", expected "' + MESH_MAGIC + '"');
    const flags = view.getUint8(4);
    if ((flags & ~1) !== 0) fail('mesh has unknown flags');
    const animated = (flags & 1) !== 0;
    const loopMode = view.getUint8(5);
    if (loopMode !== 0 && loopMode !== 1) fail('mesh has an invalid loop mode');
    const frameCount = view.getUint16(6, true);
    if (frameCount < 1 || frameCount > 4096) fail('mesh has an invalid frame count');
    const fps = view.getFloat32(8, true);
    if (!Number.isFinite(fps) || fps < 0) fail('mesh has an invalid fps');
    const bounds = {
      minX: view.getFloat32(12, true),
      minY: view.getFloat32(16, true),
      minZ: view.getFloat32(20, true),
      maxX: view.getFloat32(24, true),
      maxY: view.getFloat32(28, true),
      maxZ: view.getFloat32(32, true),
    };
    for (const value of Object.values(bounds)) {
      if (!Number.isFinite(value)) fail('mesh has non-finite bounds');
    }
    const headroom = view.getFloat32(36, true);
    if (!Number.isFinite(headroom)) fail('mesh has a non-finite headroom');
    if (!animated && frameCount !== 1) fail('static mesh must have exactly one frame');
    const parsed = parseFrame(view, 40, raw.byteLength, 'mesh frame 0');
    if (parsed.offset !== raw.byteLength) fail('mesh frame 0 is followed by unexpected bytes');
    return {
      magic,
      animated,
      loopMode,
      frameCount,
      fps,
      bounds,
      headroom,
      frame0: parsed.frame,
    };
  }

  /** Decodes the animation file: frames 1..frameCount-1 (frameCount from the mesh). */
  function parseAnim(rawInput, frameCount) {
    const raw = asBytes(rawInput, 'animation file');
    if (!Number.isInteger(frameCount) || frameCount < 1) fail('animation needs the mesh frame count');
    if (raw.byteLength < 4) fail('animation file is too short for the DCA1 header');
    const view = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
    const magic = ascii(view, 0, 4);
    if (magic !== ANIM_MAGIC) fail('animation magic is "' + magic + '", expected "' + ANIM_MAGIC + '"');
    const frames = [];
    let offset = 4;
    for (let i = 1; i < frameCount; i++) {
      const parsed = parseFrame(view, offset, raw.byteLength, 'animation frame ' + i);
      frames.push(parsed.frame);
      offset = parsed.offset;
    }
    if (offset !== raw.byteLength) fail('animation has unexpected trailing bytes');
    return { magic, frames };
  }

  /** Decodes already inflated mesh/animation bytes into all frames. */
  function decodeMesh(meshRaw, animRaw) {
    const mesh = parseMesh(meshRaw);
    const frames = [mesh.frame0];
    if (mesh.animated && mesh.frameCount > 1) {
      if (animRaw === undefined || animRaw === null) fail('animated mesh is missing its animation file');
      const anim = parseAnim(animRaw, mesh.frameCount);
      for (const frame of anim.frames) frames.push(frame);
    } else if (animRaw !== undefined && animRaw !== null) {
      fail('static mesh should not have an animation file');
    }
    if (frames.length !== mesh.frameCount) fail('mesh and animation frame counts do not match');
    return {
      magic: mesh.magic,
      animated: mesh.animated,
      loopMode: mesh.loopMode,
      frameCount: mesh.frameCount,
      fps: mesh.fps,
      bounds: mesh.bounds,
      headroom: mesh.headroom,
      frames,
    };
  }

  /** Decodes the gzipped mesh and (for animated items) animation files. */
  async function decodeMeshGz(meshGz, animGz) {
    const meshRaw = await gunzip(meshGz);
    let animRaw = null;
    if (animGz !== undefined && animGz !== null) animRaw = await gunzip(animGz);
    return decodeMesh(meshRaw, animRaw);
  }

  /** A 64 x 64 RGBA neutral fallback skin generated in code (no Mojang assets). */
  function generateNeutralSkin() {
    const width = 64;
    const height = 64;
    const pixels = new Uint8Array(width * height * 4);

    function rgba(hex) {
      const n = parseInt(hex.slice(1), 16);
      return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    }
    function fill(x0, y0, x1, y1, hex) {
      const [r, g, b] = rgba(hex);
      for (let y = Math.max(0, y0); y < Math.min(height, y1); y++) {
        for (let x = Math.max(0, x0); x < Math.min(width, x1); x++) {
          const p = (y * width + x) * 4;
          pixels[p] = r;
          pixels[p + 1] = g;
          pixels[p + 2] = b;
          pixels[p + 3] = 255;
        }
      }
    }

    const HAIR = '#4B5163';
    const SKIN = '#D8BEAA';
    const SKIN_DARK = '#B89682';
    const SHIRT = '#6B7488';
    const SHIRT_DARK = '#565E72';
    const PANTS = '#3E4556';
    const SHOE = '#2E3341';
    const EYE = '#262A34';

    // Head base (u 0, v 0, 8 x 8 x 8).
    fill(0, 0, 32, 16, SKIN);
    fill(8, 0, 24, 8, HAIR);          // top and bottom strips
    fill(0, 8, 8, 16, HAIR);          // right side (hair)
    fill(24, 8, 32, 16, HAIR);        // back
    fill(16, 14, 24, 16, SKIN_DARK);  // neck shadow under the head on the back
    fill(8, 8, 16, 16, SKIN);         // front
    fill(8, 8, 16, 10, HAIR);         // fringe
    fill(9, 11, 11, 13, EYE);
    fill(13, 11, 15, 13, EYE);

    // Body base (u 16, v 16, 8 x 12 x 4).
    fill(16, 16, 40, 32, SHIRT);
    fill(16, 16, 40, 20, SHIRT_DARK); // top and bottom strips
    fill(16, 29, 40, 32, SHIRT_DARK);

    // Right leg base (u 0, v 16) and left leg base (u 16, v 48, 64 x 64 skins only).
    for (const [x, y] of [[0, 16], [16, 48]]) {
      fill(x, y, x + 16, y + 16, PANTS);
      fill(x, y, x + 16, y + 4, SHOE);
      fill(x + 4, y + 12, x + 12, y + 16, SHOE);
    }

    // Right arm base (u 40, v 16) and left arm base (u 32, v 48).
    for (const [x, y] of [[40, 16], [32, 48]]) {
      fill(x, y, x + 16, y + 16, SHIRT);
      fill(x, y, x + 16, y + 4, SHIRT_DARK);
      fill(x + 4, y + 4, x + 12, y + 8, SHIRT_DARK);
      fill(x, y + 12, x + 16, y + 16, SKIN); // hands
      fill(x, y + 15, x + 16, y + 16, SKIN_DARK);
    }

    // Outer layer (u 32+, v 0+ etc.) stays fully transparent.
    return { width, height, pixels };
  }

  const api = {
    MESH_MAGIC,
    ANIM_MAGIC,
    COORD_SCALE,
    MAX_COORD,
    gunzip,
    computeQuadNormal,
    parseFrame,
    parseMesh,
    parseAnim,
    decodeMesh,
    decodeMeshGz,
    generateNeutralSkin,
    neutralSkin: generateNeutralSkin,
  };

  if (typeof module === 'object' && module && module.exports) module.exports = api;
  if (root) root.CosmeticFormat = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
