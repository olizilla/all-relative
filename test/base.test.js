import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { SAXParser } from 'parse5-sax-parser'
import { allRelative } from '../src/index.js'
import { basePrefix } from '../src/rules.js'
import { cleanup, makeSite } from './helpers.js'

after(cleanup)

// A rewritten page must link to the same places, at the root and under a mount; a skipped one must be unchanged.

const SERVED = 'https://example.com'
const ORIGIN = { origin: SERVED }

/**
 * @typedef {object} BaseCase
 * @property {string} name
 * @property {string} page its path in the site
 * @property {string} input
 * @property {string} [output] none if it's skipped
 * @property {{ origin?: string, base?: string }} [options]
 */

/** @type {BaseCase[]} */
const CASES = [
  {
    name: '/ on some/post/index.html, with a relative script, and URLs in every kind of place',
    page: 'some/post/index.html',
    input: '<!doctype html><base href="/"><script src="main.js"></script><a href="/about/">a</a><img src="/img/a.png" srcset="/img/a.png 1x, b.png 2x"><p style="background:url(/bg.png)"></p><noscript><img src="/n.png"></noscript><template><a href="/t/">t</a></template>',
    output: '<!doctype html><base href="../../"><script src="main.js"></script><a href="./about/">a</a><img src="./img/a.png" srcset="./img/a.png 1x, b.png 2x"><p style="background:url(./bg.png)"></p><noscript><img src="./n.png"></noscript><template><a href="./t/">t</a></template>',
  },
  {
    name: '/docs/ on blog/index.html',
    page: 'blog/index.html',
    input: '<base href="/docs/"><a href="/about/">a</a><a href="guide/">g</a><a href="/docs/guide/">g</a>',
    output: '<base href="../docs/"><a href="../about/">a</a><a href="guide/">g</a><a href="../docs/guide/">g</a>',
  },
  {
    name: 'a relative base is kept as written',
    page: 'blog/post/index.html',
    input: '<base href="../"><a href="/about/">a</a><a href="other/">o</a>',
    output: '<base href="../"><a href="../about/">a</a><a href="other/">o</a>',
  },
  {
    name: 'an empty base is the page itself',
    page: 'blog/post/index.html',
    input: '<base href=""><a href="/about/">a</a><a href="#f">f</a>',
    output: '<base href=""><a href="../../about/">a</a><a href="#f">f</a>',
  },
  {
    name: 'a base with a file name',
    page: 'a/b/index.html',
    input: '<base href="/sub/page.html"><a href="/x/">x</a><a href="y.html">y</a><a href="">self</a><a href="?q=2">q</a>',
    output: '<base href="../../sub/page.html"><a href="../x/">x</a><a href="y.html">y</a><a href="">self</a><a href="?q=2">q</a>',
  },
  {
    name: 'a base with a query and a fragment keeps them as written',
    page: 'a/index.html',
    input: '<base href="/sub/?q=1&amp;r=2#top"><a href="/x">x</a><a href="#frag">f</a><a href="?p=2">p</a><a href="">e</a>',
    output: '<base href="../sub/?q=1&amp;r=2#top"><a href="../x">x</a><a href="#frag">f</a><a href="?p=2">p</a><a href="">e</a>',
  },
  {
    name: '#frag links go to the base, not the page, before and after',
    page: 'posts/index.html',
    input: '<base href="/"><a href="#top">top</a><a href="/#top">home</a><a href="/posts/#top">here</a>',
    output: '<base href="../"><a href="#top">top</a><a href="./#top">home</a><a href="./posts/#top">here</a>',
  },
  {
    name: 'a same-origin absolute base, with --origin',
    page: 'blog/index.html',
    options: ORIGIN,
    input: '<base href="https://example.com/docs/"><a href="https://example.com/about/">a</a><a href="/x">x</a><a href="y">y</a>',
    output: '<base href="../docs/"><a href="../about/">a</a><a href="../x">x</a><a href="y">y</a>',
  },
  {
    name: 'a same-origin scheme-relative base, with --origin',
    page: 'blog/index.html',
    options: ORIGIN,
    input: '<base href="//example.com/"><a href="/x">x</a><a href="//example.com/y">y</a>',
    output: '<base href="../"><a href="./x">x</a><a href="./y">y</a>',
  },
  {
    name: 'a base under --base',
    page: 'guide/index.html',
    options: { base: '/docs/' },
    input: '<base href="/docs/sub/"><a href="/docs/a">a</a><a href="b">b</a>',
    output: '<base href="../sub/"><a href="../a">a</a><a href="b">b</a>',
  },
  {
    name: 'the first <base> with an href counts; a <base target> before it does not',
    page: 'a/index.html',
    input: '<base target="_top"><base href="/b/"><base href="/c/"><a href="/x">x</a>',
    output: '<base target="_top"><base href="../b/"><base href="/c/"><a href="../x">x</a>',
  },
  {
    name: 'URLs that would not be rewritten may come before the base',
    page: 'a/index.html',
    input: '<link rel="canonical" href="/a/"><link rel="stylesheet" href="s.css"><base href="/"><a href="/x">x</a>',
    output: '<link rel="canonical" href="/a/"><link rel="stylesheet" href="s.css"><base href="../"><a href="./x">x</a>',
  },
  { name: 'a same-origin absolute base, without --origin', page: 'blog/index.html', input: '<base href="https://example.com/docs/"><a href="/x">x</a>' },
  { name: 'a scheme-relative base, without --origin', page: 'blog/index.html', input: '<base href="//example.com/"><a href="/x">x</a>' },
  { name: 'another origin', page: 'blog/index.html', options: ORIGIN, input: '<base href="https://cdn.example/"><a href="/x">x</a>' },
  { name: 'another scheme', page: 'blog/index.html', options: ORIGIN, input: '<base href="http://example.com/"><a href="/x">x</a>' },
  { name: 'outside --base', page: 'index.html', options: { base: '/docs/' }, input: '<base href="/other/"><a href="/docs/x">x</a>' },
  { name: 'relative, and out of --base', page: 'index.html', options: { base: '/docs/' }, input: '<base href="../"><a href="/docs/x">x</a>' },
  { name: 'relative, and above the site root', page: 'a/b/index.html', input: '<base href="../../../"><a href="/x">x</a>' },
  { name: 'absolute-path, and above the site root', page: 'a/index.html', input: '<base href="/../x/"><a href="/x">x</a>' },
  { name: 'a well-known URI', page: 'index.html', input: '<base href="/.well-known/x/"><a href="/x">x</a>' },
  { name: 'an empty path segment', page: 'index.html', input: '<base href="/a//b/"><a href="/x">x</a>' },
  { name: 'a URL to rewrite before the base', page: 'a/index.html', input: '<link rel="stylesheet" href="/s.css"><base href="/"><a href="/x">x</a>' },
  { name: 'a URL to rewrite in a <noscript> before the base', page: 'a/index.html', input: '<noscript><img src="/n.png"></noscript><base href="/"><a href="/x">x</a>' },
  { name: 'a base in a <noscript> first', page: 'a/index.html', input: '<noscript><base href="/n/"></noscript><base href="/"><a href="/x">x</a>' },
  { name: 'a base hidden by a character reference', page: 'a/index.html', input: '<base href="&#47;b/"><a href="/x">x</a>' },
  { name: 'a javascript: base', page: 'a/index.html', input: '<base href="javascript:void(0)"><a href="/x">x</a>' },
]

