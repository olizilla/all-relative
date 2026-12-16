import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { chmod, mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { allRelative } from '../src/index.js'
import { cleanup, makeSite, readTree } from './helpers.js'

const changedFiles = report => report.files.filter(f => f.changed.length > 0).map(f => f.file)
const unchangedFiles = report => report.files.filter(f => f.changed.length === 0).map(f => f.file)
// A file's changes, as [kind, from, to].
const changes = (report, file) => report.files.find(f => f.file === file).changed.map(({ kind, from, to }) => [kind, from, to])

after(cleanup)

const PAGE = (extra = '') => `<!doctype html><link rel="stylesheet" href="/style.css"><a href="/">home</a><a href="/a/b?x=1#y">b</a>${extra}`

test('depth: ../ for each directory down, / becomes ./ or ../, query and fragment are kept', async () => {
  const dir = await makeSite({
    'index.html': PAGE(),
    'a/index.html': PAGE(),
    'a/b/c/index.html': PAGE(),
    'page.html': PAGE(),
    'old.htm': PAGE(),
  })
  const report = await allRelative({ dir })
  const out = await readTree(dir, ['index.html', 'a/index.html', 'a/b/c/index.html', 'page.html', 'old.htm'])
  const page = up => `<!doctype html><link rel="stylesheet" href="${up}style.css"><a href="${up}">home</a><a href="${up}a/b?x=1#y">b</a>`
  assert.equal(out['index.html'], page('./'))
  assert.equal(out['a/index.html'], page('../'))
  assert.equal(out['a/b/c/index.html'], page('../../../'))
  assert.equal(out['page.html'], page('./'))
  assert.equal(out['old.htm'], page('./'))
  assert.deepEqual(changedFiles(report), ['a/b/c/index.html', 'a/index.html', 'index.html', 'old.htm', 'page.html'])
  assert.deepEqual(unchangedFiles(report), [])
  assert.deepEqual(changes(report, 'a/b/c/index.html'), [
    ['href', '/style.css', '../../../style.css'],
    ['href', '/', '../../../'],
    ['href', '/a/b?x=1#y', '../../../a/b?x=1#y'],
  ])
  assert.equal(report.totals.changed, 15)
})

test('css files are made relative to their own directory, and html to its own', async () => {
  const dir = await makeSite({
    'style.css': 'a{background:url(/img/a.png)}',
    'assets/css/site.css': '@import "/style.css";\na{background:url("/img/a.png")}\nb{background:url(/img/b.png?v=1#f)}',
    'index.html': '<style>a{background:url(/img/a.png)}</style><p style="background:url(/b.png)">x</p>',
  })
  const report = await allRelative({ dir })
  const out = await readTree(dir, ['style.css', 'assets/css/site.css', 'index.html'])
  assert.equal(out['style.css'], 'a{background:url(./img/a.png)}')
  assert.equal(out['assets/css/site.css'], '@import "../../style.css";\na{background:url("../../img/a.png")}\nb{background:url(../../img/b.png?v=1#f)}')
  assert.equal(out['index.html'], '<style>a{background:url(./img/a.png)}</style><p style="background:url(./b.png)">x</p>')
  assert.deepEqual(changes(report, 'style.css'), [['css', '/img/a.png', './img/a.png']])
  assert.deepEqual(changes(report, 'assets/css/site.css'), [
    ['css', '/style.css', '../../style.css'],
    ['css', '/img/a.png', '../../img/a.png'],
    ['css', '/img/b.png?v=1#f', '../../img/b.png?v=1#f'],
  ])
  assert.deepEqual(changes(report, 'index.html'), [['css', '/img/a.png', './img/a.png'], ['css', '/b.png', './b.png']])
  assert.equal(report.totals.changed, 6)
})

test('the report lists each URL by where it was, in page order', async () => {
  const dir = await makeSite({
    'index.html': [
      '<link rel="stylesheet" href="/s.css"><link rel="canonical" href="/c"><meta property="og:image" content="/og.png">',
      '<img src="/a.png" srcset="/a.png 1x, /b.png 2x"><meta http-equiv="refresh" content="0; url=/next">',
      '<noscript><img src="/n.png"></noscript><script type="importmap">{"imports":{"a":"/a.js"}}</script>',
      '<svg><use xlink:href="/s.svg#a"></use></svg><style>a{background:url(/x.png)}</style><div itemid="/x"></div>',
    ].join('\n'),
  })
  const report = await allRelative({ dir })
  const [page] = report.files
  assert.deepEqual(page.changed.map(({ line, kind, from, to }) => [line, kind, from, to]), [
    [1, 'href', '/s.css', './s.css'],
    [2, 'src', '/a.png', './a.png'],
    [2, 'srcset', '/a.png', './a.png'],
    [2, 'srcset', '/b.png', './b.png'],
    [2, 'refresh', '/next', './next'],
    [3, 'noscript', '/n.png', './n.png'],
    [4, 'xlink:href', '/s.svg#a', './s.svg#a'],
    [4, 'css', '/x.png', './x.png'],
  ])
  assert.deepEqual(page.ignored.map(({ line, kind, url }) => [line, kind, url]), [
    [1, 'canonical', '/c'],
    [1, 'og:image', '/og.png'],
    [4, 'itemid', '/x'],
  ])
  assert.deepEqual(report.totals, { files: 1, changed: 8, ignored: 3, skipped: 0, errors: 0 })
})

// The bytes at `offset` are the URL, and `line` counts the newlines before it.
async function assertWhere (dir, report, encoding = 'utf8') {
  let n = 0
  for (const { file, changed, ignored } of report.files) {
    const bytes = await readFile(join(dir, file))
    for (const { line, offset, from, url = from } of [...changed, ...ignored]) {
      const want = Buffer.from(url, encoding)
      assert.deepEqual(bytes.subarray(offset, offset + want.length), want, `${file}: ${url}`)
      assert.equal(line, bytes.subarray(0, offset).filter(byte => byte === 10).length + 1, `${file}: ${url}`)
      n++
    }
  }
  return n
}

test('offset and line: where each URL starts, in an attribute, a srcset, inline CSS, a CSS file and a <noscript>', async () => {
  const page = [
    '<!doctype html><meta charset="utf-8"><title>Café ☕</title>',
    '<link rel="canonical" href=" /é/ ">',
    '<p>日本</p><a href="/a">a</a><img srcset="/x.png 1x,',
    '  /y.png 2x">',
    '<p style="background:url(&quot;/b.png&quot;)">é</p><style>',
    '  a { background: url( /c.png ) }',
    '</style>',
    '<noscript>é<img src="/n.png"><a href="/ü">ü</a></noscript><meta http-equiv=refresh content="0; url=/next">',
  ].join('\r\n')
  const css = '/* é */\n@import "/base.css";\na{background:url(/img/é.png)}'
  const dir = await makeSite({ 'blog/index.html': page, 'style.css': css })
  const report = await allRelative({ dir, dryRun: true })
  const at = f => [f.file, f.changed.map(({ line, kind, from }) => [line, kind, from]), f.ignored.map(({ line, kind, url }) => [line, kind, url])]
  assert.deepEqual(report.files.map(at), [
    ['blog/index.html', [
      [3, 'href', '/a'],
      [3, 'srcset', '/x.png'],
      [4, 'srcset', '/y.png'],
      [5, 'css', '/b.png'],
      [6, 'css', '/c.png'],
      [8, 'noscript', '/n.png'],
      [8, 'noscript', '/ü'],
      [8, 'refresh', '/next'],
    ], [[2, 'canonical', '/é/']]],
    ['style.css', [[2, 'css', '/base.css'], [3, 'css', '/img/é.png']], []],
  ])
  assert.equal(await assertWhere(dir, report), 11)
})

test('offset and line: a page that isn\'t UTF-8 has its URLs a byte to a character', async () => {
  const page = Buffer.from('<meta charset="windows-1252"><p>caf\xe9 \x80</p>\n<a href="/caf\xe9?\x9c">x</a>', 'latin1')
  const dir = await makeSite({ 'index.html': page })
  const report = await allRelative({ dir, dryRun: true })
  assert.deepEqual(report.files[0].changed, [{ line: 2, offset: page.indexOf('/caf'), kind: 'href', from: '/caf\xe9?\x9c', to: './caf\xe9?\x9c' }])
  assert.equal(await assertWhere(dir, report, 'latin1'), 1)
})

test('ignored: by where each URL was left, a <link>\'s rel, a <meta>\'s name or property, or itemid or itemtype', async () => {
  const page = [
    '<link rel="canonical" href="/c"><LINK REL=" Alternate  Me " href="/alt"><link href="/no-rel">',
    '<meta property="og:image" content="/og.png"><meta name="twitter:image" content="/card.png"><meta itemprop="image" content="/micro.png">',
    '<div itemscope itemtype="/vocab/Thing" itemid="/thing/1"></div>',
    '<noscript><link rel="canonical" href="/ns"></noscript>',
    '<link rel="canonical" href="https://example.com/"><meta name="description" content="not a URL"><a href="a">a</a>',
  ].join('\n')
  const dir = await makeSite({ 'index.html': page })
  const report = await allRelative({ dir })
  const [{ changed, ignored }] = report.files
  assert.deepEqual(changed, [])
  assert.deepEqual(ignored.map(({ line, kind, url }) => [line, kind, url]), [
    [1, 'canonical', '/c'],
    [1, 'alternate me', '/alt'],
    [1, 'link', '/no-rel'],
    [2, 'og:image', '/og.png'],
    [2, 'twitter:image', '/card.png'],
    [2, 'meta', '/micro.png'],
    [3, 'itemtype', '/vocab/Thing'],
    [3, 'itemid', '/thing/1'],
    [4, 'canonical', '/ns'],
  ])
  assert.equal(await assertWhere(dir, report), 9)
})

test('origin: absolute and scheme-relative URLs on the site\'s own origin are rewritten, others are not', async () => {
  const html = '<a href="https://example.com/about">a</a><a href="https://other.example/about">b</a><img src="//example.com/me.png"><img src="//cdn.example/x.png"><link rel="canonical" href="https://example.com/p/">'
  const without = await makeSite({ 'p/index.html': html })
  await allRelative({ dir: without })
  assert.equal(await readFile(join(without, 'p/index.html'), 'utf8'), html)

  const dir = await makeSite({ 'p/index.html': html, 'style.css': 'a{background:url(https://example.com/a.png)}b{background:url(//example.com/b.png)}' })
  const report = await allRelative({ dir, origin: 'https://example.com' })
  assert.equal(await readFile(join(dir, 'p/index.html'), 'utf8'), '<a href="../about">a</a><a href="https://other.example/about">b</a><img src="../me.png"><img src="//cdn.example/x.png"><link rel="canonical" href="https://example.com/p/">')
  assert.equal(await readFile(join(dir, 'style.css'), 'utf8'), 'a{background:url(./a.png)}b{background:url(./b.png)}')
  assert.deepEqual(changes(report, 'p/index.html'), [['href', 'https://example.com/about', '../about'], ['src', '//example.com/me.png', '../me.png']])
  assert.equal(report.totals.changed, 4)
})

test('a stylesheet in another encoding comes out byte for byte, but for its URLs', async () => {
  // windows-1252: "é" is the single byte 0xe9, which isn't UTF-8.
  const before = Buffer.concat([Buffer.from('a::before{content:"'), Buffer.from([0xe9]), Buffer.from('"}b{background:url(/a.png)}')])
  const dir = await makeSite({ 'style.css': before })
  await allRelative({ dir })
  const after = Buffer.concat([Buffer.from('a::before{content:"'), Buffer.from([0xe9]), Buffer.from('"}b{background:url(./a.png)}')])
  assert.deepEqual(await readFile(join(dir, 'style.css')), after)
})

test('base: a site served under a subpath, as Astro builds it with base set', async () => {
  const dir = await makeSite({
    'index.html': '<link rel="stylesheet" href="/docs/style.css"><link rel="manifest" href="/docs/site.webmanifest"><a href="/docs/guide/">guide</a><a href="/elsewhere/">out</a>',
    'guide/index.html': '<a href="/docs/">home</a><img src="/docs/img/a.png">',
    'style.css': 'a{background:url(/docs/img/bg.png)}',
  })
  const report = await allRelative({ dir, base: '/docs/' })
  assert.equal(await readFile(join(dir, 'index.html'), 'utf8'), '<link rel="stylesheet" href="./style.css"><link rel="manifest" href="./site.webmanifest"><a href="./guide/">guide</a><a href="/elsewhere/">out</a>')
  assert.equal(await readFile(join(dir, 'guide/index.html'), 'utf8'), '<a href="../">home</a><img src="../img/a.png">')
  assert.equal(await readFile(join(dir, 'style.css'), 'utf8'), 'a{background:url(./img/bg.png)}')
  assert.equal(report.totals.changed, 6)
})

test('origin: a bad origin is an error before anything is touched', async () => {
  const dir = await makeSite({ 'index.html': PAGE() })
  await assert.rejects(allRelative({ dir, origin: 'example.com' }), TypeError)
  await assert.rejects(allRelative({ dir, origin: 'file:///x' }), TypeError)
  assert.equal(await readFile(join(dir, 'index.html'), 'utf8'), PAGE())
})

test('left alone: feeds, robots.txt, host config, scripts and other json', async () => {
  const tree = {
    'rss.xml': '<rss><link>/a</link></rss>',
    'sitemap.xml': '<urlset><loc>/a</loc></urlset>',
    'robots.txt': 'Sitemap: /sitemap.xml',
    '_redirects': '/old /new 301',
    '_headers': '/*\n  Link: </style.css>; rel=preload',
    'app.js': 'fetch("/api")',
    'data.json': '{"url":"/a"}',
    'img/logo.svg': '<svg><use href="/s.svg#a"/></svg>',
    'img/logo.png': Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 1, 2, 3]),
  }
  const dir = await makeSite(tree)
  const report = await allRelative({ dir })
  for (const [path, content] of Object.entries(tree)) {
    assert.deepEqual(await readFile(join(dir, path)), Buffer.from(content), path)
  }
  assert.deepEqual(changedFiles(report), [])
  assert.deepEqual(report.skipped, [])
})

