# Contributing

Considerate contributions welcome! Please open an issue to discuss a change before opening a PR.

The public API is `allRelative()` and `all-relative/astro`. The rest is internal, so it can change without a major version.

## Principles

- Only rewrite URLs in HTML and CSS that point to other resources in the local tree.
- Change nothing else!

## Getting started

- `npm install`
- `npm test` runs everything, offline
- `node src/cli.js <dir> --dry-run --json` tries it on a site without writing anything

## Adding a place to check for URLs

- Add the attribute to `URL_ATTRIBUTES`, or the `rel` to `LOADING_RELS`, in `src/rules.js`.
- Add a case to `test/fixture.js` with `rewrites()`, `becomes()` or `stays()`.
- `npm test`.

## Why parse5

v2 used [rehype], which rewrote every boolean attribute, entity and run of whitespace: 1,628 collateral edits on [oli.zilla.org.uk] (36 pages).

[parse5]'s SAX parser gives the source offsets of every attribute, so the new URL goes in and every other byte stays.
On the same build: the same 334 URLs rewritten (362 with `--origin`), 0 collateral edits, and no slower.

## Gotchas

- Pages and stylesheets go in and out as latin1, a byte to a character, so parse5's offsets are byte offsets. A file in any ASCII-compatible encoding comes out byte for byte, except for its URLs. UTF-16 isn't supported: a UTF-16 page comes out as it went in, with nothing rewritten.
- Values are read as written, entities and all, so `&#47;a` isn't `/a`. In a `style` attribute the quote entities are decoded to find the URLs.
- `<svg>` and `<template>` are tracked by counting their start and end tags, not by building a tree.
- A page with a `<base href>` is made relative to the base's directory, and the base to the page, if where the base points is unambiguous. If not (another origin, outside the site, in a `<noscript>`, a URL to rewrite before it), the page is skipped: see `resolveBase()`.
- A page's URL directory is assumed to be its file's directory: `dir/index.html` at `/dir/`, `page.html` at `/page`. A host that serves `page.html` at `/page/` would need an option.

[rfc 8615]: https://www.rfc-editor.org/rfc/rfc8615
[css-tokenizer]: https://www.npmjs.com/package/@csstools/css-tokenizer
[rehype]: https://github.com/rehypejs/rehype
[lol-html]: https://github.com/cloudflare/lol-html
[htmlrewriter]: https://www.npmjs.com/package/htmlrewriter
[htmlrewriter-5]: https://github.com/remorses/htmlrewriter/pull/5
[parse5]: https://github.com/inikulin/parse5
[parse5-sax-parser]: https://www.npmjs.com/package/parse5-sax-parser
[oli.zilla.org.uk]: https://oli.zilla.org.uk
