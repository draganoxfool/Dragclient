'use strict';

/*
 * WebGL preview of the player figure wearing the generated cosmetics (S6).
 *
 * Geometry model space matches PlayerFigure.java exactly: origin at the neck,
 * y down, front facing -z, head top y = -8, feet y = 24. The renderer maps it
 * to world space with y up and the front facing +z, then rotates the figure and
 * applies D5 lighting:
 *   - emissive quads are unlit;
 *   - every other quad is shaded by two directional lights from normals
 *     computed in JS (exported quads use Mesh.quad's normal, skin/cape quads use
 *     the normals from PlayerFigure.java);
 *   - quads with any alpha < 255 are drawn after the opaque pass, sorted back
 *     to front, with depth writes disabled.
 *
 * D3: cosmetic colours come only from the exported default-colour ARGB values;
 * the launcher accent never recolours a cosmetic.
 */
(function () {
  const CF = (typeof globalThis !== 'undefined' && globalThis.CosmeticFormat)
    ? globalThis.CosmeticFormat
    : (typeof require === 'function' ? require('./cosmetic-format.js') : null);
  const DEG = Math.PI / 180;
  const TEX_WHITE = 0;
  const TEX_SKIN = 1;
  const TEX_CAPE = 2;
  const STRIDE = 10; // x, y, z, r, g, b, a, u, v, tex
  const BASE = 'cosmetics/';

  function norm3(x, y, z) {
    const l = Math.hypot(x, y, z) || 1;
    return [x / l, y / l, z / l];
  }

  // Two directional lights in world space (D5).
  const LIGHT_A = norm3(0.35, 0.75, 0.55);
  const LIGHT_B = norm3(-0.60, 0.15, -0.65);

  function lightingFactor(n, emissive) {
    if (emissive) return 1;
    const d1 = Math.max(0, n[0] * LIGHT_A[0] + n[1] * LIGHT_A[1] + n[2] * LIGHT_A[2]);
    const d2 = Math.max(0, n[0] * LIGHT_B[0] + n[1] * LIGHT_B[1] + n[2] * LIGHT_B[2]);
    return Math.min(1, 0.45 + 0.42 * d1 + 0.20 * d2);
  }

  function argbParts(argb) {
    return [
      ((argb >>> 16) & 255) / 255,
      ((argb >>> 8) & 255) / 255,
      (argb & 255) / 255,
      ((argb >>> 24) & 255) / 255,
    ];
  }

  // ------------------------------------------------------------------ matrices
  // Column-vector convention; array is column-major (same as WebGL uniforms).

  function identity() {
    const m = new Float32Array(16);
    m[0] = m[5] = m[10] = m[15] = 1;
    return m;
  }

  function mul(a, b) {
    const o = new Float32Array(16);
    for (let c = 0; c < 4; c++) {
      for (let r = 0; r < 4; r++) {
        let s = 0;
        for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k];
        o[c * 4 + r] = s;
      }
    }
    return o;
  }

  function translation(x, y, z) {
    const m = identity();
    m[12] = x;
    m[13] = y;
    m[14] = z;
    return m;
  }

  function rotation(ax, ay, az, degrees) {
    const l = Math.hypot(ax, ay, az) || 1;
    const x = ax / l, y = ay / l, z = az / l;
    const a = degrees * DEG;
    const c = Math.cos(a), s = Math.sin(a), t = 1 - c;
    const m = identity();
    m[0] = t * x * x + c;     m[4] = t * x * y - s * z; m[8] = t * x * z + s * y;
    m[1] = t * x * y + s * z; m[5] = t * y * y + c;     m[9] = t * y * z - s * x;
    m[2] = t * x * z - s * y; m[6] = t * y * z + s * x; m[10] = t * z * z + c;
    return m;
  }

  function transformPoint(m, x, y, z) {
    return [
      m[0] * x + m[4] * y + m[8] * z + m[12],
      m[1] * x + m[5] * y + m[9] * z + m[13],
      m[2] * x + m[6] * y + m[10] * z + m[14],
    ];
  }

  function transformDir(m, x, y, z) {
    return [
      m[0] * x + m[4] * y + m[8] * z,
      m[1] * x + m[5] * y + m[9] * z,
      m[2] * x + m[6] * y + m[10] * z,
    ];
  }

  function perspective(out, fovy, aspect, near, far) {
    const f = 1 / Math.tan(fovy / 2);
    out.fill(0);
    out[0] = f / aspect;
    out[5] = f;
    out[10] = (far + near) / (near - far);
    out[11] = -1;
    out[14] = (2 * far * near) / (near - far);
    return out;
  }

  function lookAt(out, eye, center, up) {
    let zx = eye[0] - center[0], zy = eye[1] - center[1], zz = eye[2] - center[2];
    let len = Math.hypot(zx, zy, zz) || 1;
    zx /= len; zy /= len; zz /= len;
    let xx = up[1] * zz - up[2] * zy;
    let xy = up[2] * zx - up[0] * zz;
    let xz = up[0] * zy - up[1] * zx;
    len = Math.hypot(xx, xy, xz) || 1;
    xx /= len; xy /= len; xz /= len;
    const yx = zy * xz - zz * xy;
    const yy = zz * xx - zx * xz;
    const yz = zx * xy - zy * xx;
    out[0] = xx; out[1] = yx; out[2] = zx; out[3] = 0;
    out[4] = xy; out[5] = yy; out[6] = zy; out[7] = 0;
    out[8] = xz; out[9] = yz; out[10] = zz; out[11] = 0;
    out[12] = -(xx * eye[0] + xy * eye[1] + xz * eye[2]);
    out[13] = -(yx * eye[0] + yy * eye[1] + yz * eye[2]);
    out[14] = -(zx * eye[0] + zy * eye[1] + zz * eye[2]);
    out[15] = 1;
    return out;
  }

  // ------------------------------------------------------------------ geometry builder

  function makeBuilder() {
    const opaque = [];
    const transparent = [];
    let current = identity();
    const stack = [];

    function push() {
      stack.push(current);
      current = current.slice();
    }
    function pop() {
      current = stack.pop() || identity();
    }
    function apply(local) {
      current = mul(current, local);
    }

    /**
     * Adds one quad. points/uvs have 4 entries each in the order the Java
     * `quad` helper uses (top-left, bottom-left, bottom-right, top-right).
     * colors is either one ARGB value or four ARGB values.
     */
    function addQuad(points, uvs, normal, colors, tex, emissive, forceTransparent) {
      const nLocal = norm3(normal[0], normal[1], normal[2]);
      const nWorldRaw = transformDir(current, nLocal[0], nLocal[1], nLocal[2]);
      const nWorld = norm3(nWorldRaw[0], nWorldRaw[1], nWorldRaw[2]);
      const shade = lightingFactor(nWorld, emissive);
      const verts = new Array(4);
      let transparentQuad = Boolean(forceTransparent);
      let cx = 0, cy = 0, cz = 0;
      for (let i = 0; i < 4; i++) {
        const p = points[i];
        const w = transformPoint(current, p[0], p[1], p[2]);
        const parts = argbParts(Array.isArray(colors) ? colors[i] : colors);
        if (parts[3] < 254.5 / 255) transparentQuad = true;
        const r = Math.min(1, parts[0] * shade);
        const g = Math.min(1, parts[1] * shade);
        const b = Math.min(1, parts[2] * shade);
        verts[i] = [w[0], w[1], w[2], uvs[i][0], uvs[i][1], r, g, b, parts[3]];
        cx += w[0]; cy += w[1]; cz += w[2];
      }
      const quad = { verts, tex, center: [cx / 4, cy / 4, cz / 4] };
      (transparentQuad ? transparent : opaque).push(quad);
    }

    return {
      opaque, transparent,
      push, pop, apply,
      translate(x, y, z) { apply(translation(x, y, z)); },
      rotate(degrees, ax, ay, az) { apply(rotation(ax, ay, az, degrees)); },
      setMatrix(m) { current = m; stack.length = 0; },
      addQuad,
      get matrix() { return current; },
    };
  }

  // ------------------------------------------------------------------ module asset cache

  let catalogPromise = null;
  const meshCache = new Map();
  const capeCache = new Map();

  function ensureCatalog() {
    if (!catalogPromise) {
      catalogPromise = fetch(BASE + 'catalog.json')
        .then((r) => {
          if (!r.ok) throw new Error('HTTP ' + r.status);
          return r.json();
        })
        .then((catalog) => {
          const map = new Map();
          for (const item of (catalog && Array.isArray(catalog.items) ? catalog.items : [])) {
            if (item && item.id) map.set(item.id, item);
          }
          return map;
        })
        .catch(() => new Map());
    }
    return catalogPromise;
  }

  function ensureMesh(item) {
    if (!item || !item.mesh || !item.mesh.path) return Promise.resolve(null);
    const id = item.id;
    if (meshCache.has(id)) return meshCache.get(id).promise;
    const entry = { data: null, promise: null };
    const animPath = item.anim && item.anim.path ? BASE + item.anim.path : null;
    entry.promise = Promise.all([
      fetch(BASE + item.mesh.path).then((r) => {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.arrayBuffer();
      }),
      animPath ? fetch(animPath).then((r) => {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.arrayBuffer();
      }) : Promise.resolve(null),
    ]).then(([meshBuf, animBuf]) => {
      return CF.decodeMeshGz(new Uint8Array(meshBuf), animBuf ? new Uint8Array(animBuf) : null);
    }).then((data) => {
      entry.data = data;
      return data;
    }).catch(() => null);
    meshCache.set(id, entry);
    return entry.promise;
  }

  function ensureCape(item) {
    if (!item || !item.cape || !item.cape.strip || !item.cape.strip.path) return Promise.resolve(null);
    const id = item.id;
    if (capeCache.has(id)) return capeCache.get(id).promise;
    const strip = item.cape.strip;
    const entry = { bitmap: null, frames: strip.frames || 24, fps: strip.fps || 15, promise: null };
    entry.promise = fetch(BASE + strip.path)
      .then((r) => {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.blob();
      })
      .then((blob) => {
        if (typeof createImageBitmap === 'function') return createImageBitmap(blob);
        return new Promise((resolve, reject) => {
          const img = new Image();
          const url = URL.createObjectURL(blob);
          img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
          img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('cape image')); };
          img.src = url;
        });
      })
      .then((bitmap) => {
        entry.bitmap = bitmap;
        return entry;
      })
      .catch(() => null);
    capeCache.set(id, entry);
    return entry.promise;
  }

  function neutralSkinCanvas() {
    if (neutralSkinCanvas._canvas) return neutralSkinCanvas._canvas;
    const skin = CF.generateNeutralSkin();
    const canvas = document.createElement('canvas');
    canvas.width = skin.width;
    canvas.height = skin.height;
    const ctx = canvas.getContext('2d');
    const image = ctx.createImageData(skin.width, skin.height);
    image.data.set(skin.pixels);
    ctx.putImageData(image, 0, 0);
    neutralSkinCanvas._canvas = canvas;
    return canvas;
  }

  function loadImage(src) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('skin image'));
      img.src = src;
    });
  }

  // ------------------------------------------------------------------ shaders

  const VERT = [
    'attribute vec3 aPos;',
    'attribute vec4 aColor;',
    'attribute vec2 aUV;',
    'attribute float aTex;',
    'uniform mat4 uProj;',
    'uniform mat4 uView;',
    'varying vec4 vColor;',
    'varying vec2 vUV;',
    'varying float vTex;',
    'void main() {',
    '  vColor = aColor;',
    '  vUV = aUV;',
    '  vTex = aTex;',
    '  gl_Position = uProj * uView * vec4(aPos, 1.0);',
    '}',
  ].join('\n');

  const FRAG = [
    'precision mediump float;',
    'uniform sampler2D uWhite;',
    'uniform sampler2D uSkin;',
    'uniform sampler2D uCape;',
    'varying vec4 vColor;',
    'varying vec2 vUV;',
    'varying float vTex;',
    'void main() {',
    '  vec4 t;',
    '  if (vTex > 1.5) t = texture2D(uCape, vUV);',
    '  else if (vTex > 0.5) t = texture2D(uSkin, vUV);',
    '  else t = texture2D(uWhite, vUV);',
    '  vec4 c = t * vColor;',
    '  if (c.a < 0.01) discard;',
    '  gl_FragColor = c;',
    '}',
  ].join('\n');

  function compile(gl, type, source) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      gl.deleteShader(shader);
      return null;
    }
    return shader;
  }
  // ------------------------------------------------------------------ PlayerFigure geometry

  const WHITE = 0xFFFFFFFF;

  function texQuad(b, pts, uv, normal, tex, forceTransparent) {
    // pts: A,B,C,D ; uv: [u0,v0,u1,v1] for A(u0,v0),B(u0,v1),C(u1,v1),D(u1,v0)
    const uvs = [[uv[0], uv[1]], [uv[0], uv[3]], [uv[2], uv[3]], [uv[2], uv[1]]];
    b.addQuad(pts, uvs, normal, WHITE, tex, false, forceTransparent);
  }

  function skinBox(b, x1, y1, z1, x2, y2, z2, u, v, inflate, legacy) {
    const w = x2 - x1, h = y2 - y1, d = z2 - z1;
    x1 -= inflate; y1 -= inflate; z1 -= inflate;
    x2 += inflate; y2 += inflate; z2 += inflate;
    const su = 1 / 64, sv = 1 / (legacy ? 32 : 64);
    const a = u * su, bb = (u + d) * su, c = (u + d + w) * su;
    const e = (u + d + w + d) * su, f = (u + 2 * d + 2 * w) * su;
    const v0 = v * sv, v1 = (v + d) * sv, v2 = (v + d + h) * sv;
    const outer = inflate > 0;
    texQuad(b, [[x1, y1, z1], [x1, y2, z1], [x2, y2, z1], [x2, y1, z1]], [bb, v1, c, v2], [0, 0, -1], TEX_SKIN, outer);
    texQuad(b, [[x2, y1, z2], [x2, y2, z2], [x1, y2, z2], [x1, y1, z2]], [e, v1, f, v2], [0, 0, 1], TEX_SKIN, outer);
    texQuad(b, [[x1, y1, z2], [x1, y2, z2], [x1, y2, z1], [x1, y1, z1]], [a, v1, bb, v2], [-1, 0, 0], TEX_SKIN, outer);
    texQuad(b, [[x2, y1, z1], [x2, y2, z1], [x2, y2, z2], [x2, y1, z2]], [c, v1, e, v2], [1, 0, 0], TEX_SKIN, outer);
    texQuad(b, [[x1, y1, z2], [x1, y1, z1], [x2, y1, z1], [x2, y1, z2]], [bb, v0, c, v1], [0, -1, 0], TEX_SKIN, outer);
    texQuad(b, [[x1, y2, z1], [x1, y2, z2], [x2, y2, z2], [x2, y2, z1]], [c, v0, e, v1], [0, 1, 0], TEX_SKIN, outer);
  }

  function drawHead(b, skin) {
    skinBox(b, -4, -8, -4, 4, 0, 4, 0, 0, 0, skin.legacy);
    skinBox(b, -4, -8, -4, 4, 0, 4, 32, 0, 0.5, skin.legacy);
  }

  function drawBody(b, skin) {
    skinBox(b, -4, 0, -2, 4, 12, 2, 16, 16, 0, skin.legacy);
    if (!skin.legacy) skinBox(b, -4, 0, -2, 4, 12, 2, 16, 32, 0.25, skin.legacy);
  }

  function drawLimb(b, skin, px, py, roll, swing, right, leg) {
    const w = (!leg && skin.slim) ? 3 : 4;
    let x1, x2;
    if (leg) {
      x1 = -2;
      x2 = x1 + 4;
    } else if (right) {
      x2 = 1;
      x1 = x2 - w;
    } else {
      x1 = -1;
      x2 = x1 + w;
    }
    const y1 = leg ? 0 : -2, y2 = y1 + 12;
    b.push();
    b.translate(px, py, 0);
    if (roll !== 0) b.rotate(roll, 0, 0, 1);
    if (swing !== 0) b.rotate(swing, 1, 0, 0);
    let u, v, ou, ov;
    if (leg) {
      u = (right || skin.legacy) ? 0 : 16;
      v = (right || skin.legacy) ? 16 : 48;
      ou = 0;
      ov = right ? 32 : 48;
    } else {
      u = (right || skin.legacy) ? 40 : 32;
      v = (right || skin.legacy) ? 16 : 48;
      ou = right ? 40 : 48;
      ov = right ? 32 : 48;
    }
    skinBox(b, x1, y1, -2, x2, y2, 2, u, v, 0, skin.legacy);
    if (!skin.legacy) skinBox(b, x1, y1, -2, x2, y2, 2, ou, ov, 0.25, skin.legacy);
    b.pop();
  }

  function drawCape(b, time, frame, frames, tex) {
    const sway = 6 + Math.sin(time * 1.3) * 2.5;
    b.push();
    b.translate(0, 0, 2);
    b.rotate(sway, 1, 0, 0);
    const x1 = -5, x2 = 5, y1 = 0, y2 = 16, z1 = 0, z2 = 1;
    const s = 1 / 64, t = 1 / 32;
    function uv(u, v) {
      // 88 x 68 frame crop of the 4x-scaled 64x32 vanilla cape layout.
      return [u * 64 / 22, (frame + v * 32 / 17) / frames];
    }
    function cq(pts, u0, v0, u1, v1, normal) {
      const uv0 = uv(u0, v0), uv1 = uv(u1, v1);
      const uvs = [uv0, [uv0[0], uv1[1]], uv1, [uv1[0], uv0[1]]];
      b.addQuad(pts, uvs, normal, WHITE, TEX_CAPE, false, false);
    }
    cq([[x2, y1, z2], [x2, y2, z2], [x1, y2, z2], [x1, y1, z2]], 1 * s, 1 * t, 11 * s, 17 * t, [0, 0, 1]);
    cq([[x1, y1, z1], [x1, y2, z1], [x2, y2, z1], [x2, y1, z1]], 12 * s, 1 * t, 22 * s, 17 * t, [0, 0, -1]);
    cq([[x1, y1, z2], [x1, y1, z1], [x2, y1, z1], [x2, y1, z2]], 1 * s, 0, 11 * s, 1 * t, [0, -1, 0]);
    cq([[x1, y2, z1], [x1, y2, z2], [x2, y2, z2], [x2, y2, z1]], 11 * s, 0, 21 * s, 1 * t, [0, 1, 0]);
    cq([[x1, y1, z2], [x1, y2, z2], [x1, y2, z1], [x1, y1, z1]], 0, 1 * t, 1 * s, 17 * t, [-1, 0, 0]);
    cq([[x2, y1, z1], [x2, y2, z1], [x2, y2, z2], [x2, y1, z2]], 11 * s, 1 * t, 12 * s, 17 * t, [1, 0, 0]);
    b.pop();
  }

  function meshFrame(mesh, time) {
    if (!mesh.animated || mesh.frameCount <= 1) return mesh.frames[0];
    const tick = Math.floor(time * mesh.fps);
    let index;
    if (mesh.loopMode === 1) {
      const period = (mesh.frameCount - 1) * 2;
      const phase = ((tick % period) + period) % period;
      index = phase < mesh.frameCount ? phase : period - phase;
    } else {
      index = ((tick % mesh.frameCount) + mesh.frameCount) % mesh.frameCount;
    }
    return mesh.frames[index] || mesh.frames[0];
  }

  function drawMesh(b, mesh, time) {
    const frame = meshFrame(mesh, time);
    for (const q of frame.quads) {
      const pts = new Array(4);
      const colors = new Array(4);
      for (let i = 0; i < 4; i++) {
        const v = q.vertices[i];
        pts[i] = [v.x, v.y, v.z];
        colors[i] = v.argb;
      }
      const uvs = [[0, 0], [0, 0], [0, 0], [0, 0]];
      b.addQuad(pts, uvs, [q.normal.x, q.normal.y, q.normal.z], colors, TEX_WHITE, q.emissive, false);
    }
  }

  // ------------------------------------------------------------------ renderer

  function create(canvas, options) {
    const opts = options || {};
    const gl = canvas.getContext('webgl', {
      alpha: true,
      antialias: true,
      premultipliedAlpha: false,
      preserveDrawingBuffer: Boolean(opts.preserveDrawingBuffer),
    }) || canvas.getContext('experimental-webgl', { alpha: true, antialias: true });
    if (!gl || !CF) return null;

    const vs = compile(gl, gl.VERTEX_SHADER, VERT);
    const fs = compile(gl, gl.FRAGMENT_SHADER, FRAG);
    if (!vs || !fs) return null;
    const program = gl.createProgram();
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
    gl.useProgram(program);

    const buffer = gl.createBuffer();
    const aPos = gl.getAttribLocation(program, 'aPos');
    const aColor = gl.getAttribLocation(program, 'aColor');
    const aUV = gl.getAttribLocation(program, 'aUV');
    const aTex = gl.getAttribLocation(program, 'aTex');
    const uProj = gl.getUniformLocation(program, 'uProj');
    const uView = gl.getUniformLocation(program, 'uView');
    gl.uniform1i(gl.getUniformLocation(program, 'uWhite'), 0);
    gl.uniform1i(gl.getUniformLocation(program, 'uSkin'), 1);
    gl.uniform1i(gl.getUniformLocation(program, 'uCape'), 2);

    function makeTexture(source, width, height) {
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      return tex;
    }

    const whiteTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, whiteTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([255, 255, 255, 255]));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);

    const skinTex = gl.createTexture();
    let skin = { slim: false, legacy: false };
    function useNeutralSkin(notify) {
      const neutral = neutralSkinCanvas();
      gl.bindTexture(gl.TEXTURE_2D, skinTex);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, neutral);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      skin = { slim: false, legacy: false };
      if (notify !== false) requestDraw();
    }
    useNeutralSkin(false);

    const capeTextures = new Map();
    function capeTexture(item) {
      if (!item || !item.cape) return null;
      const cached = capeCache.get(item.id);
      if (!cached || !cached.bitmap) return null;
      let tex = capeTextures.get(item.id);
      if (!tex) {
        tex = makeTexture(cached.bitmap);
        capeTextures.set(item.id, tex);
      }
      return { tex, frames: cached.frames, fps: cached.fps };
    }

    // ----- state
    let wornByType = new Map();
    let showBody = true;
    let idle = true;
    let fixedView = null;
    let angle = 0.35;
    let elbow = 0;
    let dragging = false;
    let lastX = 0;
    let active = false;
    let still = false;
    let elapsed = 0;
    let lastTime = 0;
    let frame = 0;
    let disposed = false;
    let showMySkin = true;
    let skinToken = 0;
    let loadSerial = 0;
    let pendingLoad = Promise.resolve();
    const reducePref = typeof window !== 'undefined' && window.matchMedia
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const proj = new Float32Array(16);
    const view = new Float32Array(16);

    function resize() {
      const dpr = Math.min((typeof window !== 'undefined' && window.devicePixelRatio) || 1, 2);
      const cssW = canvas.clientWidth || canvas.width || 220;
      const cssH = canvas.clientHeight || canvas.height || 280;
      const width = Math.max(1, Math.round(cssW * dpr));
      const height = Math.max(1, Math.round(cssH * dpr));
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }
      gl.viewport(0, 0, width, height);
      return width / height;
    }

    function resolveWorn() {
      const items = [];
      for (const item of wornByType.values()) items.push(item);
      return items;
    }

    function loadWornAssets() {
      const serial = ++loadSerial;
      pendingLoad = ensureCatalog().then((catalogMap) => {
        if (serial !== loadSerial) return null;
        for (const [type, item] of wornByType) {
          const meta = catalogMap.get(item.id) || item;
          if (meta !== item) wornByType.set(type, Object.assign({}, item, meta));
        }
        return Promise.all(resolveWorn().map((item) => {
          let p = Promise.resolve();
          if (item.mesh && item.mesh.path) p = ensureMesh(item);
          else if (item.cape && item.cape.strip) p = ensureCape(item);
          return p;
        }));
      }).then(() => {
        if (serial === loadSerial) requestDraw();
      }).catch(() => {});
      return pendingLoad;
    }

    function refreshSkin() {
      const token = ++skinToken;
      if (!showMySkin) {
        useNeutralSkin();
        return Promise.resolve();
      }
      if (!(typeof window !== 'undefined' && window.drag && window.drag.cosmetics && window.drag.cosmetics.skin)) {
        useNeutralSkin();
        return Promise.resolve();
      }
      return Promise.resolve(window.drag.cosmetics.skin()).then((payload) => {
        if (token !== skinToken || !showMySkin) return null;
        if (!payload || !payload.dataUrl) {
          useNeutralSkin();
          return null;
        }
        return loadImage(payload.dataUrl).then((img) => {
          if (token !== skinToken || !showMySkin || disposed) return null;
          gl.bindTexture(gl.TEXTURE_2D, skinTex);
          gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
          const width = Number(payload.width) || img.naturalWidth || 64;
          const height = Number(payload.height) || img.naturalHeight || 64;
          skin = {
            slim: String(payload.variant || '').toLowerCase() === 'slim',
            legacy: height === 32 || height * 2 === width,
          };
          requestDraw();
          return payload;
        });
      }).catch(() => {
        if (token === skinToken && showMySkin) useNeutralSkin();
      });
    }

    function requestDraw() {
      if (disposed) return;
      if (!active) draw(elapsed);
    }

    function viewForFrame() {
      const items = resolveWorn();
      const headroom = items.reduce((m, item) => {
        const type = String(item.type || '').toUpperCase();
        if (type !== 'HAT' && type !== 'HALO') return m;
        const cached = item.mesh ? meshCache.get(item.id) : null;
        const hr = cached && cached.data ? cached.data.headroom : entityHeadroom(item);
        return Math.max(m, hr || 0);
      }, 0);
      const types = new Set(items.map((item) => String(item.type || '').toUpperCase()));
      let top, bottom, span, elev, yawDeg, center;
      if (fixedView) {
        top = fixedView.top;
        bottom = fixedView.bottom;
        span = fixedView.span;
        elev = fixedView.elev;
        yawDeg = fixedView.yaw;
        center = fixedView.center;
      } else {
        top = -9 - headroom;
        bottom = 25;
        span = types.has('WINGS') ? 54 : types.has('AURA') ? 26 : 30;
        elev = 8;
        yawDeg = angle / DEG;
        center = (top + bottom) / 2;
      }
      return { top, bottom, span, elev, yawDeg, center };
    }

    function entityHeadroom(item) {
      const cached = meshCache.get(item.id);
      if (cached && cached.data) return cached.data.headroom || 0;
      return 0;
    }

    function draw(time) {
      if (disposed) return;
      const aspect = resize();
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.enable(gl.DEPTH_TEST);
      gl.depthFunc(gl.LEQUAL);
      gl.disable(gl.CULL_FACE);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.useProgram(program);

      const vw = viewForFrame();
      const centerY = vw.center;
      const mirror = [1, 0, 0, 0, 0, -1, 0, 0, 0, 0, -1, 0, 0, 0, 0, 1];
      const root = mul(rotation(0, 1, 0, vw.yawDeg), mul(mirror, translation(0, -centerY, 0)));

      const builder = makeBuilder();
      builder.setMatrix(root);
      const age = idle ? time * 20 : 0;
      const arm = idle ? Math.cos(age * 0.09) * 0.05 + 0.05 : 0;
      const swing = idle ? Math.sin(age * 0.067) * 0.05 : 0;
      const armDeg = arm / DEG;
      const swingDeg = swing / DEG;

      let activeCapeAsset = null;
      if (showBody) {
        drawBody(builder, skin);
        drawLimb(builder, skin, -5, 2, armDeg, swingDeg, true, false);
        drawLimb(builder, skin, 5, 2, -armDeg, -swingDeg, false, false);
        drawLimb(builder, skin, -1.9, 12, 0, 0, true, true);
        drawLimb(builder, skin, 1.9, 12, 0, 0, false, true);
        const capeItem = wornByType.get('CAPE');
        const capeAsset = capeItem ? capeTexture(capeItem) : null;
        if (capeAsset) {
          activeCapeAsset = capeAsset;
          const tick = Math.max(0, Math.floor(time * capeAsset.fps));
          const frameIndex = tick % capeAsset.frames;
          drawCape(builder, time, frameIndex, capeAsset.frames, capeAsset.tex);
        }
      }

      function renderCosmetic(type) {
        const item = wornByType.get(String(type).toUpperCase());
        if (!item || !item.mesh) return;
        const cached = meshCache.get(item.id);
        if (!cached || !cached.data) return;
        drawMesh(builder, cached.data, time);
      }

      builder.push();
      drawHead(builder, skin);
      renderCosmetic('HAT');
      renderCosmetic('HALO');
      renderCosmetic('BANDANA');
      builder.pop();
      if (showBody) renderCosmetic('WINGS');
      renderCosmetic('AURA');

      // Camera fit.
      const halfH = (vw.bottom - vw.top) / 2 + 1.2;
      const halfW = vw.span / 2 + 1.5;
      const fov = 30 * DEG;
      const tanHalf = Math.tan(fov / 2);
      const dist = Math.max(halfH / tanHalf, halfW / (tanHalf * aspect)) * 1.06 + 8;
      const elevRad = vw.elev * DEG;
      const eye = [0, Math.sin(elevRad) * dist, Math.cos(elevRad) * dist];
      lookAt(view, eye, [0, 0, 0], [0, 1, 0]);
      perspective(proj, fov, aspect, 1, Math.max(500, dist * 4));

      // D5: transparent after opaque, sorted back-to-front.
      const transparent = builder.transparent.slice();
      transparent.sort((a, b) => {
        const da = (a.center[0] - eye[0]) ** 2 + (a.center[1] - eye[1]) ** 2 + (a.center[2] - eye[2]) ** 2;
        const db = (b.center[0] - eye[0]) ** 2 + (b.center[1] - eye[1]) ** 2 + (b.center[2] - eye[2]) ** 2;
        return db - da;
      });
      const all = builder.opaque.concat(transparent);
      const data = new Float32Array(all.length * 6 * STRIDE);
      let o = 0;
      function putVertex(v, tex) {
        data[o++] = v[0]; data[o++] = v[1]; data[o++] = v[2];
        data[o++] = v[5]; data[o++] = v[6]; data[o++] = v[7]; data[o++] = v[8];
        data[o++] = v[3]; data[o++] = v[4];
        data[o++] = tex;
      }
      for (const q of all) {
        const v = q.verts;
        putVertex(v[0], q.tex); putVertex(v[1], q.tex); putVertex(v[2], q.tex);
        putVertex(v[0], q.tex); putVertex(v[2], q.tex); putVertex(v[3], q.tex);
      }

      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
      const stride = STRIDE * 4;
      gl.enableVertexAttribArray(aPos);
      gl.vertexAttribPointer(aPos, 3, gl.FLOAT, false, stride, 0);
      gl.enableVertexAttribArray(aColor);
      gl.vertexAttribPointer(aColor, 4, gl.FLOAT, false, stride, 12);
      gl.enableVertexAttribArray(aUV);
      gl.vertexAttribPointer(aUV, 2, gl.FLOAT, false, stride, 28);
      gl.enableVertexAttribArray(aTex);
      gl.vertexAttribPointer(aTex, 1, gl.FLOAT, false, stride, 36);

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, whiteTex);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, skinTex);
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, activeCapeAsset ? activeCapeAsset.tex : whiteTex);

      gl.uniformMatrix4fv(uProj, false, proj);
      gl.uniformMatrix4fv(uView, false, view);

      const opaqueVerts = builder.opaque.length * 6;
      const totalVerts = all.length * 6;
      gl.depthMask(true);
      if (opaqueVerts > 0) gl.drawArrays(gl.TRIANGLES, 0, opaqueVerts);
      if (totalVerts > opaqueVerts) {
        gl.depthMask(false);
        gl.drawArrays(gl.TRIANGLES, opaqueVerts, totalVerts - opaqueVerts);
        gl.depthMask(true);
      }
    }

    function setActive(on) {
      if (active === Boolean(on)) return;
      active = Boolean(on);
      if (active) {
        lastTime = 0;
        frame = requestAnimationFrame(tick);
      } else {
        cancelAnimationFrame(frame);
        frame = 0;
      }
    }

    function tick(now) {
      if (!active || disposed) return;
      const dt = lastTime ? Math.min((now - lastTime) / 1000, 0.1) : 0;
      lastTime = now;
      if (!still) {
        elapsed += dt;
        if (!dragging) angle += dt * 0.35;
      }
      draw(elapsed);
      frame = requestAnimationFrame(tick);
    }

    canvas.addEventListener('pointerdown', (event) => {
      dragging = true;
      lastX = event.clientX;
      canvas.setPointerCapture?.(event.pointerId);
      canvas.classList.add('grabbing');
      if (still) requestDraw();
    });
    canvas.addEventListener('pointermove', (event) => {
      if (!dragging) return;
      angle += (event.clientX - lastX) * 0.012;
      lastX = event.clientX;
      draw(elapsed);
    });
    const stop = (event) => {
      if (!dragging) return;
      dragging = false;
      canvas.releasePointerCapture?.(event.pointerId);
      canvas.classList.remove('grabbing');
    };
    canvas.addEventListener('pointerup', stop);
    canvas.addEventListener('pointercancel', stop);

    if (reducePref) still = true;
    if (!opts.neutralOnly) refreshSkin();

    const api = {
      setWorn(items) {
        wornByType = new Map();
        for (const item of (Array.isArray(items) ? items : [])) {
          if (!item) continue;
          const type = String(item.type || '').toUpperCase();
          if (type) wornByType.set(type, item);
        }
        loadWornAssets();
        requestDraw();
      },
      // Kept for API compatibility; D3 never recolours cosmetics.
      setAccent() {},
      setReduceMotion(on) {
        still = Boolean(on);
        if (still && active) draw(elapsed);
      },
      setShowMySkin(on) {
        const next = Boolean(on);
        if (next === showMySkin && skinToken > 0) return;
        showMySkin = next;
        refreshSkin();
      },
      refreshSkin() {
        return refreshSkin();
      },
      setActive,
      whenReady() {
        return Promise.all([pendingLoad, ensureCatalog()]).then(() => null);
      },
      drawAt(time) {
        draw(Number(time) || 0);
      },
      _setFixedView(view) {
        fixedView = view ? Object.assign({}, view) : null;
      },
      _setPresentation(pres) {
        if (pres.showBody !== undefined) showBody = Boolean(pres.showBody);
        if (pres.idle !== undefined) idle = Boolean(pres.idle);
      },
      _setWornNow(items) {
        wornByType = new Map();
        for (const item of (Array.isArray(items) ? items : [])) {
          if (!item) continue;
          const type = String(item.type || '').toUpperCase();
          if (type) wornByType.set(type, item);
        }
      },
      dispose() {
        disposed = true;
        active = false;
        cancelAnimationFrame(frame);
        for (const tex of capeTextures.values()) gl.deleteTexture(tex);
        capeTextures.clear();
        gl.deleteTexture(whiteTex);
        gl.deleteTexture(skinTex);
        gl.deleteBuffer(buffer);
        gl.deleteProgram(program);
        try {
          const lose = gl.getExtension('WEBGL_lose_context');
          if (lose) lose.loseContext();
        } catch (_) {
          // ignore
        }
      },
    };
    return api;
  }

  // ------------------------------------------------------------------ thumbnails

  function hashId(id) {
    let h = 0;
    for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) | 0;
    return h;
  }

  /** Renders one cosmetic on a mannequin head / body into a 2D canvas. */
  async function renderThumbnail(canvas, item, options) {
    if (!canvas || !item) return false;
    const opts = options || {};
    const width = Math.max(1, Math.round(opts.width || canvas.width || 160));
    const height = Math.max(1, Math.round(opts.height || canvas.height || 160));
    const off = document.createElement('canvas');
    off.width = width;
    off.height = height;
    off.style.width = width + 'px';
    off.style.height = height + 'px';
    const fig = create(off, { preserveDrawingBuffer: true, neutralOnly: true });
    if (!fig) return false;
    const type = String(item.type || '').toUpperCase();
    const head = type === 'HAT' || type === 'HALO' || type === 'BANDANA';
    const wings = type === 'WINGS';
    fig.setWorn([item]);
    await fig.whenReady();
    let headroom = 0;
    const cached = meshCache.get(item.id);
    if (cached && cached.data) headroom = cached.data.headroom || 0;
    const top = head ? -8 - Math.max(2.5, headroom) : wings ? -17 : -9;
    const bottom = head ? 1 : wings ? 21 : 25;
    const span = head ? 15 : wings ? 50 : 30;
    const base = wings ? 155 : type === 'BANDANA' ? -40 : -28;
    const t = typeof opts.time === 'number' ? opts.time : 0.65;
    const yaw = base + Math.sin(t * 0.7 + (hashId(String(item.id)) & 63)) * 18;
    fig._setPresentation({ showBody: !head, idle: false });
    fig._setFixedView({
      top, bottom, span,
      elev: head ? 14 : 6,
      yaw,
      center: (top + bottom) / 2,
    });
    fig.drawAt(t);
    const targetW = canvas.width || width;
    const targetH = canvas.height || height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      fig.dispose();
      return false;
    }
    ctx.clearRect(0, 0, targetW, targetH);
    ctx.drawImage(off, 0, 0, targetW, targetH);
    fig.dispose();
    return true;
  }

  if (typeof window !== 'undefined') {
    window.CosmeticFigure = { create, renderThumbnail };
  }
  if (typeof module === 'object' && module && module.exports) {
    module.exports = { create, renderThumbnail, lightingFactor, meshFrame };
  }
})();