test('404.html is an ordinary page, unless it is ignored', async () => {
  const dir = await makeSite({ '404.html': PAGE(), 'docs/404.html': PAGE() })
  assert.deepEqual(changedFiles(await allRelative({ dir, dryRun: true })), ['404.html', 'docs/404.html'])
  const report = await allRelative({ dir, ignore: '404.html' })
  assert.deepEqual(changedFiles(report), ['docs/404.html'])
  assert.deepEqual(report.skipped.map(s => s.file), ['404.html'])
  assert.equal(await readFile(join(dir, '404.html'), 'utf8'), PAGE())
})

test('ignore: files that match a glob are untouched and reported as skipped', async () => {
  const dir = await makeSite({
    'index.html': PAGE(),
    'vendor/lib/index.html': PAGE(),
    'vendor/lib.css': 'a{background:url(/a.png)}',
    'docs/a.html': PAGE(),
    'docs/b.html': PAGE(),
  })
  const report = await allRelative({ dir, ignore: ['vendor/**', 'docs/b.html'] })
  assert.deepEqual(changedFiles(report), ['docs/a.html', 'index.html'])
  assert.deepEqual(report.skipped.map(s => s.file), ['docs/b.html', 'vendor/lib.css', 'vendor/lib/index.html'])
  assert.equal(await readFile(join(dir, 'vendor/lib.css'), 'utf8'), 'a{background:url(/a.png)}')
  assert.equal(await readFile(join(dir, 'docs/b.html'), 'utf8'), PAGE())
  // A single glob as a string works too.
  const other = await makeSite({ 'a.html': PAGE(), 'b.html': PAGE() })
  assert.deepEqual(changedFiles(await allRelative({ dir: other, ignore: 'a.html' })), ['b.html'])
})

