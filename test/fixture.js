// Every place a URL can be, and every near miss, for a page in `blog/post/`.

export const FROM_DIR = 'blog/post'

/** @typedef {{ name: string, input: string, output: string }} Case */

const UP = '../../'

/** @type {Case[]} */
const list = []

/** `@/` is `/` in the input and `../../` in the output. */
function rewrites (name, template) {
  list.push({ name, input: template.replaceAll('@/', '/'), output: template.replaceAll('@/', UP) })
}

/** For when more than the URL changes. */
function becomes (name, input, output) {
  list.push({ name, input, output })
}

function stays (name, input) {
  list.push({ name, input, output: input })
}

// --- rewritten: href, in every way a value can be written ---

rewrites('a href', '<a href="@/about/">About</a>')
rewrites('a href to the root', '<a href="@/">Home</a>')
rewrites('a href keeps query and fragment', '<a href="@/a/b?x=1#top">x</a>')
rewrites('a href with an entity in the query is kept as written', '<a href="@/search?q=a&amp;page=2#r">x</a>')
rewrites('a href, unquoted, stays unquoted', '<a href=@/unquoted>x</a>')
rewrites('a href, single-quoted, stays single-quoted', "<a href='@/single'>x</a>")
rewrites('a href, uppercase', '<A HREF="@/UPPER">x</A>')
rewrites('a href with space around the equals sign', '<a href = "@/spaced">x</a>')
rewrites('a repeated attribute: the first counts, as in HTML', '<A HREF = "@/a" href="/second">x</A>')
rewrites('a quoted value may hold a >', '<a title="x > y" href="@/a">x</a>')
rewrites('an unquoted value runs to the >, slash and all', '<img src=@/a.png/>')
rewrites('a href, whitespace around the URL is kept', '<a href=" @/padded ">x</a>')
rewrites('area href', '<area href="@/map/north" shape="rect" coords="0,0,1,1">')
rewrites('other attributes are kept in order', '<a class="x" href="@/y" data-a=1 target=_blank>y</a>')

// --- rewritten: link, by rel ---

for (const rel of ['stylesheet', 'icon', 'apple-touch-icon', 'apple-touch-icon-precomposed', 'mask-icon', 'manifest', 'preload', 'modulepreload', 'prefetch']) {
  rewrites(`link rel=${rel}`, `<link rel="${rel}" href="@/assets/file">`)
}
rewrites('link rel=shortcut icon', '<link rel="shortcut icon" href="@/favicon.ico">')
rewrites('link rel=alternate stylesheet', '<link rel="alternate stylesheet" title="dark" href="@/dark.css">')
rewrites('link rel in capitals', '<LINK REL="Stylesheet" HREF="@/caps.css">')
rewrites('link imagesrcset', '<link rel="preload" as="image" href="@/a.png" imagesrcset="@/a.png 1x, @/b.png 2x">')

// --- rewritten: src ---

for (const tag of ['img', 'embed', 'source', 'track', 'input']) rewrites(`${tag} src`, `<${tag} src="@/media/file">`)
for (const tag of ['script', 'iframe', 'audio', 'video']) rewrites(`${tag} src`, `<${tag} src="@/media/file"></${tag}>`)
rewrites('script src with an integrity attribute', '<script src="@/app.js" integrity="sha384-abc" defer></script>')
rewrites('a self-closing tag keeps its slash as written', '<img src="@/logo.png"/>')

// --- rewritten: srcset ---

rewrites('img srcset', '<img srcset="@/a.png 1x, @/b.png 2x" src="@/a.png" alt="">')
rewrites('source srcset with widths', '<source srcset="@/s.webp 480w,@/l.webp 800w" type="image/webp">')
rewrites('srcset with a comma inside a URL', '<img srcset="@/img,1x.png 1x, @/b.png 2x">')
rewrites('srcset candidates without an absolute path stay', '<img srcset="small.png 1x, @/big.png 2x, https://cdn.example.com/x.png 3x">')
rewrites('srcset with a single URL and no descriptor', '<img srcset="@/only.png">')
rewrites('srcset across lines', '<img srcset="\n  @/a.png 1x,\n  @/b.png 2x\n">')

// --- rewritten: the others ---