// A page's base and links as a browser decodes them, <noscript> included. Not canonical links: they're never made relative.
async function links (html) {
  const found = { base: null, urls: [] }
  const noscripts = []
  await new Promise((resolve, reject) => {
    const sax = new SAXParser()
    let noscript = false
    sax.on('startTag', ({ tagName, attrs }) => {
      noscript = tagName === 'noscript'
      if (tagName === 'link' && attrs.some(({ name, value }) => name === 'rel' && value === 'canonical')) return
      for (const { name, value } of attrs) {
        if (tagName === 'base' && name === 'href') found.base ??= value
        else if (name === 'href' || name === 'src') found.urls.push(value)
        else if (name === 'srcset') found.urls.push(...value.split(',').map(candidate => candidate.trim().split(/\s+/)[0]))
        else if (name === 'style') found.urls.push(...[...value.matchAll(/url\(([^)]*)\)/g)].map(match => match[1]))
      }
    })
    sax.on('text', ({ text }) => { if (noscript) noscripts.push(text) })
    sax.on('endTag', () => { noscript = false })
    sax.on('finish', resolve)
    sax.on('error', reject)
    sax.end(html)
  })
  for (const text of noscripts) found.urls.push(...(await links(text)).urls)
  return found
}

// Where each link goes, through the base, from a page at `pageUrl`.
async function targets (html, pageUrl) {
  const { base, urls } = await links(html)
  assert.notEqual(base, null)
  const baseUrl = new URL(base, pageUrl)
  return urls.map(url => new URL(url, baseUrl).href)
}