test('a page with <base href> is made relative to its base, and one with an ambiguous base is skipped whole and counts nothing', async () => {
  const other = '<!doctype html><base href="https://other.example/"><a href="/x">x</a><img src="/y.png">'
  const dir = await makeSite({
    'based/index.html': '<!doctype html><base href="/sub/"><a href="/x">x</a><img src="/y.png">',
    'other/index.html': other,
    'index.html': PAGE(),
    'target.html': '<base target="_blank"><a href="/x">x</a>',
  })
  const report = await allRelative({ dir })
  assert.equal(await readFile(join(dir, 'based/index.html'), 'utf8'), '<!doctype html><base href="../sub/"><a href="../x">x</a><img src="../y.png">')
  assert.equal(await readFile(join(dir, 'other/index.html'), 'utf8'), other)
  assert.deepEqual(report.skipped.map(s => s.file), ['other/index.html'])
  assert.deepEqual(changedFiles(report), ['based/index.html', 'index.html', 'target.html'])
  assert.equal(report.totals.changed, 3 + 3 + 1)
})

test('dryRun changes nothing and reports the same entries as a real run', async () => {
  const tree = {
    'index.html': PAGE('<link rel="canonical" href="/x">'),
    'a/index.html': PAGE(),
    'style.css': 'a{background:url(/a.png)}',
    '404.html': PAGE(),
    'based.html': '<base href="/"><a href="/x">',
    'app/site.webmanifest': '{"start_url":"/app/"}',
    'plain.html': '<p>nothing</p>',
  }
  const dry = await makeSite(tree)
  const real = await makeSite(tree)
  const dryReport = await allRelative({ dir: dry, dryRun: true })
  const realReport = await allRelative({ dir: real })
  for (const [path, content] of Object.entries(tree)) assert.equal(await readFile(join(dry, path), 'utf8'), content, path)
  assert.equal(dryReport.dryRun, true)
  assert.equal(realReport.dryRun, false)
  const { dir: _a, dryRun: _b, ...dryRest } = dryReport
  const { dir: _c, dryRun: _d, ...realRest } = realReport
  assert.deepEqual(dryRest, realRest)
  assert.ok(changedFiles(dryReport).length >= 4)
  assert.deepEqual(dryReport.files.find(f => f.file === 'index.html').ignored, [{ line: 1, offset: tree['index.html'].indexOf('"/x"') + 1, kind: 'canonical', url: '/x' }])
  assert.deepEqual(dryReport.totals, { files: 6, changed: 12, ignored: 1, skipped: 0, errors: 0 })
  assert.notEqual(await readFile(join(real, 'index.html'), 'utf8'), tree['index.html'])
})

