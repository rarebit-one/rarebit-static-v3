// Tests for the site-freshness safety gate (validate.mjs). The weekly workflow
// opens an AUTO-LAND PR from this script's output, so the gate is the boundary
// between an LLM patch and a change to live public copy. The invariant locked
// here is the heart of Phase 5:
//
//   The ORIGINAL prose of a field note is preserved BYTE-FOR-BYTE. An addendum
//   may only ever APPEND a new "## Update (...)" section; any reconstruction
//   that mutates, reorders, or drops a byte of the original MUST fail (exit 1,
//   nothing written). An append-only addendum PASSES and the original is an
//   exact prefix of the result.
//
// Also locked: a copyEdit whose `find` is absent fails; an off-allowlist URL
// or a blocklisted identifier in proposed copy fails; an empty patch is a
// benign no-op.
//
// Integration cases run the REAL script as a subprocess inside a temp working dir
// laid out like the repo (src/content/field-notes/<slug>.md, src/data/site.ts),
// so it exercises the exact CLI + filesystem path the workflow uses, and the
// real content tree is never touched.

import { addendumError, preservesLiteral } from "./guards.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, cpSync, symlinkSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const VALIDATE = join(here, "validate.mjs");
const FIXTURE_NOTE = join(here, "fixtures", "note.md");
const FIXTURE_SITE = join(here, "fixtures", "site.ts");

const NOTE_SLUG = "a-small-fixture-note";
const ORIGINAL_NOTE = readFileSync(FIXTURE_NOTE, "utf8");
const ORIGINAL_SITE = readFileSync(FIXTURE_SITE, "utf8");

// state.json the drafter would have produced for this fixture repo.
const STATE = {
  generated: "2026-06-11T00:00:00.000Z",
  workflows: ["auto-land.yml", "ci.yml", "field-notes.yml", "site-freshness.yml"],
  pages: ["/", "/how-we-work", "/operations", "/connect", "/field-notes"],
  siteClaims: { benefitsText: ["Agents triage issues, open pull requests, and babysit CI to green. Humans approve the merge."] },
  notes: [{ slug: NOTE_SLUG, title: "A small fixture note (humans merged)", pubDate: "2026-06-01", body: ORIGINAL_NOTE }],
  public: { repos: ["rarebit-static-v3", "standard_ledger"] },
};

// Build a temp working dir laid out like the repo, run validate.mjs with cwd
// there, and report the resulting (possibly mutated) note + site contents.
function runValidate(patch, { state = STATE, corruptReconstruction } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "freshness-"));
  mkdirSync(join(dir, "src", "content", "field-notes"), { recursive: true });
  mkdirSync(join(dir, "src", "data"), { recursive: true });

  const notePath = join(dir, "src", "content", "field-notes", `${NOTE_SLUG}.md`);
  const sitePath = join(dir, "src", "data", "site.ts");
  cpSync(FIXTURE_NOTE, notePath);
  cpSync(FIXTURE_SITE, sitePath);
  if (typeof patch === "function") patch = patch(dir);

  const statePath = join(dir, "state.json");
  const patchPath = join(dir, "patch.json");
  if (state !== null) writeFileSync(statePath, JSON.stringify(state));
  if (patch !== null) writeFileSync(patchPath, JSON.stringify(patch));

  let validator = VALIDATE;
  if (corruptReconstruction) {
    // Valid input always reconstructs cleanly. Simulate a builder regression
    // in a disposable CLI copy, leaving the guard and its caller intact.
    validator = join(dir, "validate.mjs");
    const source = readFileSync(VALIDATE, "utf8");
    const changed = source.replace(/const newContent = (.+);/, (_, value) =>
      `const newContent = ${corruptReconstruction(value)};`);
    assert.notEqual(changed, source, "expected to modify the reconstruction");
    writeFileSync(validator, changed);
    cpSync(join(here, "guards.mjs"), join(dir, "guards.mjs"));
    symlinkSync(join(here, "../../node_modules"), join(dir, "node_modules"), "dir");
  }
  const res = spawnSync("node", [validator, "state.json", "patch.json"], {
    cwd: dir,
    encoding: "utf8",
  });

  const note = existsSync(notePath) ? readFileSync(notePath, "utf8") : null;
  const site = existsSync(sitePath) ? readFileSync(sitePath, "utf8") : null;
  rmSync(dir, { recursive: true, force: true });
  return { code: res.status, stderr: res.stderr, stdout: res.stdout, note, site };
}

