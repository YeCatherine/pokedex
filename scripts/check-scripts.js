#!/usr/bin/env node
/**
 * Verifies that every command the monorepo documents resolves to a real script.
 *
 * Checks:
 *  - root package.json scripts that call `lerna exec --scope <pkg> -- yarn <script>`
 *    or `yarn run <script>` / `yarn workspace <pkg> <script>`;
 *  - every `yarn ...` command listed in fenced code blocks of README.md.
 *
 * Exits 1 and lists the broken references when anything does not resolve.
 */
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const rootPkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

const workspaces = new Map();
for (const dir of fs.readdirSync(path.join(root, 'packages'))) {
  const file = path.join(root, 'packages', dir, 'package.json');
  if (fs.existsSync(file)) {
    const pkg = JSON.parse(fs.readFileSync(file, 'utf8'));
    workspaces.set(pkg.name, pkg.scripts || {});
  }
}

const YARN_BUILTINS = new Set(['install', 'add', 'workspace', 'workspaces', 'why', 'run', 'lerna', 'nx']);
const problems = [];

/** Resolve one shell segment; returns an error string or null. */
function resolveSegment(segment, origin) {
  const words = segment.trim().replace(/^CI=\S+\s+/, '').split(/\s+/);
  if (words[0] === 'lerna' && words[1] === 'exec') {
    const scope = words[words.indexOf('--scope') + 1];
    const dashdash = words.indexOf('--');
    const [runner, script] = words.slice(dashdash + 1);
    if (!workspaces.has(scope)) return `${origin}: unknown workspace "${scope}"`;
    if (runner === 'yarn' && !workspaces.get(scope)[script]) {
      return `${origin}: workspace "${scope}" has no script "${script}"`;
    }
    return null;
  }
  if (words[0] !== 'yarn') return null;
  if (words[1] === 'workspace') {
    const [, , name, script] = words;
    if (!workspaces.has(name)) return `${origin}: unknown workspace "${name}"`;
    if (script && !YARN_BUILTINS.has(script) && !workspaces.get(name)[script]) {
      return `${origin}: workspace "${name}" has no script "${script}"`;
    }
    return null;
  }
  const script = words[1] === 'run' ? words[2] : words[1];
  if (!script || script.startsWith('-') || YARN_BUILTINS.has(script)) return null;
  if (!rootPkg.scripts[script]) return `${origin}: root has no script "${script}"`;
  return null;
}

function check(command, origin) {
  // split on && ; || and the quoted parts of `concurrently "a" "b"`
  const quoted = [...command.matchAll(/"([^"]+)"/g)].map((m) => m[1]);
  const segments = command.replace(/"[^"]*"/g, '').split(/&&|\|\||;/).concat(quoted);
  for (const seg of segments) {
    const err = resolveSegment(seg, origin);
    if (err) problems.push(err);
  }
}

for (const [name, cmd] of Object.entries(rootPkg.scripts)) check(cmd, `package.json#${name}`);

const readme = fs.readFileSync(path.join(root, 'README.md'), 'utf8');
let documented = 0;
for (const block of readme.matchAll(/```(?:bash|sh)?\n([\s\S]*?)```/g)) {
  for (const line of block[1].split('\n')) {
    const cmd = line.replace(/#.*$/, '').trim();
    if (/^(CI=\S+\s+|CYPRESS_INSTALL_BINARY=\S+\s+)*yarn\b/.test(cmd)) {
      documented += 1;
      check(cmd.replace(/^(\S+=\S+\s+)+/, ''), `README: ${cmd}`);
    }
  }
}

if (problems.length) {
  console.error(`check-scripts: ${problems.length} broken reference(s)`);
  for (const p of problems) console.error(`  - ${p}`);
  process.exit(1);
}
console.log(
  `check-scripts: ${Object.keys(rootPkg.scripts).length} root scripts and ${documented} README commands resolve`
);
