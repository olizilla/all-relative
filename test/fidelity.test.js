import { test } from 'node:test'
import assert from 'node:assert/strict'
import { rewriteHtml as rewriteBytes } from '../src/html.js'
import { relativeMapper } from '../src/rules.js'
import { rewriteHtml } from './helpers.js'

const map = relativeMapper({ fromDir: 'blog/post' })

// No absolute-path URLs, and awkward to parse: odd case, quoting and line endings, entities, SVG and more.
const PLAIN = [
  '<!DOCTYPE HTML PUBLIC "-//W3C//DTD HTML 4.01//EN" "http://www.w3.org/TR/html4/strict.dtd">',
  '<HTML lang=en>',
  '<HEAD>',
  '<META charset=utf-8>',
  '<title>Café &amp; \u{1F600} &copy; &#x27;</title>',
  '<link rel=stylesheet href="style.css" media=screen>',
  '<link rel="canonical" href="https://example.com/">',
  '<style>',
  '  a { color: red; background: url(img/a.png); content: "/x" }',
  '</style>',
  '<script>if (a < b && c > d) { document.write("<a href=\'/x\'>") }</script>',
  '<script type=importmap>{ "imports": {"a": "./a.js"} }</script>',
  '</HEAD>',
  '<BODY class="a  b" onload="init(\'/x\')">',
  '<!-- a comment with <a href="/c"> -->',
  '<a href=\'a.html\' DATA-X=1 disabled>link</a><br/><br><input disabled value=x />',
  '<img src=a.png alt="" width=10 height=10 hidden>',
  '<noscript><img src="a.png"><link rel=stylesheet href=a.css></noscript>',
  '<template><a href="a">x</a></template>',
  '<svg viewBox="0 0 1 1"><use href="#i"/><a xlink:href="a.svg"></a></svg>',
  '<pre>\n  text   with   spaces\n</pre>',
  '<textarea>\n&lt;a href="/t"&gt;</textarea>',
  '<table><tr><td background="a.gif">x</td></tr></table>',
  '</BODY>',
  '</HTML>',
  'trailing text',
  '',
].join('\r\n')

test('a page with no absolute-path URLs comes out byte for byte the same', async () => {
  assert.equal(await rewriteHtml(PLAIN, map), PLAIN)
  assert.equal(await rewriteHtml('', map), '')
  assert.equal(await rewriteHtml('no markup', map), 'no markup')
})

test('a page with no absolute-path URLs is the same even if the mapper would change things', async () => {
  assert.equal(await rewriteHtml(PLAIN, () => null), PLAIN)
})

// `PLAIN` with URLs in it: `@/` marks each one.
const TEMPLATE = PLAIN
  .replace('href="style.css"', 'href="@/style.css"')
  .replace('url(img/a.png)', 'url(@/img/a.png)')
  .replace("href='a.html' DATA-X=1", "href='@/a.html' DATA-X=1")
  .replace('src=a.png alt=""', 'src=@/a.png alt=""')
  .replace('<noscript><img src="a.png">', '<noscript><img src="@/a.png">')
  .replace('<template><a href="a">', '<template><a href="@/a">')
  .replace('<a xlink:href="a.svg">', '<a xlink:href="@/a.svg">')
  .replace('background="a.gif"', 'background="@/a.gif"')

test('in a page with absolute-path URLs, only those URLs change: quotes, case and spacing are kept', async () => {
  const input = TEMPLATE.replaceAll('@/', '/')
  assert.notEqual(input, PLAIN)
  assert.equal(await rewriteHtml(input, map), TEMPLATE.replaceAll('@/', '../../'))
})

test('an import map is left byte for byte, and its URLs are not listed as ignored', async () => {
  const html = PLAIN.replace('"a": "./a.js"', '"a": "/a.js", "/b": "https://example.com/b.js"')
  for (const mapper of [map, relativeMapper({ fromDir: 'blog/post', origin: 'https://example.com' })]) {
    const page = await rewriteBytes(Buffer.from(html), mapper)
    assert.equal(page.output.toString(), html)
    assert.deepEqual(page.changed, [])
    assert.deepEqual(page.ignored, [])
  }
})