rewrites('video poster', '<video poster="@/poster.jpg" src="@/v.mp4"></video>')
rewrites('form action', '<form action="@/search" method="get"></form>')
rewrites('button formaction', '<button formaction="@/alt">x</button>')
rewrites('input formaction', '<input type="submit" formaction="@/alt">')
rewrites('object data', '<object data="@/movie.swf"></object>')
for (const tag of ['blockquote', 'q', 'del', 'ins']) rewrites(`${tag} cite`, `<${tag} cite="@/source">x</${tag}>`)
rewrites('legacy background', '<body background="@/tile.gif">')
rewrites('ping is a list', '<a href="@/a" ping="@/p1 @/p2 https://t.example.com/p3">x</a>')

// --- rewritten: SVG ---

rewrites('svg use href', '<svg><use href="@/sprite.svg#icon"></use></svg>')
rewrites('svg use xlink:href', '<svg><use xlink:href="@/sprite.svg#icon"></use></svg>')
rewrites('svg image href', '<svg><g><image href="@/pic.png"></image></g></svg>')
rewrites('svg a href is rewritten once', '<svg><a href="@/inside-svg"><text>t</text></a></svg>')
rewrites('svg a xlink:href', '<svg><a xlink:href="@/inside-svg"><text>t</text></a></svg>')

// --- rewritten: CSS, refresh, templates, noscript ---

rewrites('style attribute', '<p style="background:url(@/bg.png) no-repeat; color: red">x</p>')
rewrites('style attribute, quoted url: the attribute keeps its single quotes', "<p style='background:url(\"@/bg.png\")'>x</p>")
rewrites('style attribute, quote entities are read as quotes and kept', '<p style="background:url(&quot;@/bg.png&quot;), url(&#39;@/b.png&#39;), url(&#x22;@/c.png&#x22;)">x</p>')
stays('style attribute, entity inside a string is not a URL', '<p style="content:&quot;/x&quot;">x</p>')
rewrites('style attribute, entity in the query', '<p style="background:url(@/bg.png?a=1&amp;b=2)">x</p>')
rewrites('style element', '<style>\n  a { background: url(@/a.png) }\n  @font-face { src: url("@/f.woff2") format("woff2"), url(\'@/f.woff\') format("woff") }\n  @import "@/base.css";\n  @import url(@/more.css) screen;\n</style>')
rewrites('style element with image-set', '<style>a { background: image-set("@/a.png" 1x, "@/b.png" 2x) }</style>')
rewrites('meta refresh', '<meta http-equiv="refresh" content="0; url=@/next">')
rewrites('meta refresh, capitals and quotes', "<meta HTTP-EQUIV=\"Refresh\" content=\"5;URL='@/next/page'\">")
rewrites('template content is markup', '<template><a href="@/in-template">x</a><img src="@/t.png"></template>')
rewrites('noscript content', '<noscript><img src="@/pixel.gif" alt=""></noscript>')
rewrites('noscript content: quotes and markup around are kept', "<noscript><link rel=stylesheet href=@/ns.css><p>Hi <a href='@/ns'>there</a> &amp; <b>bye</b></p></noscript>")
rewrites('noscript content: comments and script text are not markup', '<noscript><img src="@/a.png"><!-- <img src="/no.png"> --><script>"<img src=/no.png>"</script></noscript>')
rewrites('noscript content: svg', '<noscript><svg><use xlink:href="@/s.svg#a"></use></svg><use xlink:href="/not-svg"></use></noscript>')
stays('noscript content: an unfinished tag', '<noscript><p>unfinished <a href="/a</noscript>')
rewrites('noscript with a style element and a srcset', '<noscript><style>a{background:url(@/ns.png)}</style><img srcset="@/a.png 1x, @/b.png 2x"></noscript>')

// --- rewritten: non-ASCII before and inside a URL ---

rewrites('style attribute with non-ASCII before the URL', `<div style="--x:'é';background:url(@/a.png)">y</div>`)
rewrites('style element with non-ASCII before a URL', '<style>a::before{content:"é"}b{background:url(@/a.png)}</style>')
rewrites('noscript with non-ASCII before a URL', '<noscript>é<img src="@/a.gif"></noscript>')
rewrites('non-ASCII in a rewritten URL', '<a href="@/café/日本/\u{1F600}?q=é#ü">x</a><img srcset="@/é.png 1x, @/ü.png 2x">')
rewrites('non-ASCII text right before a URL', '<p>é 日本 \u{1F600}</p><a href="@/x">x</a>é<img src=@/y.png>')