test('manifests are left alone: a .webmanifest, and the .json a <link rel=manifest> names; the link itself is rewritten', async () => {
  const manifest = '{\n  "start_url": "/app/",\n  "scope": "/app/",\n  "icons": [{ "src": "/icons/a.png" }]\n}\n'
  const tree = {
    'app/manifest.json': manifest,
    'app/site.webmanifest': manifest,
  }
  const dir = await makeSite({ ...tree, 'index.html': '<link rel="manifest" href="/app/manifest.json"><link rel="manifest" href="/app/site.webmanifest">' })
  const report = await allRelative({ dir, origin: 'https://example.com' })
  for (const [path, content] of Object.entries(tree)) assert.equal(await readFile(join(dir, path), 'utf8'), content, path)
  assert.equal(await readFile(join(dir, 'index.html'), 'utf8'), '<link rel="manifest" href="./app/manifest.json"><link rel="manifest" href="./app/site.webmanifest">')
  assert.deepEqual(report.files.map(f => f.file), ['index.html'])
  assert.deepEqual(report.skipped, [])
  assert.deepEqual(changes(report, 'index.html'), [['href', '/app/manifest.json', './app/manifest.json'], ['href', '/app/site.webmanifest', './app/site.webmanifest']])
})

test('a page that is already relative, or has nothing to rewrite, is left as it is and listed as unchanged', async () => {
  const dir = await makeSite({ 'a.html': '<a href="b.html">x</a>', 'b.html': '', 'c.css': 'a{color:red}' })
  const report = await allRelative({ dir })
  assert.deepEqual(changedFiles(report), [])
  assert.deepEqual(unchangedFiles(report), ['a.html', 'b.html', 'c.css'])
  assert.deepEqual(report.files.map(f => f.ignored), [[], [], []])
  assert.equal(report.totals.changed, 0)
})