test('boolean attributes, other attributes as written, and their order are kept in a rewritten tag', async () => {
  const input = '<a class=x href="/a" download hidden data-y = "1" ID=Z>x</a>\r\n<input disabled value=1 formaction="/f" required>'
  const expected = '<a class=x href="../../a" download hidden data-y = "1" ID=Z>x</a>\r\n<input disabled value=1 formaction="../../f" required>'
  assert.equal(await rewriteHtml(input, map), expected)
})

test('no collateral edits in a rewritten tag: runs of space, the quotes and the space before > are kept', async () => {
  const input = "<a  class=x  href = '/a'   download >x</a><A\tHREF=\"/b\"\nTITLE='t' >y</A>"
  assert.equal(await rewriteHtml(input, map), input.replace("'/a'", "'../../a'").replace('"/b"', '"../../b"'))
})

test('no collateral edits in a self-closing tag that is rewritten: the slash is kept as written', async () => {
  assert.equal(await rewriteHtml('<img src="/a.png"/><br/><img src="b.png"/><img src="/c.png" />', map), '<img src="../../a.png"/><br/><img src="b.png"/><img src="../../c.png" />')
})

test('non-ASCII text and entities around rewritten URLs are not re-encoded', async () => {
  const input = '<p>Café &amp; &lt;b&gt; &#x27; \u{1F600}</p><a href="/café?q=&amp;x">é&nbsp;</a>'
  assert.equal(await rewriteHtml(input, map), '<p>Café &amp; &lt;b&gt; &#x27; \u{1F600}</p><a href="../../café?q=&amp;x">é&nbsp;</a>')
})

// windows-1252, with non-UTF-8 bytes around and inside its URLs; 0x80 to 0x9F differ from latin1.
const CP1252 = [
  '<!doctype html><meta charset="windows-1252"><title>Caf\xe9 \x80 \x93quoted\x94</title>',
  '<p>na\xefve\x85</p>\xe9<a href="@/caf\xe9?q=\xfc&amp;r=\x9c#\x85" title="\xa0">x</a>',
  `<div style="--x:'\xe9';background:url(@/b\xe9.png)">y</div>`,
  '<style>a::before{content:"\xe9"}b{background:url(@/c\x80.png)}</style>',
  '<noscript>\xe9<img src=@/d\xe9.gif></noscript>',
  '<script type="importmap">{"imports":{"\\u2603":"/s.js","caf\xe9":"/caf\xe9.js"}}</script>',
].join('\r\n')

test('a windows-1252 page comes out byte for byte the same, except for its URLs', async () => {
  const input = Buffer.from(CP1252.replaceAll('@/', '/'), 'latin1')
  const expected = Buffer.from(CP1252.replaceAll('@/', '../../'), 'latin1')
  const page = await rewriteBytes(input, map)
  assert.deepEqual(page.output, expected)
  assert.deepEqual(page.changed.map(c => c.kind), ['href', 'css', 'css', 'noscript'])
})

test('a UTF-16 page is not read as HTML: it comes out as it went in, with nothing rewritten', async () => {
  const html = '<!doctype html><a href="/x">é</a>'
  for (const bytes of [Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(html, 'utf16le')]), Buffer.concat([Buffer.from([0xfe, 0xff]), Buffer.from(html, 'utf16le').swap16()])]) {
    const page = await rewriteBytes(bytes, map)
    assert.deepEqual(page.output, bytes)
    assert.deepEqual(page.changed, [])
  }
})

test('a UTF-8 byte order mark is kept', async () => {
  assert.equal(await rewriteHtml('\uFEFF<a href="/x">x</a>', map), '\uFEFF<a href="../../x">x</a>')
})
