import { execFile } from 'node:child_process'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { rewriteHtml as rewriteBytes } from '../src/html.js'
import { isAbsolutePath, isWellKnown } from '../src/rules.js'

/** `/a` becomes `<prefix>/a`. */
export function prefixMapper (prefix) {
  const head = prefix.replace(/\/+$/, '')
  return url => isAbsolutePath(url) && !isWellKnown(url) ? head + url : null
}

export const CLI = fileURLToPath(new URL('../src/cli.js', import.meta.url))

const dirs = []

/** Removed by `cleanup`. */
export async function tmp (label = 'x') {
  const dir = await mkdtemp(join(tmpdir(), `all-relative-${label}-`))
  dirs.push(dir)
  return dir
}

export async function cleanup () {
  await Promise.all(dirs.splice(0).map(dir => rm(dir, { recursive: true, force: true })))
}

/** Writes `{ 'a/b.html': '...' }` into a new temp directory. */
export async function makeSite (tree) {
  const dir = await tmp('site')
  await writeTree(dir, tree)
  return dir
}

export async function writeTree (dir, tree) {
  for (const [path, content] of Object.entries(tree)) {
    await mkdir(join(dir, dirname(path)), { recursive: true })
    await writeFile(join(dir, path), content)
  }
}

export async function readTree (dir, paths) {
  return Object.fromEntries(await Promise.all(paths.map(async path => [path, await readFile(join(dir, path), 'utf8')])))
}

/** UTF-8 text in and out. */
export async function rewriteHtml (html, mapUrl) {
  return (await rewritePage(html, mapUrl)).output
}

/** The same, with `changed`, `ignored` and `beforeBase`. */
export async function rewritePage (html, mapUrl, mapBase) {
  const page = await rewriteBytes(Buffer.from(html, 'utf8'), mapUrl, mapBase)
  return { ...page, output: page.output.toString('utf8') }
}

/** Never rejects. */
export function runCli (args, { cwd } = {}) {
  return new Promise((resolve) => {
    execFile(process.execPath, [CLI, ...args], { cwd }, (error, stdout, stderr) => {
      resolve({ code: error ? error.code : 0, stdout, stderr })
    })
  })
}
