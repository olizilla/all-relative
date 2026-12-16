import { TokenType, tokenize } from '@csstools/css-tokenizer'
import { rewriteUrl, shift } from './rules.js'

const IMAGE_SETS = new Set(['image-set', '-webkit-image-set'])
const OPENERS = new Set([TokenType.Function, TokenType.OpenParen, TokenType.OpenSquare, TokenType.OpenCurly])
const CLOSERS = new Set([TokenType.CloseParen, TokenType.CloseSquare, TokenType.CloseCurly])

/**
 * Splices the new URLs in at the tokens' offsets, so nothing else changes.
 * @param {string} css
 * @param {import('./rules.js').MapUrl} mapUrl
 */
export function rewriteCss (css, mapUrl) {
  let out = ''
  let at = 0
  for (const { from, to } of findCssUrls(css)) {
    const url = css.slice(from, to)
    const next = rewriteUrl(url, shift(mapUrl, from))
    if (next === url) continue
    out += css.slice(at, from) + next
    at = to
  }
  return at ? out + css.slice(at) : css
}

/**
 * In `url()`, `src()`, `@import` and directly in `image-set()`. Not `@namespace`: its URL is a name, not fetched.
 * @param {string} css
 * @returns {{ from: number, to: number }[]}
 */
export function findCssUrls (css) {
  const found = []
  const open = [] // enclosing function names ('' for blocks), innermost last
  let stringIsUrl = false // after `url(`, `src(` or `@import`
  let namespace = false

  for (const [type, raw, start] of tokenize({ css })) {
    if (type === TokenType.Whitespace || type === TokenType.Comment) continue
    const isUrlString = type === TokenType.String && (stringIsUrl || IMAGE_SETS.has(open.at(-1)))
    stringIsUrl = false

    if (type === TokenType.URL && raw.endsWith(')') && !namespace) {
      found.push({ from: start + 4, to: start + raw.length - 1 })
    } else if (isUrlString && !namespace && raw.length >= 2 && raw.at(-1) === raw[0]) {
      found.push({ from: start + 1, to: start + raw.length - 1 })
    } else if (type === TokenType.Function) {
      const name = raw.slice(0, -1).toLowerCase()
      stringIsUrl = name === 'url' || name === 'src'
    } else if (type === TokenType.AtKeyword) {
      const name = raw.slice(1).toLowerCase()
      stringIsUrl = name === 'import'
      if (name === 'namespace') namespace = true
    } else if (type === TokenType.Semicolon) {
      namespace = false
    }

    if (OPENERS.has(type)) open.push(type === TokenType.Function ? raw.slice(0, -1).toLowerCase() : '')
    else if (CLOSERS.has(type)) open.pop()
  }
  return found
}
