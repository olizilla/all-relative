import { test } from 'node:test'
import assert from 'node:assert/strict'
import { findBase } from '../src/html.js'
import { relativeMapper } from '../src/rules.js'
import { CASES, FROM_DIR, ORIGIN, ORIGIN_CASES, page } from './fixture.js'
import { prefixMapper, rewriteHtml, rewritePage } from './helpers.js'

const map = relativeMapper({ fromDir: FROM_DIR })

for (const { name, input, output } of CASES) {
  test(`fixture: ${output === input ? 'stays' : 'rewritten'}: ${name}`, async () => {
    assert.equal(await rewriteHtml(input, map), output)
  })
}

for (const { name, input, output } of ORIGIN_CASES) {
  test(`fixture with an origin: ${name}`, async () => {
    assert.equal(await rewriteHtml(input, relativeMapper({ fromDir: FROM_DIR, origin: ORIGIN })), output)
  })
}

test('fixture: the whole page at once', async () => {
  const { input, output } = page(CASES)
  assert.equal(await rewriteHtml(input, map), output)
})

test('fixture: a page that has been rewritten is left alone by a second pass', async () => {
  const { output } = page(CASES)
  assert.equal(await rewriteHtml(output, map), output)
})

test('changed and ignored: every kind of URL it changed, and the absolute-path URLs it ignored', async () => {
  const { changed, ignored } = await rewritePage(page(CASES).input, map)
  const kinds = new Set(changed.map(c => c.kind))
  for (const kind of ['href', 'src', 'srcset', 'poster', 'action', 'formaction', 'data', 'cite', 'background', 'ping', 'xlink:href', 'css', 'refresh', 'noscript']) {
    assert.ok(kinds.has(kind), kind)
  }
  assert.ok(ignored.length > 0)
})

test('changed and ignored: one of each, in page order, and only absolute-path URLs are ignored', async () => {
  const html = [
    '<link rel="canonical" href="/blog/post/"><link rel="canonical" href="https://example.com/">',
    '<meta property="og:image" content="/img/og.png"><meta name="description" content="not a URL">',
    '<div itemid="/thing/1" itemtype="https://schema.org/Thing"></div>',
    '<meta http-equiv="refresh" content="0; url=/next"><img src="/a.png" srcset="/a.png 1x, /b.png 2x">',
  ].join('')
  const { changed, ignored } = await rewritePage(html, map)
  assert.deepEqual(changed.map(({ kind, from, to }) => [kind, from, to]), [
    ['refresh', '/next', '../../next'],
    ['src', '/a.png', '../../a.png'],
    ['srcset', '/a.png', '../../a.png'],
    ['srcset', '/b.png', '../../b.png'],
  ])
  assert.deepEqual(ignored.map(({ kind, url }) => [kind, url]), [['canonical', '/blog/post/'], ['og:image', '/img/og.png'], ['itemid', '/thing/1']])
})

test('changed and ignored: a URL changed inside noscript is a noscript, not the attribute it was in, and an ignored one keeps its kind', async () => {
  const html = '<noscript><img src="/a.png"><style>a{background:url(/b.png)}</style><link rel="canonical" href="/c"></noscript><img src="/c.png">'
  const { changed, ignored } = await rewritePage(html, map)
  assert.deepEqual(changed.map(({ kind, from }) => [kind, from]), [['noscript', '/a.png'], ['noscript', '/b.png'], ['src', '/c.png']])
  assert.deepEqual(ignored.map(({ kind, url }) => [kind, url]), [['canonical', '/c']])
})

