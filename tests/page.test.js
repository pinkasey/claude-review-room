// Browser tests for page/review-room.html, against a fake window.claude. Run: node --test tests/page.test.js
const { test, before, after } = require("node:test");
const assert = require("node:assert");
const fs = require("fs"), path = require("path");
const { chromium } = require("playwright");

const ROOT = path.join(__dirname, "..");
const js = ["import { db } from './db.js';", "", "export function charge(amount) {", "  if (amount <= 0) throw new Error('bad');", "  const cents = Math.round(amount * 100);", "  return db.insert({ cents });", "}"].join("\n");
const patch = "@@ -3,4 +3,4 @@\n export function charge(amount) {\n-  if (amount < 0) throw new Error('bad');\n-  const cents = amount * 100;\n+  if (amount <= 0) throw new Error('bad');\n+  const cents = Math.round(amount * 100);\n   return db.insert({ cents });\n }";
const md = "# Title\n\nFirst paragraph.\n\nSecond paragraph.\n\n# Next\n\nThird.";
const DATA = {
  prs: [{ id: "acme~shop@42", data: { repo: "acme/shop", number: 42, title: "Charge", url: "https://github.com/acme/shop/pull/42", sha: "s", tourSha: "s", state: "open",
    steps: [{ path: "docs/a.md", start: 1, end: 5, title: "Intro", say: "Intro." }] } }],
  "prs/acme~shop@42/files": [
    { id: "f000", data: { path: "src/billing.js", status: "modified", content: js, patch, added: [4, 5] } },
    { id: "f001", data: { path: "docs/a.md", status: "added", content: md, added: md.split("\n").map((_, i) => i + 1) } }],
  "state/current": { key: "acme~shop@42" },
};

// A fake of the claude.ai runtime: db snapshots from DATA, and logging comments and tts.
const FAKE = `window.__D = ${JSON.stringify(DATA)}; window.__log = []; Object.assign(__D, window.__extra);
const snap = (cb, v) => { setTimeout(() => cb(v), 0); return () => {}; };
const docs = (p) => ({ docs: (__D[p] || []).map((d) => ({ id: d.id, data: () => d.data })) }), one = (p) => ({ exists: !!__D[p], data: () => __D[p] });
const db = { collection: (p) => { const q = { onSnapshot: (cb) => snap(cb, docs(p)), get: async () => docs(p), orderBy: () => q, where: () => q, add: async () => ({}) }; return q; },
  doc: (p) => ({ onSnapshot: (cb) => snap(cb, one(p)), get: async () => one(p), set: async (v) => { __log.push("set " + p + " " + JSON.stringify(v)); } }) };
const comments = { customAnchors: async (cb) => { window.__cb = cb; return {
    compose: async (a) => { __log.push("compose " + a); return { opened: true }; },
    placed: (m) => __log.push("placed " + Object.keys(m).sort().join(",")),
    domAnchor: () => ["#x", { x: 1, y: 1 }], open: async () => {}, exitMode() {}, release() {} }; },
  canSendToClaude: async () => "available", anchorFor: async () => ({}),
  sendToClaude: async (m) => { __log.push("send " + m.text); await new Promise((r) => setTimeout(r, 300)); } };
let hs = [], st = "idle", cur = null; const set = (s, r) => { st = s; hs.forEach((f) => f({ state: s, reason: r })); };
const tts = { onState: (f) => { hs.push(f); return () => {}; }, active: () => st !== "idle",
  speak: () => new Promise((ok, no) => { cur = { ok, no }; set("speaking"); }),
  pause: async () => set("paused"), resume: async () => set("speaking"),
  stop: async () => { if (cur) cur.no({ code: "stopped" }); cur = null; set("idle", "stopped"); } };
window.claude = { use: async (n) => ({ db, comments, tts })[n] || null };`;

