import { test } from 'node:test'
import assert from 'node:assert/strict'
import { rewriteCss } from '../src/css.js'
import { relativeMapper } from '../src/rules.js'
import { prefixMapper } from './helpers.js'

const P = prefixMapper('/p')

test('url(): unquoted, quoted either way, with spaces, in any case', () => {
  assert.equal(rewriteCss('a{background:url(/a.png)}', P), 'a{background:url(/p/a.png)}')
  assert.equal(rewriteCss('a{background:url("/a.png")}', P), 'a{background:url("/p/a.png")}')
  assert.equal(rewriteCss("a{background:url('/a.png')}", P), "a{background:url('/p/a.png')}")
  assert.equal(rewriteCss('a{background:url( /a.png )}', P), 'a{background:url( /p/a.png )}')
  assert.equal(rewriteCss('a{background:url(\n  "/a.png"\n)}', P), 'a{background:url(\n  "/p/a.png"\n)}')
  assert.equal(rewriteCss('a{background:URL(/a.png)}', P), 'a{background:URL(/p/a.png)}')
})

test('url(): query and fragment, an entity or escape in the path, several in one rule', () => {
  assert.equal(rewriteCss('a{background:url(/a.png?v=1&amp;w=2#f)}', P), 'a{background:url(/p/a.png?v=1&amp;w=2#f)}')
  assert.equal(rewriteCss('@font-face{src:url(/My\\ Font.woff2) format("woff2")}', P), '@font-face{src:url(/p/My\\ Font.woff2) format("woff2")}')
  assert.equal(rewriteCss('a{background:url(/a.png),\n url(/b.png)}', P), 'a{background:url(/p/a.png),\n url(/p/b.png)}')
})

test('src(): a string after src( is a URL', () => {
  assert.equal(rewriteCss('@font-face{src:src("/f.woff2")}', P), '@font-face{src:src("/p/f.woff2")}')
})

test('@import: a string, and url() either way', () => {
  assert.equal(rewriteCss('@import "/a.css";', P), '@import "/p/a.css";')
  assert.equal(rewriteCss("@import '/a.css' screen;", P), "@import '/p/a.css' screen;")
  assert.equal(rewriteCss('@import url(/a.css);', P), '@import url(/p/a.css);')
  assert.equal(rewriteCss('@import url("/a.css") layer(base);', P), '@import url("/p/a.css") layer(base);')
  assert.equal(rewriteCss('@IMPORT "/a.css";', P), '@IMPORT "/p/a.css";')
  assert.equal(rewriteCss('@import /* c */ "/a.css";', P), '@import /* c */ "/p/a.css";')
})

test('image-set(): strings directly inside it, and url() inside it', () => {
  assert.equal(rewriteCss('a{background:image-set("/a.png" 1x, "/b.png" 2x)}', P), 'a{background:image-set("/p/a.png" 1x, "/p/b.png" 2x)}')
  assert.equal(rewriteCss('a{background:-webkit-image-set("/a.png" 1x)}', P), 'a{background:-webkit-image-set("/p/a.png" 1x)}')
  assert.equal(rewriteCss('a{background:image-set(url(/a.png) 1x, url("/b.png") 2x)}', P), 'a{background:image-set(url(/p/a.png) 1x, url("/p/b.png") 2x)}')
  // A string inside another function inside image-set is not a URL.
  assert.equal(rewriteCss('a{background:image-set("/a.png" 1x type("/image/png"))}', P), 'a{background:image-set("/p/a.png" 1x type("/image/png"))}')
  assert.equal(rewriteCss('a{background:image-set(linear-gradient(red, "/x"))}', P), 'a{background:image-set(linear-gradient(red, "/x"))}')
})

test('left alone: @namespace, other strings, comments, fragments', () => {
  const same = [
    '@namespace url(/ns);',
    '@namespace svg url(/ns);',
    '@namespace "/ns";',
    'a::before{content:"/x"}',
    'a::before{content:"url(/x)"}',
    'a{font-family:"/x";quotes:"/" "/"}',
    '/* url(/in-comment) @import "/c.css" */a{color:red}',
    'a{fill:url(#grad);filter:url(#blur)}',
    'a{background:url(a.png),url(../b.png),url(./c.png)}',
    'a{background:url(https://cdn.example.com/a.png),url(//cdn.example.com/b.png),url(data:image/png;base64,AAAA)}',
    'a{background:url("//cdn.example.com/a.png")}',
    'a{content:"/";attr:attr(data-x)}',
    '@media (min-width:/**/10px){a{color:red}}',
    '',
  ]
  for (const css of same) assert.equal(rewriteCss(css, P), css, css)
})

test('@namespace ends at its semicolon: what follows is rewritten again', () => {
  assert.equal(rewriteCss('@namespace url(/ns);\na{background:url(/a.png)}', P), '@namespace url(/ns);\na{background:url(/p/a.png)}')
})

test('everything else in the stylesheet is kept, byte for byte', () => {
  const css = '\uFEFF/* header */\r\n@charset "utf-8";\r\n:root{--x:  1px }\r\na  >  b:not(.c)::after{content:"\\201C";margin:-.5em calc(1px+2px)}\r\n@media(min-width:1px){a{background:url( "/a.png" )}}\r\n/* url(/no) */\r\n'
  assert.equal(rewriteCss(css, P), css.replace('/a.png', '/p/a.png'))
})

test('relative output, from the directory of the stylesheet', () => {
  assert.equal(rewriteCss('a{background:url(/img/a.png)}', relativeMapper({ fromDir: 'assets/css' })), 'a{background:url(../../img/a.png)}')
  assert.equal(rewriteCss('a{background:url(/img/a.png)}', relativeMapper({ fromDir: '' })), 'a{background:url(./img/a.png)}')
  assert.equal(rewriteCss('a{background:url(https://example.com/a.png)}', relativeMapper({ fromDir: 'x', origin: 'https://example.com' })), 'a{background:url(../a.png)}')
})

test('unfinished input does not throw, and is not mangled', () => {
  for (const css of ['a{background:url(/a.png', 'a{content:"/a', '@import "/a.css', 'url(', '"', '/* open', '@import']) {
    assert.doesNotThrow(() => rewriteCss(css, P), css)
  }
  assert.equal(rewriteCss('a{background:url(/a.png', P), 'a{background:url(/a.png')
})
