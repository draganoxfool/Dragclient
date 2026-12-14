'use strict';

/**
 * Builds launcher-app/core/data/modules.json from the Java module sources.
 *
 * Minecraft 1.8.9 supports only a subset of the dragclient Feature enum. Modules that need a
 * newer feature are never registered in game, so they are left out of the launcher catalogue.
 *
 * Usage:
 *   node launcher-app/core/tools/generate-modules.js           write the file
 *   node launcher-app/core/tools/generate-modules.js --check   fail if it is stale
 */

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..', '..');
const JAVA_ROOT = path.join(ROOT, 'core', 'src', 'main', 'java');
const MODULES_PACKAGE = 'dev.dragclient.core.modules';
const OUT_FILE = path.join(__dirname, '..', 'data', 'modules.json');

const SUPPORTED_FEATURES = [
  'OLD_ANIMATIONS',
  'MOUSE_DELAY_FIX',
  'BORDERLESS',
  'TEXTURE_ANIMATIONS',
  'MOTION_BLUR',
];

const CATEGORY_NAMES = {
  HUD: 'hud',
  COMBAT: 'pvp',
  VISUAL: 'visual',
  MECHANIC: 'utility',
  UTILITY: 'utility',
  PERFORMANCE: 'utility',
  SOCIAL: 'social',
  CLIENT: 'client',
};

const CLIENT_CATEGORY = 'client';
const EXPECTED_MODULES = 96;

function fail(message) {
  console.error(`generate-modules: ${message}`);
  process.exit(1);
}

function read(file) {
  return fs.readFileSync(file, 'utf8');
}

/** Index of the closing brace that matches the opening brace at `open`. */
function matchBrace(text, open) {
  let depth = 0;
  for (let i = open; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === '"' || ch === "'") {
      const quote = ch;
      i += 1;
      while (i < text.length && text[i] !== quote) {
        if (text[i] === '\\') i += 1;
        i += 1;
      }
      continue;
    }
    if (ch === '/' && text[i + 1] === '/') {
      const end = text.indexOf('\n', i);
      i = end === -1 ? text.length : end;
      continue;
    }
    if (ch === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2);
      i = end === -1 ? text.length : end + 1;
      continue;
    }
    if (ch === '{') depth += 1;
    else if (ch === '}') {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
}

/** Body (without braces) of the first class declaration named `name`. */
function classBody(text, name) {
  const pattern = new RegExp(`(^|[^\\w.])class\\s+${name}\\b`, 'm');
  const found = pattern.exec(text);
  if (!found) return null;
  const open = text.indexOf('{', found.index);
  if (open === -1) return null;
  const close = matchBrace(text, open);
  if (close === -1) return null;
  return { body: text.slice(open + 1, close), start: open + 1 };
}

/** Superclass simple name from the class declaration line. */
function superClass(text, name) {
  const pattern = new RegExp(`(^|[^\\w.])class\\s+${name}\\b([^{]*?)\\bextends\\s+([\\w.]+)`);
  const found = pattern.exec(text);
  return found ? found[3].split('.').pop() : null;
}

/** Splits an argument list on top-level commas. */
function splitArgs(raw) {
  const args = [];
  let current = '';
  let depth = 0;
  let quote = null;
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i];
    if (quote) {
      current += ch;
      if (ch === '\\') {
        current += raw[i + 1] || '';
        i += 1;
      } else if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      current += ch;
      continue;
    }
    if (ch === '(' || ch === '[' || ch === '{') depth += 1;
    if (ch === ')' || ch === ']' || ch === '}') depth -= 1;
    if (ch === ',' && depth === 0) {
      args.push(current.trim());
      current = '';
      continue;
    }
    current += ch;
  }
  if (current.trim()) args.push(current.trim());
  return args;
}

/** No-argument constructor of `name`; returns its body and argument text of super(...). */
function constructor(text, name) {
  const pattern = new RegExp(`(^|[^\\w.$])${name}\\s*\\(`, 'm');
  const found = pattern.exec(text);
  if (!found) return null;
  const parenOpen = text.indexOf('(', found.index);
  let depth = 0;
  let parenClose = -1;
  for (let i = parenOpen; i < text.length; i += 1) {
    if (text[i] === '(') depth += 1;
    else if (text[i] === ')') {
      depth -= 1;
      if (depth === 0) {
        parenClose = i;
        break;
      }
    }
  }
  if (parenClose === -1) return null;
  const params = text.slice(parenOpen + 1, parenClose).trim();
  if (params) return null;
  const bodyOpen = text.indexOf('{', parenClose);
  if (bodyOpen === -1) return null;
  const bodyClose = matchBrace(text, bodyOpen);
  if (bodyClose === -1) return null;
  const body = text.slice(bodyOpen + 1, bodyClose);
  const superMatch = /\bsuper\s*\(/.exec(body);
  if (!superMatch) return null;
  const superOpen = body.indexOf('(', superMatch.index);
  depth = 0;
  let superClose = -1;
  for (let i = superOpen; i < body.length; i += 1) {
    if (body[i] === '(') depth += 1;
    else if (body[i] === ')') {
      depth -= 1;
      if (depth === 0) {
        superClose = i;
        break;
      }
    }
  }
  if (superClose === -1) return null;
  return {
    args: splitArgs(body.slice(superOpen + 1, superClose)),
    body,
  };
}

function stringArg(arg) {
  const match = /^"((?:[^"\\]|\\.)*)"$/.exec(arg);
  if (!match) return null;
  return JSON.parse(`"${match[1]}"`);
}

function moduleId(name) {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
}