// --- THE LOCK: append-only addendum passes and preserves the prose ---------
test("append-only addendum PASSES and keeps the original byte-for-byte", () => {
  const { code, stderr, note } = runValidate({
    copyEdits: [],
    addenda: [
      {
        slug: NOTE_SLUG,
        addendum:
          "When this was written, humans clicked merge. Since then, reviewed PRs auto-land — see [/how-we-work](/how-we-work).",
        why: "auto-land.yml now exists, so the humans-merge framing has drifted.",
      },
    ],
  });
  assert.equal(code, 0, `expected pass; stderr: ${stderr}`);
  // The byte-for-byte invariant, asserted in the test itself:
  assert.ok(note.startsWith(ORIGINAL_NOTE), "original prose must be an exact prefix of the result");
  // And the appended tail is exactly a new Update section.
  const tail = note.slice(ORIGINAL_NOTE.length);
  assert.match(tail, /^\n\n## Update \(\d{4}-\d{2}-\d{2}\)\n\n/);
  assert.match(tail, /reviewed PRs auto-land/);
});

test("the addendum lock checks original bytes and appended bytes independently", () => {
  const heading = "## Update (2026-06-11)";
  const tail = `\n\n${heading}\n\nAn update.\n`;
  const check = (content) => addendumError(ORIGINAL_NOTE, content, heading, "An update.");
  assert.equal(check(ORIGINAL_NOTE + tail), undefined);
  assert.match(check("!" + ORIGINAL_NOTE.slice(1) + tail), /original prose/);
  assert.match(check(ORIGINAL_NOTE + tail + "!"), /unexpected content/);
});

test("literal preservation checks both delimiters after a change in length", () => {
  const span = (start, end) => ({ getStart: () => start, end });
  const before = span(5, 12);
  assert.equal(preservesLiteral(before, span(5, 10), -2), true);
  assert.equal(preservesLiteral(before, undefined, -2), false);
  assert.equal(preservesLiteral(before, span(4, 10), -2), false);
  assert.equal(preservesLiteral(before, span(5, 11), -2), false);
});

// --- copyEdit happy path ----------------------------------------------------
test("a copyEdit whose find exists is applied verbatim", () => {
  const { code, site } = runValidate({
    copyEdits: [
      {
        file: "src/data/site.ts",
        find: "Humans approve the merge.",
        replace: "Reviewed PRs auto-land.",
        why: "auto-land.yml exists now.",
      },
    ],
    addenda: [],
  });
  assert.equal(code, 0);
  assert.match(site, /Reviewed PRs auto-land\./);
  assert.ok(!site.includes("Humans approve the merge."), "stale copy must be replaced");
});

const edit = { file: "src/data/site.ts", find: "Humans approve the merge.", replace: "Reviewed PRs auto-land." };

for (const [name, corruptReconstruction, reason] of [
  ["altered original", (value) => `"!" + ${value}`, /would not preserve the original prose byte-for-byte/],
  ["extra suffix", (value) => `${value} + "!"`, /appended unexpected content/],
]) {
  test(`validator rejects a faulty addendum reconstruction (${name}) before writing`, () => {
    const { code, stderr, note, site } = runValidate(
      { addenda: [{ slug: NOTE_SLUG, addendum: "An update." }], copyEdits: [edit] },
      { corruptReconstruction },
    );
    assert.equal(code, 1, stderr);
    assert.match(stderr, reason);
    assert.equal(note, ORIGINAL_NOTE);
    assert.equal(site, ORIGINAL_SITE);
  });
}

for (const [name, target] of [
  ["traversal to AGENTS.md", "src/pages/../../AGENTS.md"],
  ["absolute path", null],
  ["another TypeScript file", "src/pages/other.ts"],
  ["backslashes", "src\\data\\site.ts"],
  ["URL encoding", "src/data/site%2Ets"],
  ["normalised alias", "src/data/../data/site.ts"],
]) {
  test(`copyEdit rejects ${name} without logging the proposed path`, () => {
    let file;
    const { code, stderr, site } = runValidate((dir) => {
      mkdirSync(join(dir, "src", "pages"));
      file = target ?? join(dir, edit.file);
      // Give each target real, editable content so missing files cannot mask a bypass.
      if (target) cpSync(FIXTURE_SITE, join(dir, target));
      return { copyEdits: [{ ...edit, file }] };
    });
    assert.equal(code, 1);
    // An alias rejected only by realpath must not satisfy the spelling check.
    assert.match(stderr, /target must be exactly src\/data\/site\.ts/);
    assert.ok(!stderr.includes(file));
    assert.equal(site, ORIGINAL_SITE);
  });
}

test("copyEdit rejects a symlink redirecting site.ts", () => {
  const { code, stderr, site } = runValidate((dir) => {
    const path = join(dir, edit.file);
    rmSync(path);
    cpSync(FIXTURE_SITE, join(dir, "other.ts"));
    symlinkSync("../../other.ts", path);
    return { copyEdits: [edit] };
  });
  assert.equal(code, 1);
  assert.match(stderr, /must not be redirected by a symlink/);
  assert.equal(site, ORIGINAL_SITE);
});

for (const [name, replace, reason] of [
  ["quote breakout into concatenation", 'hi" + process.env.X + "', /enclosing string value/],
  ["invalid module syntax", "bad \\uXYZ", /valid TypeScript module/],
  ["backtick", "text`", /inside a string value/],
  ["template substitution", "${value}", /inside a string value/],
]) {
  test(`copyEdit rejects ${name} and rolls back earlier edits`, () => {
    const { code, stderr, site } = runValidate({
      copyEdits: [edit, { ...edit, find: edit.replace, replace }],
    });
    assert.equal(code, 1);
    assert.match(stderr, reason);
    assert.equal(site, ORIGINAL_SITE);
  });
}

test("copyEdit rejects code outside a string value", () => {
  const { code, stderr, site } = runValidate({
    copyEdits: [{ ...edit, find: "export const", replace: "export let" }],
  });
  assert.equal(code, 1);
  assert.match(stderr, /inside a string value/);
  assert.equal(site, ORIGINAL_SITE);
});

test("copyEdit accepts legitimate site.ts copy with escaped quotes only", () => {
  const replace = 'Reviewed PRs \\"auto-land\\".';
  const { code, site } = runValidate({ copyEdits: [{ ...edit, replace }] });
  assert.equal(code, 0);
  assert.equal(site, ORIGINAL_SITE.replace(edit.find, replace));

  const unescaped = runValidate({ copyEdits: [{ ...edit, replace: 'Reviewed PRs "auto-land".' }] });
  assert.equal(unescaped.code, 1);
  assert.equal(unescaped.site, ORIGINAL_SITE);
});

// --- copyEdit whose find is absent → FAIL -----------------------------------
test("a copyEdit whose find is absent FAILS and writes nothing", () => {
  const { code, site, note } = runValidate({
    copyEdits: [
      {
        file: "src/data/site.ts",
        find: "this string is not in the file at all",
        replace: "whatever",
        why: "—",
      },
    ],
    addenda: [],
  });
  assert.equal(code, 1);
  assert.equal(site, ORIGINAL_SITE, "site.ts must be untouched on failure");
  assert.equal(note, ORIGINAL_NOTE, "note must be untouched on failure");
});

// --- a rejected find is named in the log (#610) ------------------------------
test("a rejected find is logged JSON-escaped with its target file", () => {
  const find = 'Humans approve\tthe "merge".';
  const { code, stderr } = runValidate({
    copyEdits: [{ file: "src/data/site.ts", find, replace: "whatever", why: "—" }],
    addenda: [],
  });
  assert.equal(code, 1);
  assert.ok(stderr.includes('not present verbatim in "src/data/site.ts"'), stderr);
  assert.ok(stderr.includes(`rejected find: ${JSON.stringify(find)}`), stderr);
  assert.doesNotMatch(stderr, /truncated/);
});

test("a long rejected find is truncated in the log", () => {
  const find = "x".repeat(450);
  const { code, stderr } = runValidate({
    copyEdits: [{ file: "src/data/site.ts", find, replace: "whatever", why: "—" }],
    addenda: [],
  });
  assert.equal(code, 1);
  assert.ok(stderr.includes(`rejected find: ${JSON.stringify("x".repeat(200))}… (truncated; 450 chars)`), stderr);
  assert.ok(!stderr.includes("x".repeat(201)), "the log must not carry the full find");
});

// --- off-allowlist URL in an addendum → FAIL --------------------------------
test("an off-allowlist URL in an addendum FAILS", () => {
  const { code, note } = runValidate({
    copyEdits: [],
    addenda: [{ slug: NOTE_SLUG, addendum: "See more at https://evil.example.com/leak.", why: "—" }],
  });
  assert.equal(code, 1);
  assert.equal(note, ORIGINAL_NOTE, "note must be untouched on failure");
});

// --- blocklisted identifier in proposed copy → FAIL -------------------------
test("a blocklisted identifier in a copyEdit replace FAILS", () => {
  const { code, site } = runValidate(
    {
      copyEdits: [
        {
          file: "src/data/site.ts",
          find: "Humans approve the merge.",
          replace: "We shipped big things for acme-payments this week.",
          why: "—",
        },
      ],
      addenda: [],
    },
    { state: { ...STATE, blocklist: ["acme-payments", "octocat"] } }
  );
  assert.equal(code, 1);
  assert.equal(site, ORIGINAL_SITE, "site.ts must be untouched when a client name leaks");
});

// --- dead internal link in an addendum → FAIL -------------------------------
test("a dead internal link in an addendum FAILS", () => {
  const { code } = runValidate({
    copyEdits: [],
    addenda: [{ slug: NOTE_SLUG, addendum: "See [the future](/field-notes/does-not-exist/).", why: "—" }],
  });
  assert.equal(code, 1);
});

// --- empty patch → benign no-op ---------------------------------------------
test("an empty patch is a no-op (exit 0, nothing written)", () => {
  const { code, note, site, stdout } = runValidate({ copyEdits: [], addenda: [] });
  assert.match(stdout, /empty patch/);
  assert.equal(code, 0);
  assert.equal(note, ORIGINAL_NOTE);
  assert.equal(site, ORIGINAL_SITE);
});

for (const [name, state, patch] of [
  ["state", null, { copyEdits: [edit] }],
  ["patch", STATE, null],
]) {
  test(`missing ${name} input skips validation`, () => {
    const { code, site, stdout } = runValidate(patch, { state });
    assert.equal(code, 0);
    assert.match(stdout, /absent/);
    assert.equal(site, ORIGINAL_SITE);
  });
}

test("non-array edit lists are ignored", () => {
  const { code, stdout } = runValidate({ copyEdits: edit, addenda: "none" });
  assert.equal(code, 0);
  assert.match(stdout, /empty patch/);
});

test("root, note index and org links work without page or public repo inventories", () => {
  const replace = "[home](/) [notes](/field-notes/) https://github.com/rarebit-one/standard_ledger";
  const { code, site } = runValidate({ copyEdits: [{ ...edit, replace }] }, { state: { blocklist: ["ho"] } });
  assert.equal(code, 0);
  assert.equal(site, ORIGINAL_SITE.replace(edit.find, replace));
});

for (const [name, path, patch, reason] of [
  ["site", edit.file, { copyEdits: [edit] }, /must exist/],
  ["note", `src/content/field-notes/${NOTE_SLUG}.md`, { addenda: [{ slug: NOTE_SLUG, addendum: "Update" }] }, /no note file/],
]) {
  test(`a missing ${name} file fails with a validation error`, () => {
    const { code, stderr } = runValidate((dir) => {
      rmSync(join(dir, path));
      return patch;
    });
    assert.equal(code, 1);
    assert.match(stderr, reason);
  });
}

for (const [name, source, find, reason] of [
  ["script without exports or imports", 'const text = "old";', "old", /valid TypeScript module/],
  ["opening delimiter", 'export const text = "old";', '"old', /inside a string value/],
  ["closing delimiter", 'export const text = "old";', 'old"', /inside a string value/],
  ["property name", 'export const data = { "old": "value" };', "old", /inside a string value/],
  ["non-data initializer", 'export enum Status { Key = "old" }', "old", /inside a string value/],
  ["expression operand", 'export const text = "old" + "value";', "old", /inside a string value/],
  ["numeric value", 'export const count = 123;', "2", /inside a string value/],
]) {
  test(`copyEdit rejects a ${name}`, () => {
    const { code, stderr, site } = runValidate((dir) => {
      writeFileSync(join(dir, edit.file), source);
      return { copyEdits: [{ ...edit, find, replace: "3" }] };
    });
    assert.equal(code, 1);
    assert.match(stderr, reason);
    assert.equal(site, source);
  });
}

test("copyEdit accepts array elements and variable initializers with known links", () => {
  const source = 'export const list = ["first"]; export const text = "second";';
  const links = `[home](/) [contact](/connect/) [note](/field-notes/${NOTE_SLUG}/) https://rarebit.one`;
  const repo = "https://github.com/rarebit-one/standard_ledger";
  const { code, site } = runValidate((dir) => {
    writeFileSync(join(dir, edit.file), source);
    return { copyEdits: [{ ...edit, find: "first", replace: links }, { ...edit, find: "second", replace: repo }] };
  });
  assert.equal(code, 0);
  assert.equal(site, source.replace("first", links).replace("second", repo));
});

const noteEdit = { slug: NOTE_SLUG, addendum: "Update" };
for (const [name, patch, reason] of [
  ["copy edit count", { copyEdits: Array(9).fill(edit) }, /too many copyEdits/],
  ["addendum count", { addenda: Array(5).fill(noteEdit) }, /too many addenda/],
  ["file type", { copyEdits: [{ ...edit, file: 1 }] }, /missing file/],
  ["find type", { copyEdits: [{ ...edit, find: 1 }] }, /missing file/],
  ["replace type", { copyEdits: [{ ...edit, replace: 1 }] }, /missing file/],
  ["empty find", { copyEdits: [{ ...edit, find: "" }] }, /empty find/],
  ["find length", { copyEdits: [{ ...edit, find: "x".repeat(601) }] }, /find on .* too long/],
  ["replacement length", { copyEdits: [{ ...edit, replace: "x".repeat(801) }] }, /replace on .* too long/],
  ["slug type", { addenda: [{ ...noteEdit, slug: 1 }] }, /missing slug/],
  ["addendum type", { addenda: [{ ...noteEdit, addendum: 1 }] }, /missing slug/],
  ["unknown slug", { addenda: [{ ...noteEdit, slug: "unknown" }] }, /unknown note/],
  ["empty addendum", { addenda: [{ ...noteEdit, addendum: " " }] }, /is empty/],
  ["addendum length", { addenda: [{ ...noteEdit, addendum: "x".repeat(1501) }] }, /too long/],
  ["email", { copyEdits: [{ ...edit, replace: "contact@example.org" }] }, /email address/],
  ["handle", { copyEdits: [{ ...edit, replace: "@example" }] }, /@handle/],
  ["unknown repo", { copyEdits: [{ ...edit, replace: "https://github.com/rarebit-one/unknown" }] }, /known public/],
  ["unknown page", { copyEdits: [{ ...edit, replace: "[missing](/missing)" }] }, /unknown internal path/],
  ["unknown bare note", { copyEdits: [{ ...edit, replace: "/field-notes/missing/" }] }, /unknown field note/],
]) {
  test(`freshness gate rejects invalid input (${name})`, () => {
    const { code, stderr, site, note } = runValidate(patch);
    assert.equal(code, 1);
    assert.match(stderr, reason);
    assert.equal(site, ORIGINAL_SITE);
    assert.equal(note, ORIGINAL_NOTE);
  });
}
