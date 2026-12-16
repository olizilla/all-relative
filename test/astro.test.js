import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { chmod, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import allRelative from '../src/astro.js'
import { cleanup, makeSite } from './helpers.js'

after(cleanup)

function logger () {
  const logs = { info: [], warn: [], error: [] }
  return { logs, info: m => logs.info.push(m), warn: m => logs.warn.push(m), error: m => logs.error.push(m) }
}

// Runs the two hooks as Astro would.
async function run (integration, { dir, site, base = '/' }) {
  const log = logger()
  await integration.hooks['astro:config:done']({ config: { site, base } })
  await integration.hooks['astro:build:done']({ dir: pathToFileURL(`${dir}/`), logger: log })
  return log.logs
}

const PAGE = '<a href="/a">a</a><a href="https://example.com/b">b</a>'

test('the integration is named all-relative and hooks the config and the end of the build', () => {
  const integration = allRelative()
  assert.equal(integration.name, 'all-relative')
  assert.deepEqual(Object.keys(integration.hooks).sort(), ['astro:build:done', 'astro:config:done'])
})

test('it does not import astro', async () => {
  for (const file of ['astro.js', 'index.js', 'html.js', 'css.js', 'rules.js', 'report.js', 'cli.js']) {
    const source = await readFile(new URL(`../src/${file}`, import.meta.url), 'utf8')
    assert.doesNotMatch(source, /from ['"]astro/, file)
    assert.doesNotMatch(source, /import\(['"]astro/, file)
  }
})

test('it runs allRelative on the output directory, with origin from the Astro site, and logs once', async () => {
  const dir = await makeSite({ 'blog/index.html': PAGE })
  const logs = await run(allRelative(), { dir, site: 'https://example.com' })
  assert.equal(await readFile(join(dir, 'blog/index.html'), 'utf8'), '<a href="../a">a</a><a href="../b">b</a>')
  assert.equal(logs.info.length, 1)
  assert.deepEqual(logs.warn, [])
  assert.deepEqual(logs.error, [])
})

test('without a site there is no origin, and an origin option overrides the site', async () => {
  const noSite = await makeSite({ 'index.html': PAGE })
  await run(allRelative(), { dir: noSite, site: undefined })
  assert.equal(await readFile(join(noSite, 'index.html'), 'utf8'), '<a href="./a">a</a><a href="https://example.com/b">b</a>')

  const override = await makeSite({ 'index.html': '<a href="https://other.example/b">b</a><a href="https://example.com/b">c</a>' })
  await run(allRelative({ origin: 'https://other.example' }), { dir: override, site: 'https://example.com' })
  assert.equal(await readFile(join(override, 'index.html'), 'utf8'), '<a href="./b">b</a><a href="https://example.com/b">c</a>')
})

test('base comes from the Astro config, and a base option overrides it', async () => {
  const dir = await makeSite({ 'blog/index.html': '<a href="/docs/a">a</a><a href="https://example.com/docs/b">b</a>' })
  await run(allRelative(), { dir, site: 'https://example.com', base: '/docs' })
  assert.equal(await readFile(join(dir, 'blog/index.html'), 'utf8'), '<a href="../a">a</a><a href="../b">b</a>')

  const given = await makeSite({ 'blog/index.html': '<a href="/docs/a">a</a><a href="/v2/a">b</a>' })
  await run(allRelative({ base: '/v2/' }), { dir: given, site: undefined, base: '/docs' })
  assert.equal(await readFile(join(given, 'blog/index.html'), 'utf8'), '<a href="/docs/a">a</a><a href="../a">b</a>')
})

test('options are passed through: ignore and dryRun', async () => {
  const dir = await makeSite({ 'a.html': PAGE, 'b.html': PAGE })
  const logs = await run(allRelative({ ignore: ['a.html'] }), { dir, site: 'https://example.com' })
  assert.equal(await readFile(join(dir, 'a.html'), 'utf8'), PAGE)
  assert.equal(await readFile(join(dir, 'b.html'), 'utf8'), '<a href="./a">a</a><a href="./b">b</a>')
  assert.deepEqual(logs.warn, [])

  const dry = await makeSite({ 'a.html': PAGE })
  await run(allRelative({ dryRun: true }), { dir: dry, site: 'https://example.com' })
  assert.equal(await readFile(join(dry, 'a.html'), 'utf8'), PAGE)
})

test('a page with an ambiguous <base href> is skipped, and the build goes on', async () => {
  const page = '<base href="https://other.example/x/"><a href="/a">a</a>'
  const dir = await makeSite({ 'index.html': page, 'based.html': '<base href="/x/"><a href="/a">a</a>' })
  const logs = await run(allRelative(), { dir, site: 'https://example.com' })
  assert.equal(await readFile(join(dir, 'index.html'), 'utf8'), page)
  assert.equal(await readFile(join(dir, 'based.html'), 'utf8'), '<base href="./x/"><a href="../a">a</a>')
  assert.equal(logs.info.length, 1)
})

test('a directory that does not exist fails the build', async () => {
  const dir = await makeSite({ 'index.html': PAGE })
  const integration = allRelative()
  await integration.hooks['astro:config:done']({ config: { site: undefined } })
  const log = logger()
  await assert.rejects(
    integration.hooks['astro:build:done']({ dir: pathToFileURL(`${join(dir, 'missing')}/`), logger: log }),
    (e) => e.cause?.code === 'ENOENT',
  )
})

test('a bad origin option fails the build', async () => {
  const dir = await makeSite({ 'index.html': PAGE })
  await assert.rejects(run(allRelative({ origin: 'nope' }), { dir, site: undefined }), (e) => e.cause instanceof TypeError)
})

test('a file that cannot be read fails the build after the rest is rewritten', async (t) => {
  const dir = await makeSite({ 'a.html': PAGE, 'b.html': PAGE })
  await chmod(join(dir, 'a.html'), 0o000)
  t.after(() => chmod(join(dir, 'a.html'), 0o644))
  if (process.getuid?.() === 0) return t.skip('root can read anything')
  const integration = allRelative()
  await integration.hooks['astro:config:done']({ config: { site: undefined } })
  const log = logger()
  await assert.rejects(integration.hooks['astro:build:done']({ dir: pathToFileURL(`${dir}/`), logger: log }), Error)
  assert.equal(await readFile(join(dir, 'b.html'), 'utf8'), '<a href="./a">a</a><a href="https://example.com/b">b</a>')
})
