import { isUtf8 } from 'node:buffer'
import { readFile, readdir, writeFile } from 'node:fs/promises'
import { extname, join, matchesGlob, resolve } from 'node:path'
import { rewriteCss } from './css.js'
import { findBase, rewriteHtml } from './html.js'
import { relativeMapper, resolveBase, siteOrigin } from './rules.js'

/**
 * @typedef {object} AllRelativeOptions
 * @property {string} dir the built site, whose root is `/`
 * @property {string} [origin] URLs on the site's own origin are made relative too
 * @property {string} [base] the path the site is served under, such as `/docs/`; URLs outside it are left alone
 * @property {string | string[]} [ignore] globs, relative to `dir`, of files to leave alone
 * @property {boolean} [dryRun] report, but write nothing
 */

/**
 * `offset` is the byte offset where the URL starts in the file, and `line` is 1-based.
 * URLs are as written: UTF-8, or a byte to a character in a file that isn't UTF-8.
 * @typedef {{ line: number, offset: number, kind: string, from: string, to: string }} Change kind: an attribute name, `srcset`, `css`, `refresh` or `noscript`
 * @typedef {{ line: number, offset: number, kind: string, url: string }} Ignored kind: a `<link>`'s `rel`, a `<meta>`'s `name` or `property` (else `meta`), `itemid` or `itemtype`
 */

/**
 * @typedef {object} Report
 * @property {string} dir absolute
 * @property {boolean} dryRun
 * @property {{ file: string, changed: Change[], ignored: Ignored[] }[]} files every file looked at; `ignored` is absolute-path URLs left alone on purpose, such as a canonical `<link>`
 * @property {{ file: string, reason: string }[]} skipped files left alone on purpose
 * @property {{ file: string, message: string }[]} errors
 * @property {{ files: number, changed: number, ignored: number, skipped: number, errors: number }} totals `files` counts those looked at, skipped and errored
 */

const SKIPPED_DIRECTORIES = new Set(['.git', 'node_modules'])

/**
 * Rewrites `.html`, `.htm` and `.css` files in place. Rejects only for bad options or an unlistable site;
 * a file that fails goes in `report.errors`.
 * @param {AllRelativeOptions} options
 * @returns {Promise<Report>}
 */
export async function allRelative ({ dir, origin, base, ignore = [], dryRun = false }) {
  if (typeof dir !== 'string' || dir === '') throw new TypeError('dir should be the directory of the built site')
  const root = resolve(dir)
  const site = origin === undefined ? undefined : siteOrigin(origin)
  const globs = [ignore].flat()
  const files = await listFiles(root)

  const report = { dir: root, dryRun, files: [], skipped: [], errors: [] }
  const skip = (file, reason) => report.skipped.push({ file, reason })
  const matchesIgnore = file => globs.some(glob => matchesGlob(file, glob))
  // Listed once written, so a file that fails to write is only an error.
  const settle = async (file, before, after, changed, ignored = []) => {
    if (!dryRun && !before.equals(after)) await writeFile(join(root, file), after)
    const line = lineOf(before)
    const text = isUtf8(before) ? url => Buffer.from(url, 'latin1').toString('utf8') : url => url
    report.files.push({
      file,
      changed: changed.map(({ offset, kind, from, to }) => ({ line: line(offset), offset, kind, from: text(from), to: text(to) })),
      ignored: ignored.map(({ offset, kind, url }) => ({ line: line(offset), offset, kind, url: text(url) })),
    })
  }
  const attempt = async (file, work) => {
    try {
      await work()
    } catch (error) {
      report.errors.push({ file, message: error.message })
    }
  }

  for (const file of files) {
    const extension = extname(file).toLowerCase()
    if (extension !== '.html' && extension !== '.htm') continue
    if (matchesIgnore(file)) {
      skip(file, 'matches --ignore')
    } else {
      await attempt(file, async () => {
        const bytes = await readFile(join(root, file))
        const fromDir = directoryOf(file)
        const fromPage = relativeMapper({ fromDir, origin: site, base })
        let mapUrl = fromPage
        const found = await findBase(bytes)
        if (found) {
          if (found.noscript) return skip(file, 'its <base href> is in a <noscript>')
          const target = resolveBase(found, { fromDir, origin: site, base })
          if ('reason' in target) return skip(file, target.reason)
          mapUrl = relativeMapper({ fromDir: target.dir, origin: site, base })
        }
        // The page's URLs are made relative to its base, and the base to the page.
        const page = await rewriteHtml(bytes, mapUrl, fromPage)
        if (page.beforeBase) return skip(file, 'a URL to rewrite comes before its <base href>')
        await settle(file, bytes, page.output, page.changed, page.ignored)
      })
    }
  }

  for (const file of files) {
    if (extname(file).toLowerCase() !== '.css') continue
    if (matchesIgnore(file)) {
      skip(file, 'matches --ignore')
      continue
    }
    await attempt(file, async () => {
      // Byte for byte, as pages are.
      const bytes = await readFile(join(root, file))
      const changed = []
      const mapUrl = relativeMapper({ fromDir: directoryOf(file), origin: site, base })
      const output = rewriteCss(bytes.toString('latin1'), (url, offset) => {
        const mapped = mapUrl(url)
        if (mapped != null && mapped !== url) changed.push({ offset, kind: 'css', from: url, to: mapped })
        return mapped
      })
      await settle(file, bytes, Buffer.from(output, 'latin1'), changed)
    })
  }

  report.files.sort((a, b) => a.file < b.file ? -1 : 1)
  report.skipped.sort((a, b) => a.file < b.file ? -1 : 1)
  report.errors.sort((a, b) => a.file < b.file ? -1 : 1)
  const sum = key => report.files.reduce((n, file) => n + file[key].length, 0)
  /** @type {Report} */
  return {
    ...report,
    totals: {
      files: report.files.length + report.skipped.length + report.errors.length,
      changed: sum('changed'),
      ignored: sum('ignored'),
      skipped: report.skipped.length,
      errors: report.errors.length,
    },
  }
}

// Sorted, relative to `root`, with `/` separators.
async function listFiles (root, prefix = '') {
  const files = []
  const entries = await readdir(join(root, prefix), { withFileTypes: true })
  entries.sort((a, b) => a.name < b.name ? -1 : 1)
  for (const entry of entries) {
    if (entry.isDirectory()) {
      if (!SKIPPED_DIRECTORIES.has(entry.name)) files.push(...await listFiles(root, `${prefix}${entry.name}/`))
    } else if (entry.isFile()) {
      files.push(prefix + entry.name)
    }
  }
  return files
}

function directoryOf (file) {
  return file.slice(0, Math.max(0, file.lastIndexOf('/')))
}

// The 1-based line of a byte offset.
function lineOf (bytes) {
  const starts = [0]
  for (let i = bytes.indexOf(10); i !== -1; i = bytes.indexOf(10, i + 1)) starts.push(i + 1)
  return (offset) => {
    let low = 0
    let high = starts.length
    while (high - low > 1) {
      const mid = (low + high) >> 1
      if (starts[mid] <= offset) low = mid
      else high = mid
    }
    return low + 1
  }
}
