import { test } from "node:test";
import assert from "node:assert/strict";
import { markdownToHtml } from "../../server/http/markdownHtml.ts";

test("headings, paragraphs and a joined paragraph", () => {
  assert.equal(markdownToHtml("# One\n\n## Two\nline a\nline b"), "<h1>One</h1>\n<h2>Two</h2>\n<p>line a line b</p>");
});

test("bullet and numbered lists, with a lazy continuation line", () => {
  assert.equal(markdownToHtml("- a\n- b\n  more"), "<ul><li>a</li><li>b more</li></ul>");
  assert.equal(markdownToHtml("1. a\n2. b"), "<ol><li>a</li><li>b</li></ol>");
});

test("emphasis, code and links", () => {
  assert.equal(
    markdownToHtml("**bold** and *it* and `a*b*` and [x](/privacy)"),
    '<p><strong>bold</strong> and <em>it</em> and <code>a*b*</code> and <a href="/privacy">x</a></p>',
  );
});

test("a blockquote and a table", () => {
  assert.equal(markdownToHtml("> note\n> two"), "<blockquote><p>note two</p></blockquote>");
  assert.equal(
    markdownToHtml("| A | B |\n|---|---|\n| 1 | 2 |"),
    "<table><thead><tr><th>A</th><th>B</th></tr></thead><tbody><tr><td>1</td><td>2</td></tr></tbody></table>",
  );
});

test("markup is escaped, in text, code, headings and cells", () => {
  const html = markdownToHtml("# <i>h</i>\n\n<script>alert(1)</script> & `<b>`\n\n- <img src=x onerror=1>\n\n| <u> |\n|---|\n| & |");
  assert.equal(/<script|<i>|<img|<b>|<u>/.test(html), false);
  for (const text of ["&lt;i&gt;h&lt;/i&gt;", "&lt;script&gt;alert(1)&lt;/script&gt; &amp;", "<code>&lt;b&gt;</code>", "&lt;img src=x onerror=1&gt;", "<th>&lt;u&gt;</th>", "<td>&amp;</td>"]) {
    assert.ok(html.includes(text), `missing ${text} in ${html}`);
  }
});

test("a link keeps to http, https, mailto and site paths, and cannot break out of its attribute", () => {
  assert.equal(markdownToHtml("[x](javascript:alert(1))"), "<p>[x](javascript:alert(1))</p>");
  assert.equal(markdownToHtml('[x](https://a.test/?q="onmouseover=1)'), '<p><a href="https://a.test/?q=&quot;onmouseover=1">x</a></p>');
  assert.equal(markdownToHtml("[m](mailto:a@b.test)"), '<p><a href="mailto:a@b.test">m</a></p>');
});

test("emphasis never reaches into a link target", () => {
  assert.equal(markdownToHtml("[x](https://a.test/*b*) *c*"), '<p><a href="https://a.test/*b*">x</a> <em>c</em></p>');
});