test('running it twice changes nothing the second time', async () => {
  const dir = await makeSite({ 'a/index.html': PAGE('<noscript><img src="/n.png"></noscript>'), 's.css': 'a{background:url(/x.png)}' })
  assert.equal(changedFiles(await allRelative({ dir })).length, 2)
  const again = await allRelative({ dir })
  assert.deepEqual(changedFiles(again), [])
  assert.equal(again.totals.changed, 0)
})

test('bytes that are not UTF-8 survive, with and without a rewrite', async () => {
  const latin1 = Buffer.from('<html><meta charset="iso-8859-1"><p>caf\xe9</p>', 'latin1')
  const withUrl = Buffer.concat([latin1, Buffer.from('<a href="/x">caf\xe9</a>', 'latin1')])
  const dir = await makeSite({ 'plain.html': latin1, 'url.html': withUrl })
  const report = await allRelative({ dir })
  assert.deepEqual(await readFile(join(dir, 'plain.html')), latin1)
  assert.deepEqual(await readFile(join(dir, 'url.html')), Buffer.concat([latin1, Buffer.from('<a href="./x">caf\xe9</a>', 'latin1')]))
  assert.deepEqual(changedFiles(report), ['url.html'])
})

test('node_modules and .git are not walked, and other dot directories are', async () => {
  const dir = await makeSite({
    'node_modules/pkg/index.html': PAGE(),
    '.git/x.html': PAGE(),
    '.well-known/page.html': PAGE(),
    'index.html': PAGE(),
  })
  const report = await allRelative({ dir })
  assert.deepEqual(changedFiles(report), ['.well-known/page.html', 'index.html'])
})

