'use strict';

// Node tests for the generated cosmetic preview files (S3/S6).
// Run: node --test launcher-app/tools/cosmetics.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const CF = require('../renderer/cosmetic-format.js');
const Figure = require('../renderer/figure3d.js');

const ROOT = path.join(__dirname, '..', 'renderer', 'cosmetics');
const catalog = JSON.parse(fs.readFileSync(path.join(ROOT, 'catalog.json'), 'utf8'));

function sha256(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

function pngSize(file) {
  const bytes = fs.readFileSync(file);
  assert.equal(bytes.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

function fileRefs(item) {
  const refs = [];
  if (item.mesh) refs.push(item.mesh);
  if (item.anim) refs.push(item.anim);
  if (item.cape) {
    if (item.cape.strip) refs.push(item.cape.strip);
    if (item.cape.face) refs.push(item.cape.face);
  }
  return refs;
}

test('catalog has the full 44-item set with the expected group mapping', () => {
  assert.equal(catalog.version, 1);
  assert.equal(catalog.items.length, 44);
  const groups = new Map();
  for (const item of catalog.items) {
    groups.set(item.group, (groups.get(item.group) || 0) + 1);
    for (const key of ['id', 'name', 'type', 'category', 'group', 'rarity', 'rarityName', 'rarityColor',
      'unlock', 'unlockName', 'unlockColor', 'defaultColor', 'tintable', 'animated']) {
      assert.ok(Object.prototype.hasOwnProperty.call(item, key), `${item.id} missing ${key}`);
    }
    assert.ok(Object.prototype.hasOwnProperty.call(item, 'season'), `${item.id} missing season`);
    if (item.type === 'CAPE') assert.equal(item.group, 'capes');
    if (item.type === 'WINGS') assert.equal(item.group, 'wings');
    if (item.type === 'AURA') assert.equal(item.group, 'auras');
    if (item.type === 'HAT' || item.type === 'HALO' || item.type === 'BANDANA') {
      assert.equal(item.group, 'head');
    }
  }
  assert.equal(groups.get('capes'), 20);
  assert.equal(groups.get('wings') + groups.get('head') + groups.get('auras'), 24);
});

test('every generated file reference matches its sha256 and dimensions', () => {
  let files = 0;
  let bytes = 0;
  for (const item of catalog.items) {
    for (const ref of fileRefs(item)) {
      assert.ok(ref.path && ref.sha256, `${item.id} has an incomplete file ref`);
      const file = path.join(ROOT, ref.path);
      assert.ok(fs.existsSync(file), `${item.id} missing ${ref.path}`);
      assert.equal(sha256(file), ref.sha256, `${item.id} sha mismatch for ${ref.path}`);
      files++;
      bytes += fs.statSync(file).size;
    }
    if (item.cape) {
      const strip = item.cape.strip;
      const face = item.cape.face;
      assert.equal(strip.width, 88);
      assert.equal(strip.height, 68);
      assert.equal(strip.frames, 24);
      assert.equal(strip.fps, 15);
      assert.deepEqual(pngSize(path.join(ROOT, strip.path)), { width: 88, height: 68 * 24 });
      assert.deepEqual(pngSize(path.join(ROOT, face.path)), { width: 80, height: 128 });
      assert.equal(face.width, 80);
      assert.equal(face.height, 128);
    }
  }
  files += 1;
  bytes += fs.statSync(path.join(ROOT, 'catalog.json')).size;
  assert.equal(files, 86);
  assert.ok(bytes <= 6 * 1024 * 1024, `generated files exceed the 6 MB budget: ${bytes}`);
});

test('all mesh and animation files decode and stay inside the DCM1/DCA1 contract', () => {
  let meshes = 0;
  let animated = 0;
  for (const item of catalog.items) {
    if (!item.mesh) continue;
    meshes++;
    const meshGz = fs.readFileSync(path.join(ROOT, item.mesh.path));
    const meshRaw = zlib.gunzipSync(meshGz);
    const animRaw = item.anim ? zlib.gunzipSync(fs.readFileSync(path.join(ROOT, item.anim.path))) : null;
    const mesh = CF.decodeMesh(meshRaw, animRaw);
    assert.equal(mesh.magic, 'DCM1');
    assert.equal(mesh.frameCount, item.animated ? mesh.frameCount : 1);
    if (item.animated) {
      animated++;
      assert.ok(mesh.animated);
      assert.ok(mesh.frameCount >= 2);
      assert.ok(mesh.fps > 0);
      assert.ok(item.anim, `${item.id} is animated but has no anim file`);
    } else {
      assert.equal(mesh.animated, false);
      assert.equal(mesh.frameCount, 1);
      assert.equal(item.anim, undefined);
    }
    assert.equal(mesh.frames.length, mesh.frameCount);
    for (const frame of mesh.frames) {
      assert.ok(frame.quads.length > 0);
      for (const quad of frame.quads) {
        assert.equal(quad.vertices.length, 4);
        for (const v of quad.vertices) {
          assert.ok(Math.abs(v.x) < 500 && Math.abs(v.y) < 500 && Math.abs(v.z) < 500);
          assert.ok(Number.isInteger(v.argb) && v.argb >= 0 && v.argb <= 0xffffffff);
        }
        assert.ok(Math.abs(Math.hypot(quad.normal.x, quad.normal.y, quad.normal.z) - 1) < 1e-6);
      }
    }
    // Header bounds are the bounds across all frames (quantization is 1/64).
    let minX = Infinity, minY = Infinity, minZ = Infinity;
    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    for (const frame of mesh.frames) {
      for (const quad of frame.quads) {
        for (const v of quad.vertices) {
          minX = Math.min(minX, v.x); minY = Math.min(minY, v.y); minZ = Math.min(minZ, v.z);
          maxX = Math.max(maxX, v.x); maxY = Math.max(maxY, v.y); maxZ = Math.max(maxZ, v.z);
        }
      }
    }
    const eps = 0.02;
    assert.ok(Math.abs(minX - mesh.bounds.minX) < eps, `${item.id} minX`);
    assert.ok(Math.abs(minY - mesh.bounds.minY) < eps, `${item.id} minY`);
    assert.ok(Math.abs(minZ - mesh.bounds.minZ) < eps, `${item.id} minZ`);
    assert.ok(Math.abs(maxX - mesh.bounds.maxX) < eps, `${item.id} maxX`);
    assert.ok(Math.abs(maxY - mesh.bounds.maxY) < eps, `${item.id} maxY`);
    assert.ok(Math.abs(maxZ - mesh.bounds.maxZ) < eps, `${item.id} maxZ`);
  }
  assert.equal(meshes, 24);
  assert.ok(animated > 0);
});

test('decoder rejects malformed DCM1/DCA1 input', () => {
  const sample = catalog.items.find((item) => item.mesh);
  const raw = new Uint8Array(zlib.gunzipSync(fs.readFileSync(path.join(ROOT, sample.mesh.path))));

  const badMagic = raw.slice();
  badMagic[0] = 0x58;
  assert.throws(() => CF.parseMesh(badMagic), /magic/);

  assert.throws(() => CF.parseMesh(raw.slice(0, 39)), /too short/);
  assert.throws(() => CF.parseMesh(raw.slice(0, raw.length - 1)), /truncated|unexpected/);

  const badFlags = raw.slice();
  badFlags[4] = 0x80;
  assert.throws(() => CF.parseMesh(badFlags), /unknown flags/);

  const badLoop = raw.slice();
  badLoop[5] = 9;
  assert.throws(() => CF.parseMesh(badLoop), /loop mode/);

  const badCoords = raw.slice();
  // First quad vertex x at offset 40 (header) + 2 (quad count) + 1 (flags) = 43.
  const view = new DataView(badCoords.buffer);
  view.setInt16(43, 32767, true);
  assert.throws(() => CF.parseMesh(badCoords), /out of range/);

  assert.throws(() => CF.parseAnim(new Uint8Array([0, 0, 0, 0]), 2), /truncated|magic/);
  assert.throws(() => CF.decodeMesh(raw, new Uint8Array([0, 0, 0, 0])), /animation|magic|truncated/);
});

test('neutral fallback skin is a generated 64x64 RGBA texture', () => {
  const skin = CF.generateNeutralSkin();
  assert.equal(skin.width, 64);
  assert.equal(skin.height, 64);
  assert.equal(skin.pixels.length, 64 * 64 * 4);
  let opaque = 0;
  for (let i = 3; i < skin.pixels.length; i += 4) if (skin.pixels[i] === 255) opaque++;
  assert.ok(opaque > 500, 'neutral skin should have visible pixels');
  // Outer layer regions stay transparent.
  const cornerAlpha = skin.pixels[(0 * 64 + 60) * 4 + 3];
  assert.equal(cornerAlpha, 0);
});

test('animation frame sampling honours loop and pingpong', () => {
  const loopMesh = { animated: true, frameCount: 4, fps: 10, loopMode: 0, frames: [0, 1, 2, 3] };
  assert.equal(Figure.meshFrame(loopMesh, 0), 0);
  assert.equal(Figure.meshFrame(loopMesh, 0.25), 2);
  assert.equal(Figure.meshFrame(loopMesh, 0.4), 0);
  const pingMesh = { animated: true, frameCount: 4, fps: 10, loopMode: 1, frames: [0, 1, 2, 3] };
  assert.equal(Figure.meshFrame(pingMesh, 0), 0);
  assert.equal(Figure.meshFrame(pingMesh, 0.2), 2);
  assert.equal(Figure.meshFrame(pingMesh, 0.3), 3);
  assert.equal(Figure.meshFrame(pingMesh, 0.4), 2);
  assert.equal(Figure.meshFrame(pingMesh, 0.6), 0);
  const staticMesh = { animated: false, frameCount: 1, fps: 0, loopMode: 0, frames: [7] };
  assert.equal(Figure.meshFrame(staticMesh, 99), 7);
});

test('lighting helper is unlit for emissive quads and two-light shaded otherwise', () => {
  const front = Figure.lightingFactor([0, 0, 1], false);
  const top = Figure.lightingFactor([0, 1, 0], false);
  const back = Figure.lightingFactor([0, 0, -1], false);
  assert.ok(front > 0 && front <= 1);
  assert.ok(top > 0 && top <= 1);
  assert.ok(back > 0 && back <= 1);
  assert.notEqual(front, back);
  assert.equal(Figure.lightingFactor([0, 0, -1], true), 1);
});