let browser, file;
before(async () => {
  file = path.join(require("os").tmpdir(), `review-room-test-${process.pid}.html`);
  fs.writeFileSync(file, `<!doctype html><html><head><meta charset=utf-8><base href="${require("url").pathToFileURL(path.join(ROOT, "page"))}/">` + "</head><body><script>" + FAKE + "</script>" + fs.readFileSync(path.join(ROOT, "page/review-room.html"), "utf8") + "</body></html>");
  browser = await chromium.launch();
});
after(async () => { await browser.close(); fs.rmSync(file, { force: true }); });

async function open(extra) { // extra: documents that replace DATA's
  const p = await browser.newPage({ viewport: { width: 1200, height: 700 } });
  if (extra) await p.addInitScript((x) => { window.__extra = x; }, extra);
  const errors = []; p.on("pageerror", (e) => errors.push(e.message));
  p.errors = errors;
  await p.goto("file://" + file);
  await p.waitForSelector(".tree .file");
  return p;
}
const openFile = async (p, name) => { await p.click(`.tree .file:has-text("${name}")`); await p.waitForFunction((n) => document.getElementById("path").textContent.includes(n), name); };

test("version on the page matches plugin.json", () => {
  const v = JSON.parse(fs.readFileSync(path.join(ROOT, ".claude-plugin/plugin.json"))).version;
  assert.match(fs.readFileSync(path.join(ROOT, "page/review-room.html"), "utf8"), new RegExp(`<span class="ver"[^>]*>v${v.replace(/\./g, "\\.")}</span>`));
});

test("boots and opens a file without errors", async () => {
  const p = await open();
  await openFile(p, "billing.js");
  assert.strictEqual(await p.locator("#code .ln.chg").count(), 2);
  assert.deepStrictEqual(p.errors, []);
  await p.close();
});

test("gutter shows and hides the previous version of changed lines", async () => {
  const p = await open(); await openFile(p, "billing.js");
  await p.click('#code .ln[data-n="4"] .no');
  assert.strictEqual(await p.locator("#code .ln.old").count(), 2);
  await p.click("#code .ln.old .no >> nth=0");
  assert.strictEqual(await p.locator("#code .ln.old").count(), 0);
  await p.close();
});

test("back and forward between files", async () => {
  const p = await open(); await openFile(p, "billing.js"); await openFile(p, "a.md");
  await p.click("#navBack"); await p.waitForFunction(() => document.getElementById("path").textContent.includes("billing.js"));
  await p.click("#navFwd"); await p.waitForFunction(() => document.getElementById("path").textContent.includes("a.md"));
  await p.close();
});

test("Markdown range is one box: top on the first block, bottom on the last", async () => {
  const p = await open();
  await p.click("#play"); // the tour's one step is lines 1–5 of docs/a.md
  await p.waitForSelector("#code .mdu.hl");
  assert.strictEqual(await p.locator("#code .mdu.hl").count(), 3);
  assert.strictEqual(await p.locator("#code .mdu.hl-top").getAttribute("data-line"), "1");
  assert.strictEqual(await p.locator("#code .mdu.hl-bot").getAttribute("data-line"), "5");
  await p.close();
});

test("comments are named by PR, path and line, and pinned only on their file", async () => {
  const p = await open(); await openFile(p, "billing.js");
  await p.evaluate(() => __cb.mode(true));
  await p.click('#code .ln[data-n="5"] .tx');
  await p.evaluate(() => __cb.threads([
    { id: "a", anchor: "acme/shop#42 · src/billing.js:5", resolved: false },
    { id: "b", anchor: "acme/shop#42 · docs/a.md:1", resolved: false }]));
  await p.waitForFunction(() => __log.some((l) => l.startsWith("placed a")));
  const log = await p.evaluate(() => __log);
  assert.ok(log.includes("compose acme/shop#42 · src/billing.js:5"), log.join("\n"));
  assert.strictEqual(log.filter((l) => l.startsWith("placed")).pop(), "placed a");
  await p.close();
});

test("read aloud: the Pause button pauses and resumes", async () => {
  const p = await open(); await openFile(p, "billing.js");
  await p.click('#code .ln[data-n="5"] .tx', { button: "right" });
  await p.click('.ctxmenu .it:has-text("from this word")');
  const btn = p.locator("#pause");
  await assert.doesNotReject(btn.click({ timeout: 2000 }));
  await p.waitForFunction(() => !document.getElementById("pause").disabled);
  await btn.click({ timeout: 2000 });
  assert.deepStrictEqual(p.errors, []);
  await p.close();
});