test('a file that cannot be read is an error in the report, and the others carry on', async (t) => {
  const dir = await makeSite({ 'a.html': PAGE(), 'b.html': PAGE() })
  await chmod(join(dir, 'a.html'), 0o000)
  t.after(() => chmod(join(dir, 'a.html'), 0o644))
  if (process.getuid?.() === 0) return t.skip('root can read anything')
  const report = await allRelative({ dir })
  assert.equal(report.errors.length, 1)
  assert.equal(report.errors[0].file, 'a.html')
  assert.match(report.errors[0].message, /EACCES/)
  assert.deepEqual(changedFiles(report), ['b.html'])
})

test('a directory that does not exist rejects', async () => {
  const dir = await makeSite({})
  await assert.rejects(allRelative({ dir: join(dir, 'missing') }), /ENOENT/)
})

test('dir is required: there is no default directory', async () => {
  await assert.rejects(allRelative({}), TypeError)
  await assert.rejects(allRelative({ dir: '' }), TypeError)
})

test('report: the absolute path of the site, and sorted lists', async () => {
  const dir = await makeSite({ 'z.html': PAGE(), 'a.html': PAGE(), 'm/index.html': PAGE() })
  // A directory with nothing to rewrite is left as it was.
  await mkdir(join(dir, 'empty'))
  await writeFile(join(dir, 'empty', '.keep'), '')
  const report = await allRelative({ dir })
  assert.equal(report.dir, dir)
  assert.deepEqual(changedFiles(report), ['a.html', 'm/index.html', 'z.html'])
  assert.deepEqual(await readdir(dir), ['a.html', 'empty', 'm', 'z.html'])
})