function pageUrl ({ page, options = {} }, mount = '') {
  const dir = page.slice(0, page.lastIndexOf('/') + 1)
  return `${SERVED}${mount}${basePrefix(options.base)}/${dir}`
}

for (const c of CASES) {
  const handled = c.output !== undefined
  test(`base: ${handled ? 'handled' : 'skipped'}: ${c.name}`, async () => {
    const dir = await makeSite({ [c.page]: c.input })
    const report = await allRelative({ dir, ...c.options })
    const output = await readFile(join(dir, c.page), 'utf8')
    assert.deepEqual(report.errors, [])
    if (!handled) {
      assert.equal(output, c.input)
      assert.deepEqual(report.files, [])
      assert.deepEqual(report.skipped.map(s => s.file), [c.page])
      assert.ok(report.skipped[0].reason)
      return
    }
    assert.equal(output, c.output)
    assert.deepEqual(report.skipped, [])
    assert.equal(report.files[0].file, c.page)

    const before = await targets(c.input, pageUrl(c))
    assert.ok(before.length > 0)
    assert.deepEqual(await targets(output, pageUrl(c)), before, 'at the root')
    const mounted = before.map((href) => {
      const url = new URL(href)
      url.pathname = `/m${url.pathname}`
      return url.href
    })
    assert.deepEqual(await targets(output, pageUrl(c, '/m')), mounted, 'under /m/')
  })
}

test('base: the base itself is listed as an href', async () => {
  const dir = await makeSite({ 'a/index.html': '<base href="/"><a href="/x">x</a><img src="/i.png">', 'b/index.html': '<base href="../"><a href="/x">x</a>' })
  const report = await allRelative({ dir })
  assert.deepEqual(report.files.map(f => [f.file, f.changed.map(({ kind, from, to }) => [kind, from, to])]), [
    ['a/index.html', [['href', '/', '../'], ['href', '/x', './x'], ['src', '/i.png', './i.png']]],
    ['b/index.html', [['href', '/x', './x']]],
  ])
})

test('base: a <base> in <svg> or <template> is not the page\'s base', async () => {
  const dir = await makeSite({
    'a/index.html': '<template><base href="/t/"></template><svg><base href="/s/"></base></svg><a href="/x">x</a>',
  })
  const report = await allRelative({ dir })
  assert.deepEqual(report.skipped, [])
  assert.equal(await readFile(join(dir, 'a/index.html'), 'utf8'), '<template><base href="/t/"></template><svg><base href="../s/"></base></svg><a href="../x">x</a>')
})

test('base: a page with a base is handled the same way twice', async () => {
  const dir = await makeSite({ 'some/post/index.html': CASES[0].input })
  await allRelative({ dir })
  const again = await allRelative({ dir })
  assert.equal(again.totals.changed, 0)
  assert.equal(await readFile(join(dir, 'some/post/index.html'), 'utf8'), CASES[0].output)
})
