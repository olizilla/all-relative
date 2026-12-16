// The CLI's output for an `allRelative` report: text, with counts first, in columns, then the path; or JSON lines.
import { styleText } from 'node:util'

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`

/**
 * One row per file, in path order, then the totals.
 * @param {import('./index.js').Report} report
 * @param {{ color?: boolean }} [options]
 */
export function summarize (report, { color = false } = {}) {
  const { files, skipped, errors, totals, dryRun } = report
  const { changed, ignored } = totals
  const paint = (format, text) => color ? styleText(format, text) : text
  const rows = [
    ...files.map(f => ({ file: f.file, changed: f.changed.length, ignored: f.ignored.length })),
    ...skipped.map(s => ({ file: s.file, note: paint('yellow', `skipped: ${s.reason}`) })),
    ...errors.map(e => ({ file: e.file, note: paint('red', `error: ${e.message}`) })),
  ].sort((a, b) => a.file < b.file ? -1 : a.file > b.file ? 1 : 0)
  const width = Math.max(String(changed).length, String(ignored).length, 7)
  const cell = (n, active) => {
    const text = String(n ?? '-').padStart(width)
    if (n == null || n === 0) return paint('dim', text)
    return active ? paint('green', text) : text
  }
  const lines = [paint('dim', `${'changed'.padStart(width)} ${'ignored'.padStart(width)}  file`)]
  for (const row of rows) {
    lines.push(`${cell(row.changed, true)} ${cell(row.ignored)}  ${row.file}${row.note ? `  ${row.note}` : ''}`)
  }
  const tail = ['Total: ' + plural(totals.files, 'file'), errors.length && paint('red', plural(errors.length, 'error')), dryRun && 'dry run, nothing written'].filter(Boolean).join(', ')
  lines.push(`${cell(changed, true)} ${cell(ignored)}  ${tail}`)
  return lines.join('\n')
}

/**
 * One JSON object per line, in path order: each changed URL, ignored URL, skipped file and error, then the totals.
 * @param {import('./index.js').Report} report
 */
export function jsonLines (report) {
  const { dir, dryRun, files, skipped, errors, totals } = report
  const rows = [
    ...files.map(({ file, changed, ignored }) => [file, [
      ...changed.map(change => ({ file, ...change })),
      ...ignored.map(({ url, ...where }) => ({ file, ...where, ignored: url })),
    ]]),
    ...skipped.map(({ file, reason }) => [file, [{ file, skipped: reason }]]),
    ...errors.map(({ file, message }) => [file, [{ file, error: message }]]),
  ].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
  const lines = [...rows.flatMap(([, entries]) => entries), { totals: { dir, dryRun, ...totals } }]
  return lines.map(line => JSON.stringify(line)).join('\n')
}

/**
 * Colour for a terminal, unless `NO_COLOR` is set; `FORCE_COLOR` forces it.
 * @param {NodeJS.WriteStream} stream
 */
export function wantsColor (stream, env = process.env) {
  if (env.FORCE_COLOR !== undefined && env.FORCE_COLOR !== '0') return true
  if (env.NO_COLOR) return false
  return Boolean(stream.isTTY)
}
