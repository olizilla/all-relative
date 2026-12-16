import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  isWellKnown, isAbsolutePath, relativeMapper, resolveBase, rewriteRefresh, rewriteSrcset, rewriteUrl, rewriteUrlList,
} from '../src/rules.js'
import { prefixMapper } from './helpers.js'

test('isAbsolutePath: a leading slash that is not a host', () => {
  for (const yes of ['/', '/a', '/a/b?x#y', '/?x', '/#f', '/_astro/a.css']) assert.equal(isAbsolutePath(yes), true, yes)
  for (const no of ['//host/a', '/\\host/a', '/\t/host', '/\n/host', 'a/b', './a', '../a', '#f', '?q', '', 'https://example.com/a', 'mailto:a@b.c', '\\\\host']) {
    assert.equal(isAbsolutePath(no), false, JSON.stringify(no))
  }
})

test('relativeMapper: the number of ../ follows the depth of the file', () => {
  assert.equal(relativeMapper({ fromDir: '' })('/a/b'), './a/b')
  assert.equal(relativeMapper({ fromDir: 'a' })('/a/b'), '../a/b')
  assert.equal(relativeMapper({ fromDir: 'a/b/c' })('/x'), '../../../x')
  assert.equal(relativeMapper()('/x'), './x')
})

test('relativeMapper: / becomes ./ or ../', () => {
  assert.equal(relativeMapper({ fromDir: '' })('/'), './')
  assert.equal(relativeMapper({ fromDir: 'blog' })('/'), '../')
  assert.equal(relativeMapper({ fromDir: 'blog/post' })('/'), '../../')
})

test('relativeMapper: query and fragment are kept as written', () => {
  const map = relativeMapper({ fromDir: 'blog' })
  assert.equal(map('/a/b?x=1&amp;y=%20#top'), '../a/b?x=1&amp;y=%20#top')
  assert.equal(map('/?x'), '../?x')
  assert.equal(map('/#f'), '../#f')
  assert.equal(map('/a/../b/./c'), '../a/../b/./c')
})

test('relativeMapper: only absolute-path URLs change', () => {
  const map = relativeMapper({ fromDir: 'blog' })
  for (const left of ['//cdn.example.com/a', '/\\host/a', 'https://example.com/a', 'mailto:a@b.c', '#f', '?q', 'a.png', './a', '../a', '']) {
    assert.equal(map(left), null, JSON.stringify(left))
  }
})

test('relativeMapper: with an origin, absolute and scheme-relative URLs on that origin change too', () => {
  assert.equal(relativeMapper({ fromDir: 'blog' })('//example.com/a'), null, 'without an origin')
  const map = relativeMapper({ fromDir: 'blog', origin: 'https://example.com' })
  assert.equal(map('https://example.com/a/b?x#y'), '../a/b?x#y')
  assert.equal(map('https://example.com'), '../')
  assert.equal(map('https://example.com/'), '../')
  assert.equal(map('https://example.com?x'), '../?x')
  assert.equal(map('https://example.com#y'), '../#y')
  assert.equal(map('HTTPS://Example.COM/A'), '../A')
  assert.equal(map('//example.com/a/b?x#y'), '../a/b?x#y')
  assert.equal(map('//example.com'), '../')
  assert.equal(map('//example.com?x'), '../?x')
  assert.equal(map('//Example.COM/A'), '../A')
  assert.equal(map('/root'), '../root')
  for (const left of [
    'https://other.example/a', 'https://example.com.evil.test/a', 'https://sub.example.com/a', 'http://example.com/a',
    'https://example.com:8080/a', 'https://example.com//evil.test/a', 'https://user@example.com/a',
    '//other.example/a', '//example.com.evil.test/a', '//sub.example.com/a', '//example.com:8080/a', '//example.com//evil.test/a', '//user@example.com/a',
  ]) {
    assert.equal(map(left), null, left)
  }
})

