import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { chmod, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { cleanup, makeSite, runCli } from './helpers.js'

after(cleanup)

// The human output can change freely, so these tests read --json, the exit code and the files.

const PAGE = '<link rel="stylesheet" href="/s.css"><a href="/a">a</a><link rel="canonical" href="/c">'

async function runJson (args, options) {
  const { code, stdout, stderr } = await runCli([...args, '--json'], options)
  const lines = stdout ? stdout.trim().split('\n').map(line => JSON.parse(line)) : []
  return { code, stderr, lines, entries: lines.slice(0, -1), totals: lines.at(-1)?.totals }
}

// PAGE's lines, for a page `up` from the root.
const pageLines = (file, up) => [
  { file, line: 1, offset: PAGE.indexOf('/s.css'), kind: 'href', from: '/s.css', to: `${up}s.css` },
  { file, line: 1, offset: PAGE.indexOf('/a"'), kind: 'href', from: '/a', to: `${up}a` },
  { file, line: 1, offset: PAGE.indexOf('/c"'), kind: 'canonical', ignored: '/c' },
]

test('it rewrites the directory it is given', async () => {
  const dir = await makeSite({ 'index.html': PAGE, 'blog/index.html': PAGE, '404.html': PAGE })
  const { code, stderr, entries, totals } = await runJson([dir, '--ignore', '404.html'])
  assert.equal(code, 0)
  assert.equal(stderr, '')
  assert.deepEqual(entries, [
    { file: '404.html', skipped: 'matches --ignore' },
    ...pageLines('blog/index.html', '../'),
    ...pageLines('index.html', './'),
  ])
  assert.deepEqual(totals, { dir, dryRun: false, files: 3, changed: 4, ignored: 2, skipped: 1, errors: 0 })
  assert.equal(await readFile(join(dir, 'blog/index.html'), 'utf8'), '<link rel="stylesheet" href="../s.css"><a href="../a">a</a><link rel="canonical" href="/c">')
})

test('with no directory it is a usage error, and the current directory is left alone', async () => {
  const dir = await makeSite({ 'index.html': PAGE })
  const { code, stdout } = await runCli([], { cwd: dir })
  assert.equal(code, 2)
  assert.equal(stdout, '')
  assert.equal(await readFile(join(dir, 'index.html'), 'utf8'), PAGE)
})

test('--dry-run changes nothing, and reports what it would change', async () => {
  const dir = await makeSite({ 'index.html': PAGE })
  const { code, entries, totals } = await runJson([dir, '--dry-run'])
  assert.equal(code, 0)
  assert.deepEqual(entries, pageLines('index.html', './'))
  assert.deepEqual(totals, { dir, dryRun: true, files: 1, changed: 2, ignored: 1, skipped: 0, errors: 0 })
  assert.equal(await readFile(join(dir, 'index.html'), 'utf8'), PAGE)
})

test('--dry-run prints the same lines as a real run, but for dryRun', async () => {
  const tree = { 'index.html': PAGE, 'a/b.html': PAGE, '404.html': PAGE, 's.css': 'a{background:url(/s.png)}' }
  const dry = await runJson([await makeSite(tree), '--dry-run', '--ignore', '404.html'])
  const real = await runJson([await makeSite(tree), '--ignore', '404.html'])
  assert.deepEqual(dry.entries, real.entries)
  assert.equal(dry.entries.length, 1 + 3 + 3 + 1)
  const { dir: _a, dryRun, ...dryTotals } = dry.totals
  const { dir: _b, dryRun: realDryRun, ...realTotals } = real.totals
  assert.deepEqual([dryRun, realDryRun], [true, false])
  assert.deepEqual(dryTotals, realTotals)
})

test('--json prints one JSON object per line, in path order, the totals last, and nothing else', async () => {
  const dir = await makeSite({ 'index.html': PAGE, '404.html': PAGE, 'style.css': 'a{color:red}', 'z.css': 'a{background:url(/z.png)}' })
  const { code, stdout } = await runCli([dir, '--json', '--dry-run', '--ignore', '404.html'])
  assert.equal(code, 0)
  assert.ok(stdout.endsWith('}\n'))
  const lines = stdout.trim().split('\n').map(line => JSON.parse(line))
  assert.deepEqual(lines.map(line => [line.file, Object.keys(line)]), [
    ['404.html', ['file', 'skipped']],
    ['index.html', ['file', 'line', 'offset', 'kind', 'from', 'to']],
    ['index.html', ['file', 'line', 'offset', 'kind', 'from', 'to']],
    ['index.html', ['file', 'line', 'offset', 'kind', 'ignored']],
    ['z.css', ['file', 'line', 'offset', 'kind', 'from', 'to']],
    [undefined, ['totals']],
  ])
  assert.deepEqual(lines[4], { file: 'z.css', line: 1, offset: 17, kind: 'css', from: '/z.png', to: './z.png' })
  assert.deepEqual(lines.at(-1).totals, { dir, dryRun: true, files: 4, changed: 3, ignored: 1, skipped: 1, errors: 0 })
})

test('--origin rewrites absolute URLs on that origin', async () => {
  const dir = await makeSite({ 'p/index.html': '<a href="https://example.com/x">x</a><a href="https://other.example/x">y</a>' })
  const { code } = await runCli([dir, '--origin', 'https://example.com/'])
  assert.equal(code, 0)
  assert.equal(await readFile(join(dir, 'p/index.html'), 'utf8'), '<a href="../x">x</a><a href="https://other.example/x">y</a>')
})

test('--ignore can be given more than once', async () => {
  const dir = await makeSite({ 'a.html': PAGE, 'b.html': PAGE, 'c.html': PAGE })
  const { code, entries } = await runJson([dir, '--ignore', 'a.html', '--ignore', 'b.*'])
  assert.equal(code, 0)
  assert.deepEqual(entries, [
    { file: 'a.html', skipped: 'matches --ignore' },
    { file: 'b.html', skipped: 'matches --ignore' },
    ...pageLines('c.html', './'),
  ])
  assert.equal(await readFile(join(dir, 'a.html'), 'utf8'), PAGE)
})

test('--base serves the site under a subpath', async () => {
  const dir = await makeSite({ 'blog/index.html': '<a href="/docs/a">a</a><a href="/b">b</a>' })
  const { code, entries } = await runJson([dir, '--base', '/docs/'])
  assert.equal(code, 0)
  assert.deepEqual(entries, [{ file: 'blog/index.html', line: 1, offset: 9, kind: 'href', from: '/docs/a', to: '../a' }])
  assert.equal(await readFile(join(dir, 'blog/index.html'), 'utf8'), '<a href="../a">a</a><a href="/b">b</a>')
})

test('options may come before the directory', async () => {
  const dir = await makeSite({ 'index.html': PAGE })
  const { code } = await runCli(['--dry-run', '--json', dir])
  assert.equal(code, 0)
})

test('--help exits 0', async () => {
  for (const flag of ['--help', '-h']) {
    const { code, stderr } = await runCli([flag])
    assert.equal(code, 0)
    assert.equal(stderr, '')
  }
})

test('usage errors exit 2, with nothing on stdout and nothing changed', async () => {
  const dir = await makeSite({ 'index.html': PAGE })
  for (const args of [[dir, '--nope'], [dir, 'second'], [dir, '--origin'], [dir, '--origin', 'example.com'], [dir, '--origin', 'ftp://example.com'], [dir, '--ignore'], [dir, '--keep', 'a.html']]) {
    const { code, stdout } = await runCli(args)
    assert.equal(code, 2, args.join(' '))
    assert.equal(stdout, '')
  }
  assert.equal(await readFile(join(dir, 'index.html'), 'utf8'), PAGE)
})

test('a directory that does not exist exits 1', async () => {
  const dir = await makeSite({})
  const { code, stdout } = await runCli([join(dir, 'missing')])
  assert.equal(code, 1)
  assert.equal(stdout, '')
})

test('a file that goes wrong exits 1 after the rest is done, and the report says which', async (t) => {
  const dir = await makeSite({ 'a.html': PAGE, 'b.html': PAGE })
  await chmod(join(dir, 'a.html'), 0o000)
  t.after(() => chmod(join(dir, 'a.html'), 0o644))
  if (process.getuid?.() === 0) return t.skip('root can read anything')
  const { code, entries, totals } = await runJson([dir])
  assert.equal(code, 1)
  assert.deepEqual(Object.keys(entries[0]), ['file', 'error'])
  assert.equal(entries[0].file, 'a.html')
  assert.match(entries[0].error, /EACCES/)
  assert.deepEqual(entries.slice(1), pageLines('b.html', './'))
  assert.deepEqual(totals, { dir, dryRun: false, files: 2, changed: 2, ignored: 1, skipped: 0, errors: 1 })
  assert.equal(await readFile(join(dir, 'b.html'), 'utf8'), '<link rel="stylesheet" href="./s.css"><a href="./a">a</a><link rel="canonical" href="/c">')
})

test('a site with nothing to do exits 0', async () => {
  const dir = await makeSite({ 'index.html': '<a href="a.html">a</a>' })
  const { code, lines } = await runJson([dir])
  assert.equal(code, 0)
  assert.deepEqual(lines, [{ totals: { dir, dryRun: false, files: 1, changed: 0, ignored: 0, skipped: 0, errors: 0 } }])
})
