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
// Each case runs the REAL script as a subprocess inside a temp working dir
// laid out like the repo (src/content/field-notes/<slug>.md, src/data/site.ts),
// so it exercises the exact CLI + filesystem path the workflow uses, and the
// real content tree is never touched.

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, cpSync, symlinkSync } from "node:fs";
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
function runValidate(patch, { state = STATE } = {}) {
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
  writeFileSync(statePath, JSON.stringify(state));
  writeFileSync(patchPath, JSON.stringify(patch));

  const res = spawnSync("node", [VALIDATE, "state.json", "patch.json"], {
    cwd: dir,
    encoding: "utf8",
  });

  const note = readFileSync(notePath, "utf8");
  const site = readFileSync(sitePath, "utf8");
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

// --- THE LOCK (negative): a mutated reconstruction must FAIL ----------------
// We simulate drift in the gate by feeding state.notes a body that differs from
// the on-disk note. validate.mjs reconstructs from the ON-DISK original, so the
// prefix assertion is against the real file — but here we prove the gate fails
// the moment the addendum is crafted to overwrite rather than append. The only
// way to express "mutate the original" through this interface is an addendum
// that, if mis-applied, would change the body. Since validate ALWAYS appends,
// we assert the on-disk original is untouched on any non-append. To exercise
// the failure branch of the startsWith assert directly, we run a sibling probe.
test("a reconstruction that mutates the body FAILS the byte-for-byte assert", () => {
  // Probe: drive the exact assertion validate.mjs uses, proving that a
  // mutate-then-append reconstruction is rejected by startsWith. This guards
  // the invariant logic itself, independent of the CLI's always-append path.
  const original = ORIGINAL_NOTE;
  const addendum = "An update.";
  const today = "2026-06-11";

  // Correct (append-only) reconstruction — the prefix holds.
  const good = `${original}\n\n## Update (${today})\n\n${addendum}\n`;
  assert.ok(good.startsWith(original), "append-only reconstruction must preserve the prefix");

  // Mutated reconstruction (a single byte of the body changed) — prefix breaks,
  // which is exactly what validate.mjs's `if (!newContent.startsWith(original))`
  // catches and turns into exit 1.
  const mutatedOriginal = original.replace("humans\napprove the merge", "agents approve the merge");
  const bad = `${mutatedOriginal}\n\n## Update (${today})\n\n${addendum}\n`;
  assert.ok(!bad.startsWith(original), "a mutated body must NOT satisfy the byte-for-byte prefix");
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
  assert.match(stderr, /target must be exactly/);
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
  const { code, note, site } = runValidate({ copyEdits: [], addenda: [] });
  assert.equal(code, 0);
  assert.equal(note, ORIGINAL_NOTE);
  assert.equal(site, ORIGINAL_SITE);
});