test('relativeMapper: with a base, URLs under it are relative to the site root, and the rest are left alone', () => {
  const map = relativeMapper({ fromDir: 'blog/post', origin: 'https://example.com', base: '/docs/' })
  assert.equal(map('/docs/a?x#y'), '../../a?x#y')
  assert.equal(map('/docs'), '../../')
  assert.equal(map('/docs/'), '../../')
  assert.equal(map('/docs?x'), '../../?x')
  assert.equal(map('https://example.com/docs/a'), '../../a')
  assert.equal(map('//example.com/docs/a'), '../../a')
  assert.equal(map('/docs/.well-known/a'), '../../.well-known/a', 'under the base, it is a page of the site')
  for (const left of ['/', '/a', '/docsx/a', '/other/docs/a', '/.well-known/rasl/x', 'https://example.com', 'https://example.com/a']) {
    assert.equal(map(left), null, left)
  }
  for (const base of ['/docs', 'docs', 'docs/']) assert.equal(relativeMapper({ base })('/docs/a'), './a', base)
  for (const base of [undefined, '/', '']) assert.equal(relativeMapper({ base })('/a'), './a', String(base))
})

test('relativeMapper: an origin given with a path or a trailing slash is its origin', () => {
  assert.equal(relativeMapper({ origin: 'https://example.com/' })('https://example.com/a'), './a')
  assert.equal(relativeMapper({ origin: 'https://example.com/blog/' })('https://example.com/a'), './a')
})

test('rewriteUrl: whitespace around the URL is kept and not given to mapUrl', () => {
  const seen = []
  const map = (url) => {
    seen.push(url)
    return `[${url}]`
  }
  assert.equal(rewriteUrl('  /a\n', map), '  [/a]\n')
  assert.equal(rewriteUrl('/a', map), '[/a]')
  assert.equal(rewriteUrl('', map), '')
  assert.equal(rewriteUrl('   ', map), '   ')
  assert.deepEqual(seen, ['/a', '/a'])
  assert.equal(rewriteUrl(' /a ', () => null), ' /a ')
})

test('rewriteSrcset: every candidate, with its descriptor', () => {
  const map = prefixMapper('/p')
  assert.equal(rewriteSrcset('/a.png 1x, /b.png 2x', map), '/p/a.png 1x, /p/b.png 2x')
  assert.equal(rewriteSrcset('/a.png 480w,/b.png 800w', map), '/p/a.png 480w,/p/b.png 800w')
  assert.equal(rewriteSrcset('/only.png', map), '/p/only.png')
  assert.equal(rewriteSrcset('  /a.png  1x ,\n  /b.png\t2x  ', map), '  /p/a.png  1x ,\n  /p/b.png\t2x  ')
  assert.equal(rewriteSrcset('small.png 1x, /big.png 2x, https://cdn.test/x.png 3x', map), 'small.png 1x, /p/big.png 2x, https://cdn.test/x.png 3x')
  assert.equal(rewriteSrcset('/img,1x.png 1x, /b.png 2x', map), '/p/img,1x.png 1x, /p/b.png 2x')
  assert.equal(rewriteSrcset('/a.png, /b.png', map), '/p/a.png, /p/b.png')
  assert.equal(rewriteSrcset('data:image/png;base64,AAA 1x', map), 'data:image/png;base64,AAA 1x')
  assert.equal(rewriteSrcset('/a.png calc(1,2)x, /b.png 2x', map), '/p/a.png calc(1,2)x, /p/b.png 2x')
  assert.equal(rewriteSrcset('', map), '')
})

test('rewriteUrlList: a space-separated list, as in ping', () => {
  assert.equal(rewriteUrlList('/a  /b\n/c https://x.test/d', prefixMapper('/p')), '/p/a  /p/b\n/p/c https://x.test/d')
  assert.equal(rewriteUrlList('', prefixMapper('/p')), '')
})

