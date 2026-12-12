'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const { CoreError } = require('./errors');
const util = require('./util');

const USER_AGENT = 'DragClientLauncher/0.2.0';
const DEFAULT_TIMEOUT = 5 * 60 * 1000;

function hostOf(url) {
  try {
    return new URL(url).host;
  } catch (_) {
    return url;
  }
}

function timeoutSignal(ms) {
  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
    return AbortSignal.timeout(ms);
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  if (timer.unref) timer.unref();
  return controller.signal;
}

function networkError(url, detail, cause) {
  const suffix = detail ? `: ${detail}` : '';
  return new CoreError('NETWORK', `Could not reach ${hostOf(url)}${suffix}. Check your internet connection and try again.`, cause);
}

async function fetchWithTimeout(url, options, timeoutMs, fetchImpl) {
  const fetch = fetchImpl || globalThis.fetch;
  if (typeof fetch !== 'function') {
    throw new CoreError('NETWORK', 'This Node.js version has no fetch(); Node 18 or newer is required.');
  }
  const init = Object.assign({}, options);
  init.headers = Object.assign({ 'User-Agent': USER_AGENT }, options && options.headers);
  init.signal = timeoutSignal(timeoutMs || DEFAULT_TIMEOUT);
  return fetch(url, init);
}

/** GETs a URL and returns the raw Response, retrying transient failures. */
async function request(url, options) {
  const opts = options || {};
  const retries = opts.retries == null ? 3 : opts.retries;
  const fetchImpl = opts.fetch || globalThis.fetch;
  let last;
  for (let attempt = 0; attempt < retries; attempt += 1) {
    try {
      const response = await fetchWithTimeout(url, opts, opts.timeoutMs, fetchImpl);
      if (response.status >= 500 && attempt + 1 < retries) {
        last = new Error(`HTTP ${response.status}`);
        await util.sleep(400 * (attempt + 1));
        continue;
      }
      return response;
    } catch (error) {
      last = error;
      if (attempt + 1 < retries) await util.sleep(400 * (attempt + 1));
    }
  }
  throw networkError(url, last && last.message, last);
}

async function getJson(url, options) {
  const response = await request(url, Object.assign({ method: 'GET' }, options));
  if (response.status !== 200) throw networkError(url, `HTTP ${response.status}`);
  try {
    return await response.json();
  } catch (error) {
    throw networkError(url, 'the server returned invalid JSON', error);
  }
}

async function postForm(url, form, options) {
  const body = new URLSearchParams(form).toString();
  return request(url, Object.assign({
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body,
  }, options));
}

async function postJson(url, value, options) {
  return request(url, Object.assign({
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(value),
  }, options));
}

async function responseJson(response) {
  const text = await response.text();
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch (_) {
    return {};
  }
}

async function isValid(file, sha1, size) {
  if (!util.exists(file)) return false;
  if (size > 0 && util.sizeOf(file) !== size) return false;
  if (!sha1) return util.sizeOf(file) > 0;
  try {
    return (await util.sha1File(file)).toLowerCase() === String(sha1).toLowerCase();
  } catch (_) {
    return false;
  }
}

function backoff(attempt) {
  return Math.min(4000, 400 * 2 ** attempt) + Math.floor(Math.random() * 200);
}

/**
 * Downloads `url` to `dest`, verifying SHA-1 when supplied.
 *
 * - Valid files are skipped (safe to call on every launch).
 * - An interrupted `.part` is resumed with a Range request when possible.
 * - Retries network failures with backoff; a bad hash is HASH_MISMATCH.
 */
