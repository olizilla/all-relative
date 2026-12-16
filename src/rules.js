// Where URLs are in a page, and how to rewrite them in an attribute value.

/**
 * Takes a trimmed URL, and where it starts in the text being rewritten, and returns its replacement, or null to leave it.
 * @typedef {(url: string, at: number) => string | null} MapUrl
 */

/**
 * @typedef {object} UrlAttribute
 * @property {string[]} [tags]
 * @property {boolean} [svg] any element in an `<svg>`
 * @property {string} attribute
 * @property {'url' | 'srcset' | 'list'} [type] default `url`; `list` is space-separated
 */

/**
 * `<link href>` and `<meta content>` depend on other attributes, so they have their own rules.
 * @type {UrlAttribute[]}
 */
export const URL_ATTRIBUTES = [
  { tags: ['a', 'area'], attribute: 'href' },
  { svg: true, attribute: 'href' },
  { svg: true, attribute: 'xlink:href' },
  { tags: ['img', 'script', 'iframe', 'embed', 'audio', 'video', 'source', 'track', 'input'], attribute: 'src' },
  { tags: ['img', 'source'], attribute: 'srcset', type: 'srcset' },
  { tags: ['link'], attribute: 'imagesrcset', type: 'srcset' },
  { tags: ['video'], attribute: 'poster' },
  { tags: ['form'], attribute: 'action' },
  { tags: ['button', 'input'], attribute: 'formaction' },
  { tags: ['object'], attribute: 'data' },
  { tags: ['blockquote', 'q', 'del', 'ins'], attribute: 'cite' },
  { tags: ['body', 'table', 'thead', 'tbody', 'tfoot', 'tr', 'td', 'th'], attribute: 'background' },
  { tags: ['a', 'area'], attribute: 'ping', type: 'list' },
]

/** `<link>` rels whose `href` the page loads; others, such as canonical, are left alone. */
export const LOADING_RELS = new Set([
  'stylesheet', 'icon', 'apple-touch-icon', 'apple-touch-icon-precomposed', 'mask-icon',
  'manifest', 'preload', 'modulepreload', 'prefetch',
])

/**
 * Not `//host` or `/\host`, which browsers read as a host, nor `/<tab>/host`: URL parsing drops tabs and newlines.
 * @param {string} url trimmed
 */
export function isAbsolutePath (url) {
  return /^\/(?![/\\\t\n\r])/.test(url)
}

/**
 * Paths under `/.well-known/` belong to the origin (RFC 8615), so they're never made relative.
 * @param {string} path an absolute-path URL
 */