test('rewriteRefresh: the URL in a meta refresh', () => {
  const map = prefixMapper('/p')
  assert.equal(rewriteRefresh('0; url=/next', map), '0; url=/p/next')
  assert.equal(rewriteRefresh('5;URL=/next/page', map), '5;URL=/p/next/page')
  assert.equal(rewriteRefresh("3; url='/quoted'", map), "3; url='/p/quoted'")
  assert.equal(rewriteRefresh('0; /bare', map), '0; /p/bare')
  assert.equal(rewriteRefresh('0; url=https://example.com/', map), '0; url=https://example.com/')
  assert.equal(rewriteRefresh('0; url=relative.html', map), '0; url=relative.html')
  assert.equal(rewriteRefresh('30', map), '30')
  assert.equal(rewriteRefresh('text/html; charset=utf-8', map), 'text/html; charset=utf-8')
})

test('resolveBase: the directory of the base, relative to the site root', () => {
  const resolve = (href, options) => resolveBase({ href, raw: href }, options)
  assert.deepEqual(resolve('/', { fromDir: 'some/post' }), { dir: '' })
  assert.deepEqual(resolve('/docs/sub/page.html?q#f', { fromDir: 'a' }), { dir: 'docs/sub' })
  assert.deepEqual(resolve('../', { fromDir: 'blog/post' }), { dir: 'blog' })
  assert.deepEqual(resolve('', { fromDir: 'blog/post' }), { dir: 'blog/post' })
  assert.deepEqual(resolve(' ?q#f ', { fromDir: 'blog' }), { dir: 'blog' })
  assert.deepEqual(resolve('https://example.com/a/', { origin: 'https://example.com' }), { dir: 'a' })
  assert.deepEqual(resolve('//example.com', { fromDir: 'b', origin: 'https://example.com/' }), { dir: '' })
  assert.deepEqual(resolve('/docs/a/', { fromDir: 'x', base: '/docs/' }), { dir: 'a' })
  assert.deepEqual(resolve('../a/', { fromDir: 'x', base: '/docs' }), { dir: 'a' })
  assert.deepEqual(resolve('/a/', { fromDir: 'a b/c#d' }), { dir: 'a' })
  assert.deepEqual(resolve('c/', { fromDir: 'a b' }), { dir: 'a%20b/c' })
})

test('resolveBase: a reason, if where the base points is ambiguous', () => {
  for (const [href, options = {}, raw = href] of [
    ['https://example.com/'],
    ['//example.com/'],
    ['https://other.example/', { origin: 'https://example.com' }],
    ['\\a/'],
    ['\x01/a/'],
    ['javascript:void(0)'],
    ['/other/', { base: '/docs/' }],
    ['../', { base: '/docs/' }],
    ['../../', { fromDir: 'a' }],
    ['/../a/', { fromDir: 'a' }],
    ['/.well-known/a/'],
    ['https://example.com/.well-known/', { origin: 'https://example.com' }],
    ['/a//b/'],
    ['/a/', {}, '&#47;a/'],
  ]) {
    assert.equal(typeof resolveBase({ href, raw }, options).reason, 'string', JSON.stringify([href, options, raw]))
  }
})

test('well-known URIs name the host, so the mapper leaves them', () => {
  assert.equal(isWellKnown('/.well-known/rasl/bafyabc/'), true)
  assert.equal(isWellKnown('/.well-known/masl/site.masl'), true)
  assert.equal(isWellKnown('/.well-known'), true)
  assert.equal(isWellKnown('/.well-known?x'), true)
  assert.equal(isWellKnown('/.well-knownish/x'), false)
  assert.equal(isWellKnown('/blog/.well-known/x'), false)

  const map = relativeMapper({ fromDir: 'history', origin: 'https://example.com' })
  assert.equal(map('/.well-known/rasl/bafyabc/'), null)
  assert.equal(map('https://example.com/.well-known/rasl/bafyabc/'), null)
  assert.equal(map('/history/'), '../history/')
})
