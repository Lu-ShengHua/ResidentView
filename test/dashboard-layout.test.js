const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

test("dashboard content stays top aligned beside a longer patient list", () => {
  const css = fs.readFileSync(path.join(__dirname, "../public/style.css"), "utf8");
  const article = css.match(/(?:^|\})article\{([^}]+)\}/)[1];
  const declarations = Object.fromEntries(article.split(";").filter(Boolean).map(item => item.split(":")));
  assert.equal(declarations.margin, "0 auto");
  assert.equal(declarations["align-self"], "start");
  assert.equal(declarations["min-width"], "0");
});
