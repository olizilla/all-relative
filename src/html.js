import { SAXParser } from 'parse5-sax-parser'
import { findCssUrls, rewriteCss } from './css.js'
import {
  LOADING_RELS, URL_ATTRIBUTES, isAbsolutePath, rewriteRefresh, rewriteSrcset, rewriteUrl, rewriteUrlList, shift,
} from './rules.js'

// New URLs are spliced in at parse5's source offsets, so nothing else in a page changes.

/**
 * Offsets are where the URL starts in the page's bytes.
 * @typedef {{ offset: number, kind: string, from: string, to: string }} Change kind: an attribute name, `srcset`, `css`, `refresh` or `noscript`
 * @typedef {{ offset: number, kind: string, url: string }} Ignored kind: a `<link>`'s `rel`, a `<meta>`'s `name` or `property` (else `meta`), `itemid` or `itemtype`
 */

/**
 * @typedef {object} Page
 * @property {Buffer} output
 * @property {Change[]} changed in page order
 * @property {Ignored[]} ignored absolute-path URLs left alone on purpose, such as a canonical `<link>`, in page order
 * @property {boolean} beforeBase a changed URL comes before the `<base href>`
 */

/**
 * The first `<base>` with an `href`, outside `<svg>` and `<template>`, as HTML reads it.
 * @typedef {object} Base
 * @property {string} href entity-decoded
 * @property {string} raw as written
 * @property {boolean} noscript in a `<noscript>`, so it counts only with JavaScript off
 */

/**
 * `at` is where the text being rewritten starts.
 * @typedef {object} Rules
 * @property {(kind: string, at: number) => import('./rules.js').MapUrl} map
 * @property {(at: number) => import('./rules.js').MapUrl} base for the `<base href>`
 * @property {(value: string, at: number, kind: string) => void} ignore
 */

/** @typedef {{ from: number, to: number, text: string }} Edit */

/** @typedef {{ base: (Base & { at: number }) | null }} Found */

const REWRITERS = { url: rewriteUrl, srcset: rewriteSrcset, list: rewriteUrlList }

/** @type {import('./rules.js').MapUrl} */
const NO_MAP = () => null

const byOffset = (a, b) => a.offset - b.offset

/**
 * Read as latin1, a byte to a character, so any ASCII-compatible page comes out byte for byte but for its URLs.
 * (Not `TextDecoder('latin1')`: that's windows-1252.)
 * @param {Uint8Array} bytes
 * @param {import('./rules.js').MapUrl} mapUrl
 * @param {import('./rules.js').MapUrl} [mapBase] for the `<base href>`, which resolves against the page; left alone by default
 * @returns {Promise<Page>}
 */
export async function rewriteHtml (bytes, mapUrl, mapBase = NO_MAP) {
  const input = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  /** @type {Found} */
  const found = { base: null }
  const seen = { changed: [], ignored: [] }
  const html = input.toString('latin1')
  const edits = await findEdits(html, makeRules(mapUrl, mapBase, seen), found)
  const output = edits.length ? Buffer.from(splice(html, edits), 'latin1') : input
  const beforeBase = found.base !== null && edits.some(edit => edit.from < found.base.at)
  return { output, changed: seen.changed.sort(byOffset), ignored: seen.ignored.sort(byOffset), beforeBase }
}

const UTF8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })

/**
 * Reads the page as UTF-8, for the `href` to be a URL, or as latin1 if it isn't UTF-8.
 * @param {Uint8Array} bytes
 * @returns {Promise<Base | null>}
 */
export async function findBase (bytes) {
  const input = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const latin1 = input.toString('latin1')
  if (!/<base[\s/>]/i.test(latin1)) return null
  let html
  try {
    html = UTF8.decode(input)
  } catch {
    html = latin1
  }
  /** @type {Found} */
  const found = { base: null }
  await findEdits(html, makeRules(NO_MAP, NO_MAP, { changed: [], ignored: [] }), found)
  if (!found.base) return null
  const { href, raw, noscript } = found.base
  return { href, raw, noscript }
}

/**
 * @param {import('./rules.js').MapUrl} mapUrl
 * @param {import('./rules.js').MapUrl} mapBase
 * @param {{ changed: Change[], ignored: Ignored[] }} seen
 * @returns {Rules}
 */
function makeRules (mapUrl, mapBase, seen) {
  const noted = (map, kind, at) => (url, from) => {
    const mapped = map(url, at + from)
    if (mapped != null && mapped !== url) seen.changed.push({ offset: at + from, kind, from: url, to: mapped })
    return mapped
  }
  return {
    map: (kind, at) => noted(mapUrl, kind, at),
    base: at => noted(mapBase, 'href', at),
    ignore (value, at, kind) {
      // Trimmed as a rewrite would be, and left as it is.
      rewriteUrl(value, (url, from) => {
        if (isAbsolutePath(url)) seen.ignored.push({ offset: at + from, kind, url })
        return null
      })
    },
  }
}

