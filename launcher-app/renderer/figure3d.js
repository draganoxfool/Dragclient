'use strict';

/**
 * A small WebGL preview of the player figure with the worn cosmetics.
 *
 * Model space: one unit is one skin pixel, the feet sit at y = 0 and the head
 * ends at y = 32. The figure turns around its middle. No textures are needed:
 * the body is a plain mannequin and the cosmetics use the accent colour.
 */
(function () {
  const MANNEQUIN = [0.44, 0.48, 0.57];
  const MANNEQUIN_DARK = [0.29, 0.33, 0.41];
  const MANNEQUIN_LIGHT = [0.6, 0.64, 0.73];

  function mat4() {
    return new Float32Array(16);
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
    let zx = eye[0] - center[0];
    let zy = eye[1] - center[1];
    let zz = eye[2] - center[2];
    let len = Math.hypot(zx, zy, zz) || 1;
    zx /= len;
    zy /= len;
    zz /= len;
    let xx = up[1] * zz - up[2] * zy;
    let xy = up[2] * zx - up[0] * zz;
    let xz = up[0] * zy - up[1] * zx;
    len = Math.hypot(xx, xy, xz) || 1;
    xx /= len;
    xy /= len;
    xz /= len;
    const yx = zy * xz - zz * xy;
    const yy = zz * xx - zx * xz;
    const yz = zx * xy - zy * xx;
    out[0] = xx;
    out[1] = yx;
    out[2] = zx;
    out[3] = 0;
    out[4] = xy;
    out[5] = yy;
    out[6] = zy;
    out[7] = 0;
    out[8] = xz;
    out[9] = yz;
    out[10] = zz;
    out[11] = 0;
    out[12] = -(xx * eye[0] + xy * eye[1] + xz * eye[2]);
    out[13] = -(yx * eye[0] + yy * eye[1] + yz * eye[2]);
    out[14] = -(zx * eye[0] + zy * eye[1] + zz * eye[2]);
    out[15] = 1;
    return out;
  }

  function parseColor(value, fallback) {
    const text = String(value || '').trim();
    let m = /^#([0-9a-f]{6})$/i.exec(text);
    if (m) {
      const n = parseInt(m[1], 16);
      return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255];
    }
    m = /^#([0-9a-f]{3})$/i.exec(text);
    if (m) {
      return m[1].split('').map((c) => parseInt(c + c, 16) / 255);
    }
    return fallback || [1, 1, 1];
  }

  function shade(color, amount) {
    return [
      Math.min(1, color[0] * amount),
      Math.min(1, color[1] * amount),
      Math.min(1, color[2] * amount),
    ];
  }

  // ------------------------------------------------------------------ geometry

  const faces = [
    { n: [0, 0, -1], v: [[0, 1, 0], [0, 0, 0], [1, 0, 0], [1, 1, 0]], shade: 0.92 },
    { n: [0, 0, 1], v: [[1, 1, 1], [1, 0, 1], [0, 0, 1], [0, 1, 1]], shade: 0.82 },
    { n: [-1, 0, 0], v: [[0, 1, 0], [0, 0, 0], [0, 0, 1], [0, 1, 1]], shade: 0.76 },
    { n: [1, 0, 0], v: [[1, 1, 1], [1, 0, 1], [1, 0, 0], [1, 1, 0]], shade: 0.86 },
    { n: [0, 1, 0], v: [[0, 1, 1], [1, 1, 1], [1, 1, 0], [0, 1, 0]], shade: 1 },
    { n: [0, -1, 0], v: [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]], shade: 0.68 },
  ];

  function box(out, cx, cy, cz, w, h, d, color) {
    const x0 = cx - w / 2;
    const x1 = cx + w / 2;
    const y0 = cy - h / 2;
    const y1 = cy + h / 2;
    const z0 = cz - d / 2;
    const z1 = cz + d / 2;
    for (const face of faces) {
      const c = shade(color, face.shade);
      // two triangles, clockwise when seen from outside
      const quad = face.v.map((v) => [
        v[0] ? x1 : x0,
        v[1] ? y1 : y0,
        v[2] ? z1 : z0,
      ]);
      for (const i of [0, 1, 2, 0, 2, 3]) {
        const p = quad[i];
        out.push(p[0], p[1] - 16, p[2], face.n[0], face.n[1], face.n[2], c[0], c[1], c[2]);
      }
    }
  }

  /** Which preview shape an equipped cosmetic needs. Ids and categories both work. */
  function slotOf(item) {
    const text = (typeof item === 'string' ? item : String(item.id) + ' ' + String(item.category || '')).toLowerCase();
    if (text.indexOf('wing') !== -1) return 'wings';
    if (text.indexOf('cape') !== -1) return 'cape';
    if (text.indexOf('horn') !== -1) return 'horns';
    if (text.indexOf('hood') !== -1) return 'hood';
    if (text.indexOf('hat') !== -1 || text.indexOf('crown') !== -1) return 'crown';
    return null;
  }

  function build(worn, accent, accent2) {
    const v = [];
    box(v, -2, 6, 0, 4, 12, 4, MANNEQUIN_DARK);   // left leg
    box(v, 2, 6, 0, 4, 12, 4, MANNEQUIN_DARK);    // right leg
    box(v, 0, 18, 0, 8, 12, 4, MANNEQUIN);        // body
    box(v, -6, 18, 0, 4, 12, 4, MANNEQUIN);       // left arm
    box(v, 6, 18, 0, 4, 12, 4, MANNEQUIN);        // right arm
    box(v, 0, 28, 0, 8, 8, 8, MANNEQUIN_LIGHT);   // head
    box(v, -1.8, 28.4, -4.05, 1.4, 1.4, 0.3, [0.18, 0.2, 0.26]); // eyes
    box(v, 1.8, 28.4, -4.05, 1.4, 1.4, 0.3, [0.18, 0.2, 0.26]);

    if (worn.has('wings')) {
      box(v, -7.5, 20, 3.2, 7, 12, 0.7, accent2);
      box(v, 7.5, 20, 3.2, 7, 12, 0.7, accent2);
      box(v, -11.5, 25, 3.2, 6, 7, 0.7, accent2);
      box(v, 11.5, 25, 3.2, 6, 7, 0.7, accent2);
      box(v, -9.5, 15, 3.2, 5, 6, 0.7, accent);
      box(v, 9.5, 15, 3.2, 5, 6, 0.7, accent);
    }
    if (worn.has('cape')) {
      box(v, 0, 15.5, 3.2, 8.5, 16, 0.8, accent);
      box(v, 0, 26.5, 2.6, 7.5, 2, 1.2, accent2);   // clasp at the shoulders
    }
    if (worn.has('hood')) {
      box(v, 0, 28.5, 1.2, 9, 9, 8, accent);
      box(v, 0, 32.4, 0, 9, 1.6, 9, accent2);
    }
    if (worn.has('crown')) {
      box(v, 0, 32.6, 0, 9, 1.4, 9, accent);      // rim
      for (const [x, z] of [[-3.5, -3.5], [3.5, -3.5], [-3.5, 3.5], [3.5, 3.5], [0, -3.5], [0, 3.5]]) {
        box(v, x, 34.2, z, 1.6, 2.2, 1.6, accent);
      }
      box(v, 0, 33.6, -4.3, 2, 1.6, 1.4, accent2); // jewel at the front
    }
    if (worn.has('horns')) {
      box(v, -2.6, 33.4, 0, 1.8, 3.6, 1.8, accent);
      box(v, 2.6, 33.4, 0, 1.8, 3.6, 1.8, accent);
      box(v, -3.2, 35.6, 0, 1.2, 1.8, 1.2, accent2);
      box(v, 3.2, 35.6, 0, 1.2, 1.8, 1.2, accent2);
    }
    return new Float32Array(v);
  }

  // ----------------------------------------------------------------- renderer

  const VERT = [
    'attribute vec3 aPos;',
    'attribute vec3 aNormal;',
    'attribute vec3 aColor;',
    'uniform mat4 uProj;',
    'uniform mat4 uView;',
    'uniform float uCos;',
    'uniform float uSin;',
    'uniform float uBob;',
    'varying vec3 vColor;',
    'varying vec3 vNormal;',
    'void main() {',
    '  vec3 p = vec3(aPos.x * uCos + aPos.z * uSin, aPos.y + uBob, -aPos.x * uSin + aPos.z * uCos);',
    '  vec3 n = normalize(vec3(aNormal.x * uCos + aNormal.z * uSin, aNormal.y, -aNormal.x * uSin + aNormal.z * uCos));',
    '  vColor = aColor;',
    '  vNormal = n;',
    '  gl_Position = uProj * uView * vec4(p, 1.0);',
    '}',
  ].join('\n');

  const FRAG = [
    'precision mediump float;',
    'varying vec3 vColor;',
    'varying vec3 vNormal;',
    'void main() {',
    '  vec3 light = normalize(vec3(0.35, 0.8, 0.55));',
    '  float d = max(dot(normalize(vNormal), light), 0.0);',
    '  float rim = pow(1.0 - abs(vNormal.z), 2.0) * 0.08;',
    '  gl_FragColor = vec4(vColor * (0.5 + 0.5 * d) + rim, 1.0);',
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

  function create(canvas) {
    const gl = canvas.getContext('webgl', { alpha: true, antialias: true, premultipliedAlpha: false })
      || canvas.getContext('experimental-webgl', { alpha: true, antialias: true });
    if (!gl) return null;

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
    const aNormal = gl.getAttribLocation(program, 'aNormal');
    const aColor = gl.getAttribLocation(program, 'aColor');
    const uProj = gl.getUniformLocation(program, 'uProj');
    const uView = gl.getUniformLocation(program, 'uView');
    const uCos = gl.getUniformLocation(program, 'uCos');
    const uSin = gl.getUniformLocation(program, 'uSin');
    const uBob = gl.getUniformLocation(program, 'uBob');

    const proj = mat4();
    const view = mat4();
    // The geometry is shifted so the middle of the figure is at y = 0.
    lookAt(view, [0, 3, 78], [0, 0, 0], [0, 1, 0]);
    perspective(proj, (30 * Math.PI) / 180, 1, 1, 500);

    let worn = new Set();
    let accent = [1, 1, 1];
    let accent2 = [0.8, 0.8, 0.8];
    let count = 0;
    let angle = Math.PI - 0.45;
    let bob = 0;
    let dragging = false;
    let lastX = 0;
    let active = false;
    let still = false;
    let frame = 0;
    let lastTime = 0;
    const reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    function upload() {
      const data = build(worn, accent, accent2);
      count = data.length / 9;
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(aPos);
      gl.vertexAttribPointer(aPos, 3, gl.FLOAT, false, 36, 0);
      gl.enableVertexAttribArray(aNormal);
      gl.vertexAttribPointer(aNormal, 3, gl.FLOAT, false, 36, 12);
      gl.enableVertexAttribArray(aColor);
      gl.vertexAttribPointer(aColor, 3, gl.FLOAT, false, 36, 24);
    }

    function resize() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const width = Math.max(1, Math.round(canvas.clientWidth * dpr));
      const height = Math.max(1, Math.round(canvas.clientHeight * dpr));
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }
      gl.viewport(0, 0, width, height);
      perspective(proj, (30 * Math.PI) / 180, width / height, 1, 500);
    }

    function draw() {
      resize();
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.enable(gl.DEPTH_TEST);
      gl.disable(gl.CULL_FACE);
      gl.useProgram(program);
      gl.uniformMatrix4fv(uProj, false, proj);
      gl.uniformMatrix4fv(uView, false, view);
      gl.uniform1f(uCos, Math.cos(angle));
      gl.uniform1f(uSin, Math.sin(angle));
      gl.uniform1f(uBob, bob);
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.drawArrays(gl.TRIANGLES, 0, count);
    }

    function tick(now) {
      if (!active) return;
      const dt = lastTime ? Math.min((now - lastTime) / 1000, 0.1) : 0;
      lastTime = now;
      if (!dragging && !still && !reduceMotion) {
        angle += dt * 0.25;
        bob = Math.sin(now / 900) * 0.12;
      }
      draw();
      frame = requestAnimationFrame(tick);
    }

    canvas.addEventListener('pointerdown', (event) => {
      dragging = true;
      lastX = event.clientX;
      canvas.setPointerCapture?.(event.pointerId);
      canvas.classList.add('grabbing');
    });
    canvas.addEventListener('pointermove', (event) => {
      if (!dragging) return;
      angle += (event.clientX - lastX) * 0.012;
      lastX = event.clientX;
      if (!active) draw();
    });
    const stop = (event) => {
      if (!dragging) return;
      dragging = false;
      canvas.releasePointerCapture?.(event.pointerId);
      canvas.classList.remove('grabbing');
    };
    canvas.addEventListener('pointerup', stop);
    canvas.addEventListener('pointercancel', stop);

    upload();
    draw();

    return {
      setWorn(items) {
        worn = new Set((items || []).map(slotOf).filter(Boolean));
        upload();
        if (!active) draw();
      },
      setAccent(value, second) {
        accent = parseColor(value, [1, 1, 1]);
        accent2 = second ? parseColor(second, accent) : shade(accent, 0.78);
        upload();
        if (!active) draw();
      },
      setReduceMotion(on) {
        still = Boolean(on);
      },
      setActive(on) {
        if (active === Boolean(on)) return;
        active = Boolean(on);
        if (active) {
          lastTime = 0;
          frame = requestAnimationFrame(tick);
        } else {
          cancelAnimationFrame(frame);
          frame = 0;
        }
      },
      dispose() {
        active = false;
        cancelAnimationFrame(frame);
        gl.deleteBuffer(buffer);
        gl.deleteProgram(program);
      },
    };
  }

  window.CosmeticFigure = { create };
})();
