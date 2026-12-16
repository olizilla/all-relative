import { fileURLToPath } from 'node:url'
import { allRelative } from './index.js'
import { summarize } from './report.js'

/**
 * `origin` and `base` default to Astro's `site` and `base`.
 * List it before integrations that hash the output, such as `staticRasl()`: the hooks run in list order.
 * @param {Omit<import('./index.js').AllRelativeOptions, 'dir'>} [options]
 */
export default function allRelativeIntegration (options = {}) {
  let site
  let base
  return {
    name: 'all-relative',
    hooks: {
      'astro:config:done': ({ config }) => {
        site = config.site
        base = config.base
      },
      'astro:build:done': async ({ dir, logger }) => {
        let report
        try {
          report = await allRelative({ ...options, dir: fileURLToPath(dir), origin: options.origin ?? site, base: options.base ?? base })
        } catch (e) {
          throw new Error(`all-relative: ${e.message}`, { cause: e })
        }
        logger.info(summarize(report))
        if (report.errors.length) {
          throw new Error(`all-relative: could not rewrite ${report.errors.map(({ file, message }) => `${file} (${message})`).join(', ')}`)
        }
      },
    },
  }
}
