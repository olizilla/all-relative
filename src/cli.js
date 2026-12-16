#!/usr/bin/env node
import { parseArgs } from 'node:util'
import { allRelative } from './index.js'
import { jsonLines, summarize, wantsColor } from './report.js'
import { siteOrigin } from './rules.js'

const USAGE = `usage: all-relative <dir> [options]

Makes the absolute-path URLs in a built static site relative, in place.
dir is the site's output directory, such as dist.

  --origin <url>   also make absolute and scheme-relative URLs on this origin relative, such as https://example.com
  --base <path>    the URL path the site is served under, such as /docs/ (default /)
  --ignore <glob>  leave the files that match this glob (relative to dir) as they are, such as 404.html; repeatable
  --dry-run        change nothing, and say what would change
  --json           print one JSON object per line
  -h, --help       print this
`

class UsageError extends Error {}

function origin (value) {
  if (value === undefined) return undefined
  try {
    return siteOrigin(value)
  } catch (e) {
    throw new UsageError(`--${e.message}`)
  }
}

async function main (argv) {
  let parsed
  try {
    parsed = parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
        origin: { type: 'string' },
        base: { type: 'string' },
        ignore: { type: 'string', multiple: true },
        'dry-run': { type: 'boolean' },
        json: { type: 'boolean' },
        help: { type: 'boolean', short: 'h' },
      },
    })
  } catch (e) {
    throw new UsageError(e.message)
  }
  const { positionals, values } = parsed
  if (values.help) {
    console.log(USAGE)
    return 0
  }
  if (positionals.length === 0) throw new UsageError('give the directory of the built site, such as dist')
  if (positionals.length > 1) throw new UsageError(`expected one directory, and got ${positionals.length}`)

  const report = await allRelative({
    dir: positionals[0],
    origin: origin(values.origin),
    base: values.base,
    ignore: values.ignore,
    dryRun: values['dry-run'],
  })
  console.log(values.json ? jsonLines(report) : summarize(report, { color: wantsColor(process.stdout) }))
  return report.errors.length ? 1 : 0
}

process.exitCode = await main(process.argv.slice(2)).catch((e) => {
  if (e instanceof UsageError) {
    console.error(`all-relative: ${e.message}\n\n${USAGE}`)
    return 2
  }
  console.error(`all-relative: ${e.message}`)
  return 1
})