// --- stays: identifying links, and what isn't a URL to load ---

stays('canonical', '<link rel="canonical" href="/blog/post/">')
stays('canonical, absolute', '<link rel="canonical" href="https://example.com/blog/post/">')
stays('og:image with an absolute path', '<meta property="og:image" content="/img/og.png">')
stays('og:image, absolute', '<meta property="og:image" content="https://example.com/img/og.png">')
stays('twitter:image', '<meta name="twitter:image" content="/img/card.png">')
for (const rel of ['alternate', 'me', 'webmention', 'pingback', 'preconnect', 'dns-prefetch', 'search', 'next']) {
  stays(`link rel=${rel}`, `<link rel="${rel}" href="/identifies">`)
}
stays('link rel=alternate for a feed', '<link rel="alternate" type="application/rss+xml" href="/rss.xml">')
stays('link without a rel', '<link href="/no-rel">')
stays('meta content that is not a refresh', '<meta name="description" content="/not a URL">')
stays('meta http-equiv that is not a refresh', '<meta http-equiv="content-security-policy" content="default-src \'self\'">')
stays('meta refresh without a URL', '<meta http-equiv="refresh" content="30">')
stays('microdata itemid and itemtype', '<div itemscope itemtype="/vocab/Thing" itemid="/thing/1"></div>')

// --- stays: URLs that already work anywhere ---

stays('//host', '<a href="//cdn.example.com/x.js">x</a>')
stays('/\\host', '<a href="/\\evil.example.com/x">x</a>')
stays('/<tab>/host', '<a href="/\t/evil.example.com/x">x</a>')
stays('https', '<a href="https://example.com/abs">x</a>')
stays('http', '<a href="http://example.com/abs">x</a>')
stays('mailto', '<a href="mailto:oli@example.com">x</a>')
stays('tel', '<a href="tel:+441234">x</a>')
stays('data', '<img src="data:image/png;base64,AAAA">')
stays('javascript', '<a href="javascript:void(0)">x</a>')
stays('fragment only', '<a href="#top">x</a>')
stays('query only', '<a href="?page=2">x</a>')
stays('already relative', '<a href="a.html">a</a><a href="./b">b</a><a href="../c">c</a><a href="../../d/e.html">d</a>')
stays('empty href', '<a href="">x</a>')
stays('absolute stylesheet', '<link rel="stylesheet" href="https://cdn.example.com/x.css">')
stays('absolute srcset', '<img srcset="https://cdn.example.com/a.png 1x, //cdn.example.com/b.png 2x">')
stays('svg href that is a fragment', '<svg><use href="#icon"></use></svg>')

// --- stays: code, text and comments ---

stays('inline script text', '<script>fetch("/api"); const u = "/not-a-url"; const h = \'<a href="/x">\'</script>')
stays('module script text', '<script type="module">import "/app.js"</script>')
stays('json script text', '<script type="application/ld+json">{"url":"/x","image":"/y.png"}</script>')
stays('speculation rules', '<script type="speculationrules">{"prerender":[{"urls":["/next"]}]}</script>')
stays('import map, compact: values, scope prefixes and specifiers', '<script type="importmap">{"imports":{"lib":"/lib.js","/a.js":"/b.js"},"scopes":{"/s/":{"x":"/s/x.js"}}}</script>')
stays('import map, indented inside the script', '<script type="importmap">\n  {\n    "imports": {\n      "lib": "/lib.js",\n      "other": "https://cdn.example.com/o.js"\n    }\n  }\n</script>')
stays('import map, tab-indented from the left', '<script type="importmap">{\n\t"imports": {\n\t\t"lib": "/lib.js"\n\t}\n}</script>')
stays('import map with nothing absolute in it', '<script type="importmap">\n  { "imports": {"lib": "https://cdn.example.com/lib.js", "rel": "./rel.js"} }\n</script>')
stays('import map with non-ASCII', '<script type="importmap">{"imports":{"é":"/café.js"}}</script>')
stays('import map, type in capitals and unquoted', '<SCRIPT TYPE=ImportMap>{"imports":{"lib":"/lib.js"}}</SCRIPT>')
stays('event handler attributes', '<button onclick="location.href=\'/x\'" onmouseover="load(\'/y\')">x</button>')
stays('comment', '<!-- <a href="/commented"> and <img src="/c.png"> -->')
stays('text', '<p>See /text and &lt;a href="/escaped"&gt; and url(/in-text)</p>')
stays('title text', '<title>/title</title>')
stays('textarea text', '<textarea><a href="/in-textarea"></a></textarea>')
stays('iframe srcdoc', '<iframe srcdoc="&lt;a href=&quot;/x&quot;&gt;x&lt;/a&gt;"></iframe>')
stays('data attributes', '<div data-href="/x" data-src="/y.png" class="/z"></div>')