/**
 * For a page or a `<noscript>`'s content. Sets `found.base`, with where its tag starts.
 * @param {string} html
 * @param {Rules} rules
 * @param {Found} found
 * @returns {Promise<Edit[]>}
 */
async function findEdits (html, rules, found) {
  const edits = []
  const noscripts = [] // read as markup after this pass
  let svg = 0 // open `<svg>`s
  let templates = 0 // open `<template>`s outside SVG: their content isn't in the page
  let text = null // the open `<style>` or `<noscript>`

  // In SVG a `<style>` isn't raw text, so the next tag of any kind ends it.
  const endText = (to) => {
    if (!text) return
    const { kind, from } = text
    text = null
    const before = html.slice(from, to)
    if (kind === 'noscript') return noscripts.push({ from, html: before })
    const after = rewriteCss(before, rules.map('css', from))
    if (after !== before) edits.push({ from, to, text: after })
  }

  await parse(html, {
    startTag (tag) {
      const location = tag.sourceCodeLocation
      endText(location.startOffset)
      const name = tag.tagName.toLowerCase()
      if (name === 'svg' && !tag.selfClosing) svg++
      const inSvg = svg > 0 || name === 'svg'
      // parse5 decodes values and renames some SVG attributes; `location.attrs` keeps the names as written, lower-cased.
      const decoded = attribute => tag.attrs.find(attr => attr.name === attribute)?.value ?? null
      const at = location.attrs ?? {}
      const isBase = name === 'base' && 'href' in at && !inSvg && templates === 0 && !found.base
      if (name === 'template' && !inSvg) templates++

      for (const [attribute, { startOffset, endOffset }] of Object.entries(at)) {
        const raw = html.slice(startOffset, endOffset)
        const value = valueIn(raw)
        if (isBase && attribute === 'href') found.base = { at: location.startOffset, href: decoded('href'), raw: value ? raw.slice(value.from, value.to) : '', noscript: false }
        if (!value) continue
        const before = raw.slice(value.from, value.to)
        const offset = startOffset + value.from
        const after = isBase && attribute === 'href' ? rewriteUrl(before, rules.base(offset)) : rewriteAttribute(name, attribute, before, offset, decoded, inSvg, rules)
        if (after !== before) edits.push({ from: offset, to: startOffset + value.to, text: quote(after, value.quote) })
      }

      // A self-closing tag in SVG has no content. In HTML the slash means nothing.
      if (tag.selfClosing && svg > 0) return
      const from = location.endOffset
      if (name === 'style') text = { kind: 'style', from }
      else if (name === 'noscript') text = { kind: 'noscript', from }
    },
    endTag (tag) {
      endText(tag.sourceCodeLocation.startOffset)
      const name = tag.tagName.toLowerCase()
      if (name === 'svg' && svg > 0) svg--
      if (name === 'template' && svg === 0 && templates > 0) templates--
    },
  })
  endText(html.length)

  // Without JavaScript, `<noscript>` is markup. A base in there is left alone, and noted if it comes first.
  for (const noscript of noscripts) {
    /** @type {Rules} */
    const inside = {
      map: (_, at) => rules.map('noscript', noscript.from + at),
      base: () => NO_MAP,
      ignore: (value, at, kind) => rules.ignore(value, noscript.from + at, kind),
    }
    const within = { base: null }
    for (const edit of await findEdits(noscript.html, inside, within)) {
      edits.push({ ...edit, from: noscript.from + edit.from, to: noscript.from + edit.to })
    }
    const at = noscript.from + (within.base?.at ?? Infinity)
    if (at < (found.base?.at ?? Infinity)) found.base = { ...within.base, at, noscript: true }
  }
  return edits
}

function parse (html, handlers) {
  return new Promise((resolve, reject) => {
    const sax = new SAXParser({ sourceCodeLocationInfo: true })
    for (const [event, handler] of Object.entries(handlers)) sax.on(event, handler)
    sax.on('finish', resolve)
    sax.on('error', reject)
    sax.end(html)
  })
}

/** The edits mustn't overlap. */
function splice (html, edits) {
  edits.sort((a, b) => a.from - b.from)
  let out = ''
  let at = 0
  for (const { from, to, text } of edits) {
    out += html.slice(at, from) + text
    at = to
  }
  return out + html.slice(at)
}

const SPACE = ' \t\n\f\r'