export function isWellKnown (path) {
  return /^\/\.well-known(?:[/?#]|$)/.test(path)
}

/**
 * Makes absolute-path URLs, and with `origin` URLs on that origin, relative to `fromDir`.
 * Only the front changes: in `blog/post`, `/a?x#y` becomes `../../a?x#y`; at the root, `./a?x#y`.
 * @param {object} options
 * @param {string} [options.fromDir] from the site root, such as `blog/post`, or '' for the root
 * @param {string} [options.origin] such as `https://example.com`
 * @param {string} [options.base] the path the site is served under, such as `/docs/`; URLs outside it are left alone
 * @returns {MapUrl}
 */
export function relativeMapper ({ fromDir = '', origin, base } = {}) {
  const depth = fromDir.split('/').filter(part => part && part !== '.').length
  const up = depth === 0 ? './' : '../'.repeat(depth)
  const site = origin ? new URL(origin).origin : ''
  // `//example.com`, for scheme-relative URLs.
  const host = site.slice(site.indexOf('//'))
  const onSite = prefix => url => url.length >= prefix.length && url.slice(0, prefix.length).toLowerCase() === prefix
  const absolute = onSite(site)
  const schemeRelative = onSite(host)
  const prefix = basePrefix(base)
  // `/docs/a/b` is `a/b`; null outside `base`.
  const fromRoot = (path) => {
    if (isWellKnown(path) || !path.startsWith(prefix)) return null
    const rest = path.slice(prefix.length)
    if (rest === '' || rest[0] === '?' || rest[0] === '#') return rest
    return rest[0] === '/' ? rest.slice(1) : null
  }
  return (url) => {
    let path = url
    if (!isAbsolutePath(url)) {
      if (!site) return null
      const rest = absolute(url) ? url.slice(site.length) : schemeRelative(url) ? url.slice(host.length) : null
      if (rest === null) return null
      path = rest === '' || rest[0] === '?' || rest[0] === '#' ? `/${rest}` : rest
      if (!isAbsolutePath(path)) return null
    }
    const rest = fromRoot(path)
    return rest === null ? null : up + rest
  }
}

/**
 * `''` for `/`, and `/docs` for `/docs/`, `/docs` or `docs`.
 * @param {string} [base]
 */
export function basePrefix (base = '/') {
  const path = `/${base}`.replace(/^\/+/, '/').replace(/\/+$/, '')
  return path === '/' ? '' : path
}

/**
 * The directory, from the site root, that a page's `<base href>` points to, or why to leave the page alone.
 * The base must land inside the site and still work when the site is served under another path.
 * @param {{ href: string, raw: string }} found entity-decoded, and as written
 * @param {object} options
 * @param {string} [options.fromDir] the page's directory
 * @param {string} [options.origin]
 * @param {string} [options.base]
 * @returns {{ dir: string } | { reason: string }}
 */
export function resolveBase ({ href, raw }, { fromDir = '', origin, base } = {}) {
  const mapUrl = relativeMapper({ fromDir, origin, base })
  const url = trim(href)
  const mapped = mapUrl(url)
  if (mapped === null && !isPathRelative(url)) {
    if (!isAbsolutePath(url)) return { reason: "its <base href> isn't relative or on --origin" }
    return { reason: isWellKnown(url) ? 'its <base href> is a well-known URI' : 'its <base href> is outside --base' }
  }
  // The raw href is what gets rewritten, so it must map as the decoded one does: `&#47;a` doesn't.
  if (mapped !== null && mapUrl(trim(raw)) === null) return { reason: 'its <base href> is written with character references' }

  const site = origin ? new URL(origin).origin : 'https://site.invalid'
  const root = new URL(`${basePrefix(base)}/`, site).pathname
  const dir = fromDir.split('/').filter(Boolean).map(encodeURIComponent).map(part => `${part}/`).join('')
  let at, moved
  try {
    at = new URL(url, new URL(`${root}${dir}`, site))
    moved = new URL(mapped ?? url, new URL(`${MOUNT}${root}${dir}`, site))
  } catch {
    return { reason: "its <base href> isn't a URL" }
  }
  const path = at.pathname
  if (at.origin !== site) return { reason: "its <base href> isn't relative or on --origin" }
  if (!path.startsWith(root)) return { reason: 'its <base href> is outside --base' }
  if (moved.pathname !== MOUNT + path) return { reason: 'its <base href> is above the site root' }
  if (isWellKnown(path)) return { reason: 'its <base href> is a well-known URI' }
  // `relativeMapper` counts a directory's parts, and an empty one would be lost.
  if (path.includes('//')) return { reason: 'its <base href> has an empty path segment' }
  return { dir: path.slice(root.length, path.lastIndexOf('/')) }
}

// Any path will do: it checks that a base moves with the site.
const MOUNT = '/mount'

// As `rewriteUrl` trims.
function trim (url) {
  return url.replace(/^[ \t\n\f\r]+|[ \t\n\f\r]+$/g, '')
}

/**
 * No scheme or leading slash, as URL parsing reads it: without tabs, newlines or leading spaces and controls, and `\` as `/`.
 * @param {string} url
 */
function isPathRelative (url) {
  const parsed = url.replace(/[\t\n\r]/g, '').replace(/^[\0-\x20]+/, '')
  return !/^(?:[a-z][a-z\d+.-]*:|[/\\])/i.test(parsed)
}

/**
 * @param {string} origin such as `https://example.com/`
 * @returns {string} such as `https://example.com`
 * @throws {TypeError} if it isn't an `http(s)` URL
 */
export function siteOrigin (origin) {
  let url
  try {
    url = new URL(origin)
  } catch {}
  if (!url || (url.protocol !== 'https:' && url.protocol !== 'http:')) {
    throw new TypeError(`origin should be a URL like https://example.com, not "${origin}"`)
  }
  return url.origin
}

const SPACE = ' \t\n\f\r'

/**
 * The whitespace around it, which URL parsing ignores, is kept and not passed to `mapUrl`.
 * @param {string} url
 * @param {MapUrl} mapUrl
 */
export function rewriteUrl (url, mapUrl) {
  let start = 0
  let end = url.length
  while (start < end && SPACE.includes(url[start])) start++
  while (end > start && SPACE.includes(url[end - 1])) end--
  if (start === end) return url
  const mapped = mapUrl(url.slice(start, end), start)
  return mapped == null ? url : url.slice(0, start) + mapped + url.slice(end)
}

/**
 * For a URL in text that starts `by` characters in.
 * @param {MapUrl} mapUrl
 * @param {number} by
 * @returns {MapUrl}
 */
export function shift (mapUrl, by) {
  return (url, at) => mapUrl(url, by + at)
}

/**
 * As HTML parses it: a URL runs to whitespace, so may hold commas; trailing commas end the candidate,
 * and otherwise its descriptor runs to the next comma outside parentheses.
 * @param {string} srcset
 * @param {MapUrl} mapUrl
 */
export function rewriteSrcset (srcset, mapUrl) {
  let out = ''
  let i = 0
  while (i < srcset.length) {
    let start = i
    while (i < srcset.length && /[\s,]/.test(srcset[i])) i++
    out += srcset.slice(start, i)
    if (i >= srcset.length) break

    start = i
    while (i < srcset.length && !/\s/.test(srcset[i])) i++
    let url = srcset.slice(start, i)
    const commas = /,+$/.exec(url)?.[0] ?? ''
    url = url.slice(0, url.length - commas.length)
    out += rewriteUrl(url, shift(mapUrl, start)) + commas
    if (commas) continue

    start = i
    let depth = 0
    while (i < srcset.length && !(srcset[i] === ',' && depth === 0)) {
      if (srcset[i] === '(') depth++
      else if (srcset[i] === ')' && depth > 0) depth--
      i++
    }
    out += srcset.slice(start, i)
  }
  return out
}

/**
 * @param {string} list
 * @param {MapUrl} mapUrl
 */
export function rewriteUrlList (list, mapUrl) {
  return list.replace(/\S+/g, (url, at) => rewriteUrl(url, shift(mapUrl, at)))
}

const REFRESH = /^(\s*\d+(?:\.\d*)?\s*[;,]\s*(?:url\s*=\s*)?['"]?)([^'"]*)(['"]?\s*)$/i

/**
 * For `<meta http-equiv="refresh" content="0; url=/next">`; any other content is returned as it was.
 * @param {string} content
 * @param {MapUrl} mapUrl
 */
export function rewriteRefresh (content, mapUrl) {
  const match = REFRESH.exec(content)
  return match ? match[1] + rewriteUrl(match[2], shift(mapUrl, match[1].length)) + match[3] : content
}