// --- stays: CSS that isn't a URL to load ---

stays('css @namespace', '<style>@namespace url(/ns);\n@namespace svg "/svg-ns";</style>')
stays('css content string', '<style>a::before { content: "/not-a-url" }\na::after { content: "url(/nope)" }</style>')
stays('css url(#fragment)', '<style>a { fill: url(#gradient); filter: url(#blur) }</style>')
stays('css comment', '<style>/* url(/in-comment) and @import "/c.css" */ a { color: red }</style>')
stays('css other strings', '<style>a { font-family: "/not-a-url"; quotes: "/" "/" }</style>')
stays('css absolute and relative urls', '<style>a { background: url(https://cdn.example.com/a.png), url(//cdn.example.com/b.png), url(c.png), url(../d.png), url(data:image/png;base64,AAAA) }</style>')
stays('style attribute with nothing to rewrite', '<p style="color:red;background:url(#x)">x</p>')

export const CASES = list

export const ORIGIN = 'https://example.com'

/** @type {Case[]} */
export const ORIGIN_CASES = [
  { name: 'same-origin href', input: '<a href="https://example.com/about?x=1#y">x</a>', output: '<a href="../../about?x=1#y">x</a>' },
  { name: 'same-origin href to the home page', input: '<a href="https://example.com">x</a><a href="https://example.com/">y</a>', output: '<a href="../../">x</a><a href="../../">y</a>' },
  { name: 'same-origin with a query or fragment and no path', input: '<a href="https://example.com?a=1">x</a><a href="https://example.com#f">y</a>', output: '<a href="../../?a=1">x</a><a href="../../#f">y</a>' },
  { name: 'same-origin in capitals', input: '<a href="HTTPS://EXAMPLE.COM/Caps">x</a>', output: '<a href="../../Caps">x</a>' },
  { name: 'same-origin src, srcset and style', input: '<img src="https://example.com/a.png" srcset="https://example.com/a.png 1x, /b.png 2x"><p style="background:url(https://example.com/c.png)"></p>', output: '<img src="../../a.png" srcset="../../a.png 1x, ../../b.png 2x"><p style="background:url(../../c.png)"></p>' },
  { name: 'same-origin canonical stays', input: '<link rel="canonical" href="https://example.com/blog/post/"><meta property="og:image" content="https://example.com/og.png">', output: '<link rel="canonical" href="https://example.com/blog/post/"><meta property="og:image" content="https://example.com/og.png">' },
  { name: 'another origin stays', input: '<a href="https://other.example/x">x</a><a href="https://example.com.evil.test/x">y</a><a href="https://sub.example.com/x">z</a>', output: '<a href="https://other.example/x">x</a><a href="https://example.com.evil.test/x">y</a><a href="https://sub.example.com/x">z</a>' },
  { name: 'another scheme or port stays', input: '<a href="http://example.com/x">x</a><a href="https://example.com:8080/x">y</a><a href="//example.com:8080/x">z</a>', output: '<a href="http://example.com/x">x</a><a href="https://example.com:8080/x">y</a><a href="//example.com:8080/x">z</a>' },
  { name: 'scheme-relative on the same host', input: '<a href="//example.com/x">x</a><img srcset="//example.com/a.png 1x, //cdn.example/b.png 2x">', output: '<a href="../../x">x</a><img srcset="../../a.png 1x, //cdn.example/b.png 2x">' },
  { name: 'same-origin in noscript', input: '<noscript><img src="https://example.com/pixel.gif"></noscript>', output: '<noscript><img src="../../pixel.gif"></noscript>' },
]

/** Every case in one page, before and after. */
export function page (cases) {
  const wrap = key => `<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<title>Fixture</title>\n${cases.map(c => c[key]).join('\n')}\n</head>\n<body>\n<p>The end</p>\n</body>\n</html>\n`
  return { input: wrap('input'), output: wrap('output') }
}