test('findBase: the first <base> with an href, decoded and as written; not in <svg> or <template>', async () => {
  const find = html => findBase(Buffer.from(html, 'utf8'))
  assert.equal(await find('<a href="/x">x</a>'), null)
  assert.equal(await find('<base target="_blank"><BASEFONT href="/b/">'), null)
  assert.deepEqual(await find('<base target=_top><BASE HREF="/a/?x=1&amp;y=caf&eacute;"><base href="/b/">'), { href: '/a/?x=1&y=café', raw: '/a/?x=1&amp;y=caf&eacute;', noscript: false })
  assert.deepEqual(await find('<base href>'), { href: '', raw: '', noscript: false })
  assert.deepEqual(await find('<svg><base href="/s/"/></svg><template><base href="/t/"></template><base href=/b/>'), { href: '/b/', raw: '/b/', noscript: false })
  assert.deepEqual(await find('<base href="/caf\u00e9/">'), { href: '/caf\u00e9/', raw: '/caf\u00e9/', noscript: false })
  assert.deepEqual(await findBase(Buffer.from('<base href="/caf\xe9/">', 'latin1')), { href: '/caf\xe9/', raw: '/caf\xe9/', noscript: false })
})

test('findBase: a <base href> in a <noscript> is noted if it comes first', async () => {
  const find = html => findBase(Buffer.from(html, 'utf8'))
  assert.deepEqual(await find('<noscript><base href="/n/"></noscript><base href="/b/">'), { href: '/n/', raw: '/n/', noscript: true })
  assert.deepEqual(await find('<base href="/b/"><noscript><base href="/n/"></noscript>'), { href: '/b/', raw: '/b/', noscript: false })
})

test('a page\'s base goes to its own mapper, listed as an href, and other URLs to the page\'s', async () => {
  const html = '<base href="/sub/"><base href="/second/"><a href="/x">x</a><svg><base href="/s/"/></svg>'
  const page = await rewritePage(html, map, prefixMapper('/base'))
  assert.equal(page.output, '<base href="/base/sub/"><base href="/second/"><a href="../../x">x</a><svg><base href="../../s/"/></svg>')
  assert.deepEqual(page.changed.map(({ kind, from, to }) => [kind, from, to]), [['href', '/sub/', '/base/sub/'], ['href', '/x', '../../x'], ['href', '/s/', '../../s/']])
  assert.equal(page.beforeBase, false)
  assert.equal((await rewritePage(html, map)).output, html.replace('"/x"', '"../../x"').replace('"/s/"', '"../../s/"'))
})

test('beforeBase: a URL it changed comes before the page\'s base, in the page or in a <noscript>', async () => {
  const before = async html => (await rewritePage(html, map)).beforeBase
  assert.equal(await before('<a href="/x">x</a><base href="/">'), true)
  assert.equal(await before('<noscript><img src="/x.png"></noscript><base href="/">'), true)
  assert.equal(await before('<style>a{background:url(/a.png)}</style><base href="/">'), true)
  assert.equal(await before('<a href="x">x</a><link rel="canonical" href="/c"><base href="/"><a href="/x">x</a>'), false)
  assert.equal(await before('<a href="/x">x</a>'), false)
})

test('a long style element is rewritten whole', async () => {
  const css = `a{background:url(/a.png)}${' '.repeat(100000)}b{background:url(/b.png)}`
  const out = await rewriteHtml(`<style>${css}</style><p>x</p>`, map)
  assert.equal(out, `<style>a{background:url(../../a.png)}${' '.repeat(100000)}b{background:url(../../b.png)}</style><p>x</p>`)
})

test('a style element with no end tag runs to the end of the page', async () => {
  assert.equal(await rewriteHtml('<p>x</p><style>a{background:url(/a.png)}', map), '<p>x</p><style>a{background:url(../../a.png)}')
})

test('a style element in SVG is CSS too, and a self-closing one there has no content', async () => {
  assert.equal(
    await rewriteHtml('<svg><style><![CDATA[ a{fill:url(/s.svg#g)} ]]></style><style/><text>url(/t)</text></svg>', map),
    '<svg><style><![CDATA[ a{fill:url(../../s.svg#g)} ]]></style><style/><text>url(/t)</text></svg>',
  )
})

test('noscript content that is plain markup is kept whole when nothing changes', async () => {
  const html = '<noscript><p>Hello <b>there</b> and <i>again</i></p><br></noscript>'
  assert.equal(await rewriteHtml(html, map), html)
})

