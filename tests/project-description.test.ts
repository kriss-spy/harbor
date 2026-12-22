import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ProjectHeading } from "../components/ProjectDetails";
import { makeProject, projectInput } from "../lib/domain";

function render(description: string, disabled = false) {
  return renderToStaticMarkup(
    createElement(ProjectHeading, {
      project: makeProject(
        projectInput.parse({ name: "Project", description }),
      ),
      disabled,
      busy: false,
      state: "Inbox",
      onSave: async () => true,
      onAppearanceChange: () => {},
    }),
  );
}

test("project descriptions render Markdown blocks and usable links outside the edit button", () => {
  const html = render(
    "# Context\n\n- **米画师**：二次元约稿平台。\n- [Docs](https://example.com)\n\n```text\nlong code\n```\n\n| Feature | State |\n| --- | --- |\n| Markdown | Ready |",
  );
  assert.match(html, /<h1>Context<\/h1>/);
  assert.match(html, /<li><strong>米画师<\/strong>/);
  assert.match(html, /<a href="https:\/\/example.com">Docs<\/a>/);
  assert.match(html, /<pre><code class="language-text">/);
  assert.match(html, /<table>/);
  for (const button of html.matchAll(/<button\b[^>]*>([\s\S]*?)<\/button>/g))
    assert.doesNotMatch(button[1], /<a /);
  assert.match(html, /aria-label="Edit description"/);
});

test("long read-only descriptions retain all text and safely render untrusted Markdown", () => {
  const text = "很长的项目描述 ".repeat(800);
  const html = render(
    `${text}\n\n**End**\n\n<script>alert(1)</script>\n\n[unsafe](javascript:alert%281%29)`,
    true,
  );
  assert.ok(html.includes(text.trim()));
  assert.match(html, /<strong>End<\/strong>/);
  assert.doesNotMatch(
    html,
    /<script|href="javascript:|aria-label="Edit description"/,
  );
});