function parseModulesFile() {
  const file = path.join(JAVA_ROOT, ...MODULES_PACKAGE.split('.'), 'Modules.java');
  const text = read(file);

  const imports = new Map();
  for (const match of text.matchAll(/^\s*import\s+(dev\.dragclient\.core\.modules\.[\w.]+);/gm)) {
    const fqn = match[1];
    imports.set(fqn.split('.').pop(), fqn);
  }

  const order = [];
  for (const match of text.matchAll(/m\.register\(new\s+([\w.]+)\s*\(\)\s*\)/g)) {
    order.push(match[1]);
  }
  if (!order.length) fail('no m.register(new X()) calls found in Modules.java');
  return { imports, order };
}

function resolveSource(reference, imports) {
  const parts = reference.split('.');
  const outer = parts[0];
  const fqn = imports.get(outer);
  if (!fqn) return null;
  const file = path.join(JAVA_ROOT, ...fqn.split('.'), '') + '.java';
  if (!fs.existsSync(file)) return null;
  return { file, outer, inner: parts.length > 1 ? parts[1] : null };
}

function readModule(reference, imports) {
  const source = resolveSource(reference, imports);
  if (!source) fail(`cannot find source for ${reference}`);
  const fileText = read(source.file);
  const className = source.inner || source.outer;

  const outerBody = classBody(fileText, source.outer);
  if (!outerBody) fail(`cannot find class ${source.outer} in ${source.file}`);
  const body = source.inner ? classBody(outerBody.body, className) : outerBody;
  if (!body) fail(`cannot find class ${className} in ${source.file}`);

  const base = superClass(fileText, className);
  if (!base) fail(`cannot find superclass of ${className}`);

  const ctor = constructor(body.body, className);
  if (!ctor) fail(`cannot find no-argument constructor of ${className}`);

  const args = ctor.args;
  const name = stringArg(args[0]);
  const description = stringArg(args[1]);
  if (!name || !description) fail(`${className}: name and description must be string literals`);

  let category = null;
  const features = [];
  for (const arg of args.slice(2)) {
    const cat = /^Category\.(\w+)$/.exec(arg);
    if (cat) category = cat[1];
    const feature = /^Feature\.(\w+)$/.exec(arg);
    if (feature) features.push(feature[1]);
  }
  if (!category) {
    if (base === 'TextElement' || base === 'LinesElement' || base === 'HudElement') category = 'HUD';
    else fail(`${className}: no Category in super(...)`);
  }

  const keepId = /keepId\(\s*"([^"]*)"\s*\)/.exec(ctor.body);
  const versionTag = /versionTag\(\s*"([^"]*)"\s*\)/.exec(ctor.body);
  const toggleable = !/boolean\s+toggleable\s*\(\s*\)\s*\{\s*return\s+false\s*;/.test(body.body);

  return {
    className,
    reference,
    id: keepId ? keepId[1] : moduleId(name),
    name,
    description,
    category: CATEGORY_NAMES[category],
    defaultEnabled: /enabledByDefault\(\)/.test(ctor.body),
    toggleable,
    features,
    versionTag: versionTag ? versionTag[1] : null,
  };
}

function build() {
  const { imports, order } = parseModulesFile();
  const all = order.map((reference) => readModule(reference, imports));

  const ids = new Map();
  for (const module of all) {
    if (ids.has(module.id)) fail(`duplicate module id "${module.id}" (${module.className} and ${ids.get(module.id)})`);
    ids.set(module.id, module.className);
  }

  const kept = all.filter((module) =>
    module.category !== CLIENT_CATEGORY
    && module.features.every((feature) => SUPPORTED_FEATURES.includes(feature)));

  const dropped = all.length - kept.length;
  if (kept.length !== EXPECTED_MODULES) {
    const shown = kept.map((module) => module.id).join(', ');
    fail(`expected ${EXPECTED_MODULES} modules for 1.8.9, got ${kept.length} (${dropped} dropped): ${shown}`);
  }

  const client = all.find((module) => module.category === CLIENT_CATEGORY);
  if (!client) fail('ClientSettings (Category.CLIENT) is missing');

  const modules = [
    {
      id: client.id,
      name: client.name,
      description: client.description,
      category: CLIENT_CATEGORY,
      defaultEnabled: true,
      toggleable: false,
      versionTag: client.versionTag,
    },
    ...kept.map((module) => ({
      id: module.id,
      name: module.name,
      description: module.description,
      category: module.category,
      defaultEnabled: module.defaultEnabled,
      toggleable: module.toggleable,
      versionTag: module.versionTag,
    })),
  ];

  return {
    version: 1,
    minecraft: '1.8.9',
    supportedFeatures: SUPPORTED_FEATURES,
    modules,
  };
}

function main() {
  const check = process.argv.includes('--check');
  const data = build();

  if (check) {
    if (!fs.existsSync(OUT_FILE)) fail(`missing ${path.relative(ROOT, OUT_FILE)}; run without --check to write it`);
    const current = read(OUT_FILE);
    const next = `${JSON.stringify(data, null, 2)}\n`;
    if (current !== next) fail(`${path.relative(ROOT, OUT_FILE)} is stale; run without --check to update it`);
    console.log(`modules.json is up to date (${data.modules.length} modules).`);
    return;
  }

  fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });
  fs.writeFileSync(OUT_FILE, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
  const byCategory = {};
  for (const module of data.modules) byCategory[module.category] = (byCategory[module.category] || 0) + 1;
  console.log(`Wrote ${path.relative(ROOT, OUT_FILE)}: ${data.modules.length} modules ` +
    `(${Object.entries(byCategory).map(([key, value]) => `${key} ${value}`).join(', ')}).`);
}

main();