test('inside noscript, every case of the fixture is rewritten as it is outside it, and listed as noscript', async () => {
  const moved = entry => ({ ...entry, offset: entry.offset + '<noscript>'.length })
  let compared = 0
  for (const { name, input, output } of CASES) {
    // A noscript ends at the first </noscript>, so one can't hold another.
    if (input.includes('<noscript>')) continue
    const outside = await rewritePage(input, map)
    const inside = await rewritePage(`<noscript>${input}</noscript>`, map)
    assert.equal(inside.output, `<noscript>${output}</noscript>`, name)
    assert.deepEqual(inside.changed, outside.changed.map(change => ({ ...moved(change), kind: 'noscript' })), name)
    assert.deepEqual(inside.ignored, outside.ignored.map(moved), name)
    compared++
  }
  assert.ok(compared > 100)
})

test('an unquoted value that the mapper gives a space gets double quotes', async () => {
  assert.equal(await rewriteHtml('<img src=/a.png><img src="/b.png">', prefixMapper('/p q')), '<img src="/p q/a.png"><img src="/p q/b.png">')
})

test('a quote that the mapper brings in is written as an entity, so the attribute holds', async () => {
  const quoting = url => url.startsWith('/') ? `/q"'${url}` : null
  assert.equal(
    await rewriteHtml('<a href="/a">x</a><a href=\'/b\'>y</a><a href=/c>z</a>', quoting),
    '<a href="/q&quot;\'/a">x</a><a href=\'/q"&#39;/b\'>y</a><a href="/q&quot;\'/c">z</a>',
  )
})

test('svg: href and xlink:href on any SVG element, and on the svg itself; not after the svg ends', async () => {
  assert.equal(
    await rewriteHtml('<svg href="/s"><svg/><g><use href="/u"/></g><a href="/a"></a></svg><use href="/out"></use><p xlink:href="/out">x</p>', map),
    '<svg href="../../s"><svg/><g><use href="../../u"/></g><a href="../../a"></a></svg><use href="/out"></use><p xlink:href="/out">x</p>',
  )
})

test('every URL in a rewritten tag is rewritten, and each only once, with a mapper that is not idempotent', async () => {
  // A prefix mapper would add the prefix twice if two handlers both saw a URL.
  const prefix = prefixMapper('/mirror/abc')
  const html = '<svg><a href="/x"></a><use href="/y"></use></svg><a href="/z" ping="/p"></a><link rel="stylesheet" href="/s.css"><img src="/i.png" srcset="/i.png 1x" style="background:url(/b.png)">'
  assert.equal(
    await rewriteHtml(html, prefix),
    '<svg><a href="/mirror/abc/x"></a><use href="/mirror/abc/y"></use></svg><a href="/mirror/abc/z" ping="/mirror/abc/p"></a><link rel="stylesheet" href="/mirror/abc/s.css"><img src="/mirror/abc/i.png" srcset="/mirror/abc/i.png 1x" style="background:url(/mirror/abc/b.png)">',
  )
})

test('another mapper works: a prefix on the whole fixture', async () => {
  const prefix = prefixMapper('/mirror/abc')
  const { input } = page(CASES)
  const out = await rewriteHtml(input, prefix)
  const expected = page(CASES.map(c => ({
    ...c,
    output: c.output === c.input ? c.output : c.output.replaceAll('../../', '/mirror/abc/'),
  }))).output
  assert.equal(out, expected)
})

test('the unrewritten parts of a case are not touched when the mapper changes nothing', async () => {
  const { input } = page(CASES)
  assert.equal(await rewriteHtml(input, () => null), input)
})

test('two pages one after the other do not share state', async () => {
  const one = await rewriteHtml('<style>a{background:url(/a.png)}</style>', map)
  const two = await rewriteHtml('<style>b{background:url(/b.png)}</style>', map)
  assert.equal(one, '<style>a{background:url(../../a.png)}</style>')
  assert.equal(two, '<style>b{background:url(../../b.png)}</style>')
})