test("a question goes to Claude Code once, even if Enter is pressed again while it sends", async () => {
  const p = await open();
  await p.fill("#say", "Why round?"); await p.press("#say", "Enter"); // no quick answers in the fake: it goes to Claude Code
  await p.evaluate(() => document.activeElement.blur());
  await p.keyboard.press("Enter"); await p.keyboard.press("Enter"); // Enter outside the box sends the pending question
  await p.waitForFunction(() => document.getElementById("status").textContent === "Waiting for Claude Code");
  await p.waitForTimeout(400);
  assert.strictEqual((await p.evaluate(() => __log)).filter((l) => l.startsWith("send ")).length, 1);
  await p.close();
});

const DESCRIBED = { prs: [{ id: "acme~shop@42", data: { ...DATA.prs[0].data, summary: "# Why\r\n\r\nCharges were off by a cent.", descriptionSay: "It fixes rounding." } }] };
const pathIs = (p, t) => p.waitForFunction((t) => document.getElementById("path").textContent === t, t);
const stops = (p) => p.locator("#tline button").count();

test("the description is above the files and is the tour's first stop by default", async () => {
  const p = await open(DESCRIBED);
  await pathIs(p, "PR description"); // on screen before the tour starts
  assert.strictEqual(await p.locator("#descBtn.on").count(), 1);
  assert.strictEqual(await p.locator('.tree .file:has-text("description")').count(), 0);
  assert.strictEqual(await p.locator("#overHead #hideFiles").count(), 1);
  await p.click("#play");
  assert.ok((await p.textContent("#path")) === "PR description" && (await stops(p)) === 2);
  await p.click("#next"); await pathIs(p, "docs/a.md:1–5");
  assert.strictEqual(JSON.parse(await p.evaluate(() => localStorage.getItem("rr-seen")))["acme~shop@42"].join(), "-1,0"); // places in the written tour
  await p.click("#descBtn"); await pathIs(p, "PR description");
  assert.deepStrictEqual(p.errors, []);
  await p.close();
});

test("a repository can leave the description out of its tours; it stays above the files", async () => {
  const p = await open({ ...DESCRIBED, "config/tour": { description: true, repos: [{ repo: "Acme/Shop", description: false }] } });
  await pathIs(p, "docs/a.md:1–5");
  assert.ok(await p.isVisible("#descBtn"));
  assert.ok(await p.isHidden("#tline")); // one stop
  await p.close();
});

test("Settings: the default and the repository's choice apply at once, on the same stop", async () => {
  const p = await open(DESCRIBED);
  await p.click("#play"); await p.click("#next"); await pathIs(p, "docs/a.md:1–5");
  await p.selectOption("#prMenu", "__open"); await p.click("#pickSettings");
  await p.click("#descOn");
  assert.strictEqual(await stops(p), 1);
  await p.click("#descRepos summary"); await p.selectOption("#descList select", "on");
  assert.strictEqual(await stops(p), 2);
  assert.strictEqual(await p.locator("#tline button").nth(1).getAttribute("aria-current"), "step");
  const saved = (await p.evaluate(() => __log)).filter((l) => l.startsWith("set config/tour ")).pop();
  const { description, repos } = JSON.parse(saved.slice("set config/tour ".length));
  assert.deepStrictEqual({ description, repos }, { description: false, repos: [{ repo: "acme/shop", description: true }] });
  assert.deepStrictEqual(p.errors, []);
  await p.close();
});

test("a pull request without a description has none in the list or the tour", async () => {
  const p = await open(); await pathIs(p, "docs/a.md:1–5");
  assert.ok(await p.isHidden("#descBtn"));
  await p.click("#filesHead #hideFiles"); assert.ok(await p.isHidden("#filesPane")); // the hide button is on the header that's left
  await p.close();
});
