# Changelog

## 3.0.0 (unreleased)

v3 uses [parse5] streaming parser and is careful to change URLs, and only URLs...

v2 parsed every page with [rehype] then rewrote the entire file, which would also 'fix' boolean attributes, entities, casing, whitespace. If you were using rehype in your pipeline anyway you wouldn't notice. Either way it was an overreach for a tool that you ask to convert absolute URLs to their relative alternatives.

- **Breaking:** the directory is required. v2 took no arguments and always ran in the current directory.
- **Breaking:** ESM, and Node 22.5 or later.
- Find URLs in more places: `srcset`, `poster`, `action`, SVG, `<style>` and `style`, meta refresh, `<noscript>` and `<template>`.
- URLs that must be absolute are skipped (canonical, `og:image`, feeds, `/.well-known/`)
- An absolute-path URL in a file at the root becomes `./a`, not `a` and `/` becomes `./`.
- New flags: `--origin`, `--base`, `--ignore`, `--dry-run` and `--json`.
- Default output now says how many URLs it changed and ignored, or why it skipped the file.
- It's a module too (`allRelative`), and an Astro integration.

## 2.0.0 (2021-07-26)

- `/` is made relative too ([#8], thanks Patrick Connolly).

## 1.1.0 (2020-05-21)

- In a page at the root, `/a` becomes `a`, not `./a` ([#5], thanks Chris Waring).
- Updates the dependencies ([#4]).

## 1.0.1 (2019-12-20)

- Fixes the relative path for URLs in CSS files ([#2], thanks Chris Waring).

## 1.0.0 (2019-12-18)

- Makes the absolute-path URLs in `href` and `src` in HTML, and in `url()` in CSS, relative, in place.

[contributing]: CONTRIBUTING.md
[parse5]: https://github.com/inikulin/parse5
[rehype]: https://github.com/rehypejs/rehype
[#2]: https://github.com/olizilla/all-relative/pull/2
[#4]: https://github.com/olizilla/all-relative/pull/4
[#5]: https://github.com/olizilla/all-relative/pull/5
[#8]: https://github.com/olizilla/all-relative/pull/8