/**
 * Where the value is in `name="value"`, and its quote, or null. A name can start with `=` but hold no other.
 * @param {string} raw
 */
function valueIn (raw) {
  const equals = raw.indexOf('=', 1)
  if (equals < 0) return null
  let from = equals + 1
  while (from < raw.length && SPACE.includes(raw[from])) from++
  const mark = raw[from]
  if (mark === '"' || mark === "'") return { from: from + 1, to: raw.length - 1, quote: mark }
  return { from, to: raw.length, quote: '' }
}

/** Escapes a value for the quotes it had: `mapUrl` could bring in a quote, or a space a bare value can't hold. */
function quote (value, mark) {
  if (mark) return value.replaceAll(mark, mark === '"' ? '&quot;' : '&#39;')
  return value === '' || /[\s"'=<>`]/.test(value) ? `"${value.replaceAll('"', '&quot;')}"` : value
}

const QUOTE_ENTITY = '&(?:quot|apos|#0*(?:34|39)|#x0*(?:22|27));'

// Browsers decode entities before reading the CSS, so `url(&quot;/a.png&quot;)` is a quoted URL.
function rewriteStyleAttribute (value, mapUrl) {
  if (!new RegExp(QUOTE_ENTITY, 'i').test(value)) return rewriteCss(value, mapUrl)
  let text = ''
  const at = [] // where each decoded character starts in `value`
  let last = 0
  for (const match of value.matchAll(new RegExp(QUOTE_ENTITY, 'gi'))) {
    for (let i = last; i < match.index; i++) at.push(i)
    at.push(match.index)
    text += value.slice(last, match.index) + (/quot|#0*34|#x0*22/i.test(match[0]) ? '"' : "'")
    last = match.index + match[0].length
  }
  for (let i = last; i < value.length; i++) at.push(i)
  at.push(value.length)
  text += value.slice(last)

  let out = ''
  let done = 0
  for (const { from, to } of findCssUrls(text)) {
    const url = text.slice(from, to)
    if (value.slice(at[from], at[to]) !== url) continue
    const next = rewriteUrl(url, shift(mapUrl, at[from]))
    if (next === url) continue
    out += value.slice(done, at[from]) + next
    done = at[to]
  }
  return done ? out + value.slice(done) : value
}

function relTokens (rel) {
  return (rel ?? '').toLowerCase().split(/\s+/)
}

function kindOf ({ attribute, type }) {
  return type === 'srcset' ? 'srcset' : attribute
}

function rewriteRow (row, value, at, rules) {
  return REWRITERS[row.type ?? 'url'](value, rules.map(kindOf(row), at))
}

function rewriteLink (rel, href, at, rules) {
  const tokens = relTokens(rel).filter(Boolean)
  if (tokens.some(token => LOADING_RELS.has(token))) return rewriteUrl(href, rules.map('href', at))
  return ignore(href, at, tokens.join(' ') || 'link', rules)
}

function rewriteMeta (attr, content, at, rules) {
  if (attr('http-equiv')?.trim().toLowerCase() === 'refresh') return rewriteRefresh(content, rules.map('refresh', at))
  const kind = [attr('name'), attr('property')].map(name => name?.trim()).find(Boolean) ?? 'meta'
  return ignore(content, at, kind, rules)
}

function ignore (value, at, kind, rules) {
  rules.ignore(value, at, kind)
  return value
}

const ROWS = new Map()
const SVG_ROWS = new Map()
for (const row of URL_ATTRIBUTES) {
  if (row.tags) for (const tag of row.tags) ROWS.set(`${tag} ${row.attribute}`, row)
  else SVG_ROWS.set(row.attribute, row)
}

/**
 * `<a>`, `<area>` and `<link>` keep their own `href` rule even in SVG, so no URL is rewritten twice.
 * @param {string} tag
 * @param {string} name
 * @param {string} value as written
 * @param {number} at where the value starts
 * @param {(name: string) => string | null} attr another attribute's decoded value
 * @param {boolean} inSvg
 * @param {Rules} rules
 */
function rewriteAttribute (tag, name, value, at, attr, inSvg, rules) {
  if (name === 'style') return rewriteStyleAttribute(value, rules.map('css', at))
  if (name === 'itemid' || name === 'itemtype') return ignore(value, at, name, rules)
  if (tag === 'link' && name === 'href') return rewriteLink(attr('rel'), value, at, rules)
  if (tag === 'meta' && name === 'content') return rewriteMeta(attr, value, at, rules)
  const row = ROWS.get(`${tag} ${name}`) ?? (inSvg ? SVG_ROWS.get(name) : undefined)
  return row ? rewriteRow(row, value, at, rules) : value
}