async function download(url, dest, options) {
  const opts = options || {};
  const sha1 = opts.sha1 ? String(opts.sha1).toLowerCase() : null;
  const size = Number(opts.size) || 0;
  const retries = opts.retries == null ? 3 : opts.retries;
  const fetchImpl = opts.fetch || globalThis.fetch;

  if (await isValid(dest, sha1, size)) return { path: dest, skipped: true, size: util.sizeOf(dest) };

  util.mkdirp(path.dirname(dest));
  const part = `${dest}.part`;
  let lastError = null;

  for (let attempt = 0; attempt < retries; attempt += 1) {
    let start = 0;
    if (size > 0 && util.exists(part)) {
      const current = util.sizeOf(part);
      if (current > 0 && current < size) start = current;
      else if (current >= size) {
        try { fs.unlinkSync(part); } catch (_) { /* ignore */ }
      }
    }

    let response;
    try {
      const headers = {};
      if (start > 0) headers.Range = `bytes=${start}-`;
      response = await fetchWithTimeout(url, { method: 'GET', headers }, opts.timeoutMs, fetchImpl);
    } catch (error) {
      lastError = error;
      if (attempt + 1 < retries) await util.sleep(backoff(attempt));
      continue;
    }

    if (response.status === 416) {
      try { fs.unlinkSync(part); } catch (_) { /* ignore */ }
      lastError = new Error('HTTP 416 (range not satisfiable)');
      continue;
    }
    if (response.status !== 200 && response.status !== 206) {
      lastError = new Error(`HTTP ${response.status}`);
      if (response.status >= 400 && response.status < 500) break;
      if (attempt + 1 < retries) await util.sleep(backoff(attempt));
      continue;
    }
    if (start > 0 && response.status !== 206) {
      // Server ignored Range: restart from zero.
      start = 0;
    }

    const hash = crypto.createHash('sha1');
    const out = fs.createWriteStream(part, { flags: start > 0 ? 'a' : 'w' });
    let streamError = null;
    out.on('error', (error) => { streamError = error; });
    let written = start;
    try {
      if (start > 0) {
        await new Promise((resolve, reject) => {
          const input = fs.createReadStream(part);
          input.on('error', reject);
          input.on('data', (chunk) => hash.update(chunk));
          input.on('end', resolve);
        });
      }
      const body = response.body;
      if (!body) throw new Error('Empty response body');
      for await (const chunk of body) {
        if (!out.write(chunk)) {
          await new Promise((resolve, reject) => {
            const onDrain = () => {
              out.removeListener('error', onError);
              resolve();
            };
            const onError = (error) => {
              out.removeListener('drain', onDrain);
              reject(error);
            };
            out.once('drain', onDrain);
            out.once('error', onError);
          });
        }
        hash.update(chunk);
        written += chunk.length;
      }
      await new Promise((resolve, reject) => out.end(() => (
        streamError ? reject(streamError) : resolve()
      )));
    } catch (error) {
      out.destroy();
      lastError = error;
      if (attempt + 1 < retries) await util.sleep(backoff(attempt));
      continue;
    }

    if (size > 0 && written !== size) {
      lastError = new Error(`expected ${size} bytes, got ${written}`);
      try { fs.unlinkSync(part); } catch (_) { /* ignore */ }
      if (attempt + 1 < retries) await util.sleep(backoff(attempt));
      continue;
    }

    const actual = hash.digest('hex');
    if (sha1 && actual !== sha1) {
      try { fs.unlinkSync(part); } catch (_) { /* ignore */ }
      throw new CoreError('HASH_MISMATCH', `A downloaded file from ${hostOf(url)} was corrupt (checksum mismatch). Delete it and try again.`);
    }

    try {
      fs.renameSync(part, dest);
    } catch (error) {
      // Windows occasionally refuses replacing an existing file opened by another process.
      if (util.exists(dest)) {
        try { fs.unlinkSync(dest); } catch (_) { /* ignore */ }
        fs.renameSync(part, dest);
      } else {
        throw error;
      }
    }
    return { path: dest, skipped: false, size: written };
  }

  throw networkError(url, lastError && lastError.message, lastError);
}

/**
 * Runs `worker(item)` over `items` with a fixed concurrency limit. The first
 * error aborts scheduling and rejects. `onProgress(done, total)` is called
 * after every successful item.
 */
async function runPool(items, limit, worker, onProgress) {
  const total = items.length;
  if (!total) return [];
  const results = new Array(total);
  let next = 0;
  let done = 0;
  let failed = null;

  async function runner() {
    while (!failed) {
      const index = next;
      next += 1;
      if (index >= total) return;
      try {
        results[index] = await worker(items[index], index);
      } catch (error) {
        failed = error;
        return;
      }
      done += 1;
      if (onProgress) {
        try { onProgress(done, total); } catch (_) { /* ignore */ }
      }
    }
  }

  const workers = Math.max(1, Math.min(limit || 8, total));
  await Promise.all(Array.from({ length: workers }, () => runner()));
  if (failed) throw failed;
  return results;
}

module.exports = {
  USER_AGENT,
  hostOf,
  request,
  getJson,
  postForm,
  postJson,
  responseJson,
  isValid,
  download,
  runPool,
  networkError,
};
