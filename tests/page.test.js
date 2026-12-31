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
const FAKE = `window.__D = ${JSON.stringify(DATA)}; window.__log = []; window.__on = {}; Object.assign(__D, window.__extra);
const snap = (cb, v) => { setTimeout(() => cb(v), 0); return () => {}; };
const docs = (p) => ({ docs: (__D[p] || []).map((d) => ({ id: d.id, data: () => d.data })) }), one = (p) => ({ exists: !!__D[p], data: () => __D[p] });
const db = { collection: (p) => { const q = { onSnapshot: (cb) => { __on[p] = () => cb(docs(p)); return snap(cb, docs(p)); }, get: async () => docs(p), orderBy: () => q, where: () => q, add: async () => ({}) }; return q; },
  doc: (p) => ({ onSnapshot: (cb) => snap(cb, one(p)), get: async () => one(p), set: async (v) => { __log.push("set " + p + " " + JSON.stringify(v)); } }) };
const comments = { customAnchors: async (cb) => { window.__cb = cb; return {
    compose: async (a) => { __log.push("compose " + a); return { opened: true }; },
    placed: (m) => __log.push("placed " + Object.keys(m).sort().join(",")),
    domAnchor: () => ["#x", { x: 1, y: 1 }], open: async () => {}, exitMode() {}, release() {} }; },
  canSendToClaude: async () => "available", anchorFor: async () => ({}),
  sendToClaude: async (m) => { __log.push("send " + m.text); if (window.__refuse) throw { code: "unavailable" }; await new Promise((r) => setTimeout(r, 300)); } };
let hs = [], st = "idle", cur = null; const set = (s, r) => { st = s; hs.forEach((f) => f({ state: s, reason: r })); };
const tts = { onState: (f) => { hs.push(f); return () => {}; }, active: () => st !== "idle",
  speak: () => new Promise((ok, no) => { cur = { ok, no }; set("speaking"); }),
  pause: async () => set("paused"), resume: async () => set("speaking"),
  stop: async () => { if (cur) cur.no({ code: "stopped" }); cur = null; set("idle", "stopped"); } };
window.claude = { use: async (n) => ({ db, comments, tts, sample: window.__sample })[n] || null };
// Quick answers, when a test asks for them: runs __calls (tool calls, one after another) and answers with __answer.
if (window.__extra && window.__extra.quick) { window.__sample = async (input, o) => { window.__prompt = input[0].content; window.__got = [];
  for (const [name, args] of window.__calls || []) __got.push(await Promise.resolve().then(() => o.tools.find((t) => t.name === name).execute(args, { signal: o.signal })).catch((e) => "Error: " + e.message));
  return { text: window.__answer || "Done." }; }; __sample.limits = async () => ({}); }`;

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
  await p.waitForSelector(".tree .file >> visible=true");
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

// ---------- files the quick answers read by themselves ----------
const long = (n, w = 40) => Array.from({ length: n }, (_, i) => `const v${i + 1} = "${"x".repeat(w)}";`).join("\n");
const FILE = (path, content, patch, added = []) => ({ id: path, data: { path, status: "modified", content, patch, added } });
const BIG_PR = { quick: true, "prs/acme~shop@42/files": [...DATA["prs/acme~shop@42/files"],
  FILE("src/first.js", "one", "@@ -1 +1 @@\n" + "+y\n".repeat(48000)), // fills most of the prompt
  FILE("src/left/out.js", long(1200), "@@ -1 +1 @@\n" + "+z\n".repeat(30000), [2]),
  FILE("src/huge.js", long(4000), "@@ -1 +1 @@\n+small"), FILE("src/nodiff.js", "const secret = 7;", ""),
  { id: "gone", data: { path: "src/gone.js", status: "removed", content: "", patch: "@@ -1 +0,0 @@\n-bye", added: [] } }] };
async function quick(p, calls) {
  await p.evaluate((c) => { window.__calls = c; window.__got = null; }, calls);
  await p.fill("#say", "What does it do?"); await p.press("#say", "Enter");
  await p.waitForFunction((n) => window.__got && window.__got.length === n, calls.length);
  return p.evaluate(() => ({ got: __got, prompt: __prompt }));
}

