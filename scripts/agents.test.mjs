import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { test } from 'node:test';

const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8');
const guide = read('AGENTS.md');

test('every client routes to the canonical guide', () => {
  for (const file of ['CLAUDE.md', '.github/copilot-instructions.md']) {
    assert.match(read(file), /AGENTS\.md/, file);
  }
  for (const [, path] of guide.matchAll(/\]\(([^)]+)\)/g)) {
    assert.ok(existsSync(new URL('../' + path, import.meta.url)), path);
  }
});

const skills = ['project-context', 'monorepo-development', 'frontend-development',
  'mobile-development', 'backend-development', 'ai-search', 'rust-development', 'quality-gates'];
const roles = ['architect', 'frontend-engineer', 'mobile-engineer', 'backend-engineer',
  'ai-engineer', 'qa-engineer', 'reviewer'];

test('skills are discoverable by name and have actionable descriptions', () => {
  for (const skill of skills) {
    const path = `.agents/skills/${skill}/SKILL.md`;
    assert.ok(guide.includes(path), path);
    const source = read(path);
    assert.ok(source.startsWith(`---\nname: ${skill}\n`), path);
    assert.match(source, /\ndescription: .+\n---\n/);
  }
});

test('playbooks have one source: .agents/skills, never a client folder', async () => {
  const { execFileSync } = await import('node:child_process');
  const tracked = execFileSync('git', ['ls-files', '--', '.claude', '.codex', '.cursor', '.github'], {
    cwd: new URL('..', import.meta.url), encoding: 'utf8'
  }).split('\n').filter(Boolean);
  assert.ok(tracked.includes('.claude/agents/reviewer.md'), 'git lists the client folders');
  assert.deepEqual(tracked.filter(f => /(^|\/)SKILL\.md$/.test(f)), []);
  assert.deepEqual(readdirSync(new URL('../.agents/skills/', import.meta.url)).sort(), [...skills].sort());
  const bodies = skills.map(skill => read(`.agents/skills/${skill}/SKILL.md`).split('\n---\n')[1].trim());
  for (const role of roles) {
    const md = read('.claude/agents/' + role + '.md');
    for (const body of bodies) {
      const firstSentence = body.split('\n').find(line => line && !line.startsWith('#')).split('. ')[0];
      assert.ok(!md.includes(firstSentence), role + ' points at a playbook instead of copying it');
    }
  }
});

for (const role of roles) {
  test(role + ' has matching Codex and Claude instructions', () => {
    const toml = read('.codex/agents/' + role + '.toml');
    const md = read('.claude/agents/' + role + '.md');
    assert.ok(toml.includes(`name = "${role.replaceAll('-', '_')}"`));
    assert.ok(md.startsWith(`---\nname: ${role}\n`));
    const instructions = JSON.parse(toml.match(/^developer_instructions = (.+)$/m)[1]);
    assert.equal(md.split('\n---\n')[1].trim(), instructions);
    assert.match(instructions, /AGENTS\.md/);
    assert.match(instructions, /\.agents\/skills\//);
    for (const [path] of instructions.matchAll(/\.agents\/skills\/[\w-]+\/SKILL\.md/g)) read(path);
    if (['architect', 'reviewer'].includes(role)) {
      assert.match(toml, /sandbox_mode = "read-only"/);
      assert.match(md, /tools: Read, Grep, Glob\n/);
    }
  });
}

test('workspace toolchain, lockfiles and CI stay aligned', () => {
  const pkg = JSON.parse(read('package.json'));
  assert.equal(pkg.packageManager, 'pnpm@' + pkg.engines.pnpm);
  assert.equal(read('.nvmrc').trim(), 'v' + pkg.engines.node);
  assert.match(read('.npmrc'), /^save-exact=true$/m);
  assert.ok(!existsSync(new URL('../lerna.json', import.meta.url)), 'Nx replaced Lerna');
  const nx = JSON.parse(read('nx.json'));
  assert.equal(nx.neverConnectToCloud, true, 'Nx runs locally only');
  assert.match(pkg.devDependencies.nx, /^\d+\.\d+\.\d+$/, 'Nx is pinned to an exact version');
  for (const target of ['build', 'test', 'lint', 'typecheck']) assert.equal(nx.targetDefaults[target].cache, true, target + ' is cached');
  const lock = read('pnpm-lock.yaml');
  for (const dir of readdirSync(new URL('../packages/', import.meta.url))) {
    const base = new URL('../packages/' + dir + '/', import.meta.url);
    if (!existsSync(new URL('package.json', base))) continue;
    assert.ok(lock.includes('  packages/' + dir + ':'), dir);
    for (const file of ['yarn.lock', 'package-lock.json', 'pnpm-lock.yaml']) {
      assert.ok(!existsSync(new URL(file, base)), dir + '/' + file);
    }
  }
  for (const name of ['ci', 'desktop', 'pages']) {
    const workflow = read('.github/workflows/' + name + '.yml');
    assert.match(workflow, /node-version-file: .nvmrc/);
    assert.match(workflow, /pnpm\/action-setup@/);
    assert.doesNotMatch(workflow, /\byarn\b/i);
  }
});

test('command checker catches broken scripts after non-shell examples', async t => {
  const { mkdtempSync, mkdirSync, writeFileSync, copyFileSync, rmSync } = await import('node:fs');
  const { spawnSync } = await import('node:child_process');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const root = mkdtempSync(join(tmpdir(), 'pokedex-scripts-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, 'scripts'));
  mkdirSync(join(root, 'packages/app'), { recursive: true });
  copyFileSync(new URL('./check-scripts.js', import.meta.url), join(root, 'scripts/check-scripts.js'));
  writeFileSync(join(root, 'package.json'), JSON.stringify({ scripts: { build: 'pnpm -r run build' } }));
  writeFileSync(join(root, 'packages/app/package.json'), JSON.stringify({ name: 'app', scripts: { build: 'vite build' } }));
  const check = command => {
    writeFileSync(join(root, 'README.md'), [
      '```mermaid', 'graph TD', '```', '', '```sh', command, '```'
    ].join('\n'));
    return spawnSync(process.execPath, ['scripts/check-scripts.js'], { cwd: root, encoding: 'utf8' });
  };
  assert.equal(check('pnpm --filter app run build').status, 0);
  assert.equal(check('pnpm --dir packages/app run build').status, 0);
  assert.match(check('pnpm --dir packages/app run missing').stderr, /has no script/);
  assert.match(check('pnpm --dir missing run build').stderr, /unknown package directory/);
  assert.match(check('pnpm --filter missing run build').stderr, /unknown workspace/);
  assert.match(check('pnpm --filter app run missing').stderr, /has no script/);
  assert.match(check('pnpm run missing').stderr, /root has no script/);
  assert.match(check('PORT=5201 pnpm run missing').stderr, /root has no script/);
  // Commands in docs/ (any depth) are checked too, and named by their file.
  check('pnpm run build');
  mkdirSync(join(root, 'docs/guides'), { recursive: true });
  const docs = command => {
    writeFileSync(join(root, 'docs/guides/run.md'), ['# Run', '', '```bash', command, '```'].join('\n'));
    return spawnSync(process.execPath, ['scripts/check-scripts.js'], { cwd: root, encoding: 'utf8' });
  };
  assert.equal(docs('pnpm --filter app run build').status, 0);
  const broken = docs('pnpm --filter app run missing');
  assert.equal(broken.status, 1);
  assert.match(broken.stderr, /docs\/guides\/run\.md: pnpm --filter app run missing: app has no script "missing"/);
});
