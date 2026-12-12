'use strict';

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const EOCD = 0x06054b50;
const CENTRAL = 0x02014b50;
const LOCAL = 0x04034b50;

function findEndOfCentralDirectory(buffer) {
  const min = Math.max(0, buffer.length - 66 * 1024);
  for (let i = buffer.length - 22; i >= min; i -= 1) {
    if (buffer.readUInt32LE(i) === EOCD) return i;
  }
  return -1;
}

/**
 * Extracts a ZIP buffer (store or deflate) to `destDir`.
 *
 * Only what Minecraft needs: natives jars are small, so reading the archive
 * into memory keeps this dependency-free. `exclude` entries are path prefixes
 * from version JSON's `extract.exclude` (usually "META-INF/").
 */
function extractZipBuffer(buffer, destDir, options) {
  const exclude = (options && options.exclude) || [];
  const eocd = findEndOfCentralDirectory(buffer);
  if (eocd < 0) throw new Error('Not a ZIP archive (no end-of-central-directory record)');

  const count = buffer.readUInt16LE(eocd + 10);
  let offset = buffer.readUInt32LE(eocd + 16);
  const root = path.resolve(destDir);
  fs.mkdirSync(root, { recursive: true });

  for (let index = 0; index < count; index += 1) {
    if (buffer.readUInt32LE(offset) !== CENTRAL) throw new Error('Damaged ZIP central directory');

    const method = buffer.readUInt16LE(offset + 10);
    const compressedSize = buffer.readUInt32LE(offset + 20);
    const uncompressedSize = buffer.readUInt32LE(offset + 24);
    const nameLength = buffer.readUInt16LE(offset + 28);
    const extraLength = buffer.readUInt16LE(offset + 30);
    const commentLength = buffer.readUInt16LE(offset + 32);
    const localOffset = buffer.readUInt32LE(offset + 42);
    const name = buffer.toString('utf8', offset + 46, offset + 46 + nameLength).replace(/\\/g, '/');

    offset += 46 + nameLength + extraLength + commentLength;

    if (!name || name.endsWith('/')) continue;
    if (exclude.some((prefix) => name === prefix || name.startsWith(prefix))) continue;

    const target = path.resolve(root, name);
    if (target !== root && !target.startsWith(root + path.sep)) {
      // Zip-slip guard.
      continue;
    }

    if (buffer.readUInt32LE(localOffset) !== LOCAL) throw new Error(`Damaged ZIP entry: ${name}`);
    const localNameLength = buffer.readUInt16LE(localOffset + 26);
    const localExtraLength = buffer.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + localNameLength + localExtraLength;
    const compressed = buffer.subarray(dataStart, dataStart + compressedSize);

    let data;
    if (method === 0) {
      data = compressed;
    } else if (method === 8) {
      data = zlib.inflateRawSync(compressed);
    } else {
      // Unsupported method (bzip2/lzma); skip instead of failing the whole install.
      continue;
    }
    if (uncompressedSize >= 0 && data.length !== uncompressedSize) {
      throw new Error(`Corrupt ZIP entry: ${name}`);
    }

    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, data);
  }
}

function extractZipFile(file, destDir, options) {
  return extractZipBuffer(fs.readFileSync(file), destDir, options);
}

module.exports = { extractZipBuffer, extractZipFile };