test("a file left out of the prompt is read whole, in parts, without touching the screen", async () => {
  const p = await open(BIG_PR), before = await p.textContent("#path");
  const { got: [first, tail, diff, gone, none], prompt } = await quick(p, [["read_file", { path: "src/left/out.js" }], ["read_file", { path: "nodiff.js" }],
    ["read_file", { path: "src/left/out.js", diff: true, start: 1, end: 3 }], ["read_file", { path: "gone.js" }], ["read_file", { path: "nope.js" }]]);
  assert.match(prompt, /left out for size\. Use read_file to read them: src\/left\/out\.js\)/);
  assert.match(first, /^src\/left\/out\.js, lines 1-\d+ of 1200\. NOT the end/); assert.match(first, /\n2 \+ const v2 /);
  assert.match(tail, /const secret = 7;/); assert.match(diff, /^Diff of .*\n@@/); assert.match(gone, /-bye/); assert.match(none, /^Error: No such file/);
  const starts = first.match(/only its start: ([\d, ]+)/)[1].split(", ").map(Number);
  const { got: rest } = await quick(p, starts.map((start) => ["read_file", { path: "src/left/out.js", start }]));
  const nums = [first, ...rest].flatMap((t) => { assert.ok(Buffer.byteLength(JSON.stringify(t)) <= 32000); return [...t.matchAll(/^(\d+) [ +]/gm)].map((m) => +m[1]); });
  assert.deepStrictEqual([...new Set(nums)].sort((a, b) => a - b), Array.from({ length: 1200 }, (_, i) => i + 1));
  assert.strictEqual(await p.textContent("#path"), before);
  assert.ok(!(await p.textContent("#talk")).includes("load"));
  assert.deepStrictEqual(p.errors, []);
  await p.close();
});

test("a huge file needs the user's yes once", async () => {
  const p = await open(BIG_PR), read = (o) => ["read_file", { path: "huge.js", ...o }];
  const { got } = await quick(p, [read(), read({ start: 10, end: 20 }), read({ confirmed: true })]);
  assert.match(got[0], /HUGE: src\/huge\.js is \d+ KB.*Its diff is only/); assert.match(got[1], /lines 10-20 of 4000/); assert.match(got[2], /^src\/huge\.js, lines 1-/);
  assert.match((await quick(p, [read()])).got[0], /^src\/huge\.js/); // the next question doesn't ask again
  await p.close();
});

const TKEY = "acme~shop@tour-devops";
const TOUR = { quick: true, prs: [{ id: TKEY, data: { kind: "tour", repo: "acme/shop", slug: "devops", title: "T", sha: "s", tourSha: "s", ref: "main", steps: [{ path: "a.js", start: 1, end: 1, title: "A", say: "A." }] } }],
  ["prs/" + TKEY + "/files"]: [FILE("a.js", "let a;", "")], "state/current": { key: TKEY },
  ["prs/" + TKEY + "/tree"]: [{ id: "t000", data: { paths: [["a.js", 6], ["ops/deploy.yml", 30], ["ops/big.sql", 200000], ["ops/dump.sql", 900000], ["x/index.js", 5], ["y/index.js", 5]] } }] };

test("in a tour, a file that isn't loaded is requested once, awaited and read", async () => {
  const p = await open(TOUR); await p.waitForSelector(".tree .file.off", { state: "attached" });
  await p.evaluate((k) => { window.__calls = [["read_file", { path: "deploy.yml" }], ["show_code", { path: "ops/deploy.yml", start: 1 }], ["read_file", { path: "big.sql" }], ["read_file", { path: "dump.sql" }], ["read_file", { path: "index.js" }]];
    const f = "prs/" + k + "/files"; setTimeout(() => { __D[f] = [...__D[f], { id: "p1", data: { path: "ops/deploy.yml", status: "unchanged", patch: "", content: "deploy: now", added: [] } }]; __on[f](); }, 1500); }, TKEY);
  await p.fill("#say", "How do we deploy?"); await p.press("#say", "Enter");
  await p.waitForFunction(() => window.__got && window.__got.length === 5);
  const { got, log, prompt } = await p.evaluate(() => ({ got: __got, log: __log, prompt: __prompt }));
  assert.match(prompt, /Not loaded yet:\nops\/deploy\.yml/); assert.match(got[0], /deploy: now/); assert.strictEqual(got[1], "shown");
  assert.match(got[2], /HUGE: ops\/big\.sql is 200 KB/); assert.match(got[3], /more than this page can hold/); assert.match(got[4], /Which one\?.*x\/index\.js, y\/index\.js/);
  assert.deepStrictEqual(log.filter((l) => l.startsWith("send ")), ["send [Review Room] Load file ops/deploy.yml into tour " + TKEY + "."]);
  assert.match(await p.textContent("#path"), /deploy\.yml/);
  assert.deepStrictEqual(p.errors, []);
  await p.close();
});

test("when claude.ai refuses the request to load, the answer is told so at once", async () => {
  const p = await open(TOUR); await p.waitForSelector(".tree .file.off", { state: "attached" });
  await p.evaluate(() => { window.__refuse = true; });
  assert.match((await quick(p, [["read_file", { path: "deploy.yml" }]])).got[0], /^Error: Couldn't load ops\/deploy\.yml from here.*ask_claude_code/);
  await p.close();
});
