# all-relative

A command line tool to convert a static site to use only relative urls.

**Before**
```html
<!-- file: ./dist/some/post/index.html url: /some/post/ -->
<a href="/about/">about</a>
<a href="https://example.org/contact/">contact</a>
```

**After:** `all-relative dist --origin https://example.org`
```html
<!-- file: ./dist/some/post/index.html url: /some/post/ -->
<a href="../../about/">about</a>
<a href="../../contact/">contact</a>
```

`all-relative` converts all links in a page to be _relative_ to the path for the page.

| URL                          | Link type       | Action |
| :---                         | :---            | :---   |
| `about/`, `../about/`        | relative        | do nothing |
| `/about/`                    | origin-relative | make it relative |
| `//example.com/about/`       | scheme-relative | make it relative if `--origin` set |
| `https://example.com/about/` | absolute        | make it relative with `--origin`, if it's the site's own origin |

It ignores URLs that should be absolute like Open Graph images and feeds, and anything under `/.well-known/`.

Run it from the directory which contains your generated static site to have it convert all urls in html and css to be relative to that dir.

It leaves you with a portable website that doesn't care what path it is mounted at. `/`, `/olizilla/`, `/ipfs/hash/`, `file://x/y/z/index.html`, the lot, it don't care. This allows you to load the same static site via [IPFS](https://ipfs.io) or github pages, or the local file system, as well as from the root of your custom domain. Relative urls are wonderful.

The command will **edit the files in place**, so it's best to run it on generated output that you can recreate if you need to. If you can't, be sure to take a back up of your site first.

✨🎷🐩

## Install

Requires node 22.5 or later. Install it globally to use the CLI:

```console
$ npm install -g all-relative
```

or run it directly via `npx`:

```console
$ npx all-relative dist
```

## Usage

Pass it the path to your static site e.g. `dist`.

```bash
usage: all-relative <dir> [options]

Makes the absolute-path URLs in a built static site relative, in place.
dir is the site's output directory, such as dist.

  --origin <url>   also make absolute and scheme-relative URLs on this origin relative, such as https://example.com
  --base <path>    the URL path the site is served under, such as /docs/ (default /)
  --ignore <glob>  leave the files that match this glob (relative to dir) as they are, such as 404.html; repeatable
  --dry-run        change nothing, and say what would change
  --json           print one JSON object per line
  -h, --help       print this
```

Here it is on a build of [oli.zilla.org.uk]:

```console
$ all-relative dist --ignore 404.html
changed ignored  file
      6       1  2010/10/08/upgrade-with-sbaz-the-scala-bazaar-system/index.html
...
      -       -  404.html  skipped: matches --ignore
      5       0  _astro/base.hsKOTkm3.css
     16       1  index.html
    326      29  38 files
```

It assumes your host serves dir/index.html at /dir/, with the trailing slash, as Cloudflare Pages, GitHub Pages and IPFS gateways do.

If your host serves `404.html` for every missing page, at any depth (Cloudflare Pages, Netlify and GitHub Pages do), ignore it using `--ignore 404.html`: its links need absolute paths to work at any path.

If the site is served under a specific subpath, such as `/my-repo` on GitHub Pages, pass `--base /my-repo`. URLs under it become relative, and URLs outside it are left alone.

## Astro plugin

You can use it as an [astro] plugin:

```js
// astro.config.mjs
import { defineConfig } from 'astro/config'
import allRelative from 'all-relative/astro'

export default defineConfig({
  integrations: [allRelative({ ignore: ['404.html'] })],
})
```

List it before any plugin that hashes the output, such as static-rasl. It runs after the build, using the astro config `site` and `base` values if set, so absolute and scheme-relative URLs on your `site` become relative too.

## Contributing

Code is [MIT Licensed].

Considerate contributions welcome! See [CONTRIBUTING.md] for more details.

[oli.zilla.org.uk]: https://oli.zilla.org.uk
[MIT Licensed]: LICENSE
[CONTRIBUTING.md]: CONTRIBUTING.md
[changelog]: CHANGELOG.md
[astro]: https://astro.build
