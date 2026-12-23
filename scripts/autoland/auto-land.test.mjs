import { test } from "node:test";
import assert from "node:assert/strict";
import { requiredContextsGreen, hasTrustedStop, rollupResult } from "../../.github/scripts/auto-land-logic.mjs";

// --- helpers ----------------------------------------------------------------

function checkRun(name, conclusion = "SUCCESS", status = "COMPLETED") {
  return { __typename: "CheckRun", name, status, conclusion };
}

function statusContext(name, state = "SUCCESS") {
  return { context: name, state };
}

function comment(body, authorAssociation = "OWNER", createdAt = "2024-01-01T00:00:00Z") {
  return { body, authorAssociation, createdAt };
}

const T0 = "2024-01-01T10:00:00Z"; // earlier
const T1 = "2024-01-01T11:00:00Z"; // later
const T2 = "2024-01-01T12:00:00Z"; // even later

// --- rollupResult -----------------------------------------------------------

test("rollupResult: CheckRun COMPLETED/SUCCESS => ok", () => {
  assert.deepEqual(rollupResult(checkRun("ci", "SUCCESS")), { name: "ci", ok: true });
});

test("rollupResult: CheckRun COMPLETED/NEUTRAL => ok", () => {
  assert.deepEqual(rollupResult(checkRun("ci", "NEUTRAL")), { name: "ci", ok: true });
});

test("rollupResult: CheckRun COMPLETED/FAILURE => not ok", () => {
  assert.deepEqual(rollupResult(checkRun("ci", "FAILURE")), { name: "ci", ok: false });
});

test("rollupResult: CheckRun IN_PROGRESS => not ok (not completed)", () => {
  assert.deepEqual(rollupResult({ __typename: "CheckRun", name: "ci", status: "IN_PROGRESS", conclusion: null }), { name: "ci", ok: false });
});

test("rollupResult: StatusContext SUCCESS => ok", () => {
  assert.deepEqual(rollupResult(statusContext("review/clear", "SUCCESS")), { name: "review/clear", ok: true });
});

test("rollupResult: StatusContext PENDING => not ok", () => {
  assert.deepEqual(rollupResult(statusContext("review/clear", "PENDING")), { name: "review/clear", ok: false });
});

test("rollupResult: StatusContext FAILURE => not ok", () => {
  assert.deepEqual(rollupResult(statusContext("review/clear", "FAILURE")), { name: "review/clear", ok: false });
});

// --- requiredContextsGreen --------------------------------------------------

test("all required contexts green => ok", () => {
  const rollup = [
    checkRun("Type-check & build"),
    checkRun("Link check"),
    statusContext("review/clear"),
  ];
  const { ok, missing } = requiredContextsGreen(rollup);
  assert.equal(ok, true);
  assert.deepEqual(missing, []);
});

test("missing context => not green", () => {
  const rollup = [
    checkRun("Type-check & build"),
    // Link check absent
    statusContext("review/clear"),
  ];
  const { ok, missing } = requiredContextsGreen(rollup);
  assert.equal(ok, false);
  assert.ok(missing.includes("Link check"));
});

test("advisory context does not block", () => {
  const rollup = [
    checkRun("Type-check & build"),
    checkRun("Link check"),
    statusContext("review/clear"),
    checkRun("Lighthouse (advisory)", "FAILURE"),
  ];
  const { ok } = requiredContextsGreen(rollup);
  assert.equal(ok, true);
});

test("A1: duplicate context red-then-green => not green (AND semantics)", () => {
  // First entry red, second entry green — a masked earlier failure must NOT pass.
  const rollup = [
    checkRun("Type-check & build", "FAILURE"),
    checkRun("Type-check & build", "SUCCESS"), // later green should not mask earlier red
    checkRun("Link check"),
    statusContext("review/clear"),
  ];
  const { ok, missing } = requiredContextsGreen(rollup);
  assert.equal(ok, false);
  assert.ok(missing.includes("Type-check & build"));
});

test("A1: duplicate context green-then-red => not green (AND semantics)", () => {
  const rollup = [
    checkRun("Type-check & build", "SUCCESS"),
    checkRun("Type-check & build", "FAILURE"), // later red must keep it not-green
    checkRun("Link check"),
    statusContext("review/clear"),
  ];
  const { ok, missing } = requiredContextsGreen(rollup);
  assert.equal(ok, false);
  assert.ok(missing.includes("Type-check & build"));
});

test("A1: duplicate context green-then-green => green (AND semantics)", () => {
  const rollup = [
    checkRun("Type-check & build", "SUCCESS"),
    checkRun("Type-check & build", "SUCCESS"),
    checkRun("Link check"),
    statusContext("review/clear"),
  ];
  const { ok } = requiredContextsGreen(rollup);
  assert.equal(ok, true);
});

test("empty rollup => not green (all missing)", () => {
  const { ok, missing } = requiredContextsGreen([]);
  assert.equal(ok, false);
  assert.equal(missing.length, 3);
});

test("null rollup => not green", () => {
  const { ok } = requiredContextsGreen(null);
  assert.equal(ok, false);
});

// --- hasTrustedStop ---------------------------------------------------------

test("no comments => no stop", () => {
  assert.equal(hasTrustedStop([]), false);
});

test("STOP with no /land => stop", () => {
  assert.equal(hasTrustedStop([
    comment("STOP — do not land", "OWNER", T0),
  ]), true);
});

test("trusted /land after STOP => clear", () => {
  assert.equal(hasTrustedStop([
    comment("STOP — do not land", "OWNER", T0),
    comment("/land", "OWNER", T1),
  ]), false);
});

test("/land before STOP => stop (order matters)", () => {
  assert.equal(hasTrustedStop([
    comment("/land", "OWNER", T0),
    comment("STOP — do not land", "OWNER", T1),
  ]), true);
});

test("/land at same time as STOP => stop (must be strictly after)", () => {
  assert.equal(hasTrustedStop([
    comment("STOP — do not land", "OWNER", T0),
    comment("/land", "OWNER", T0), // same timestamp
  ]), true);
});

test("untrusted /land after STOP => stop (not cleared)", () => {
  assert.equal(hasTrustedStop([
    comment("STOP — do not land", "OWNER", T0),
    comment("/land", "NONE", T1),
  ]), true);
});

test("untrusted STOP is ignored", () => {
  assert.equal(hasTrustedStop([
    comment("STOP — do not land", "NONE", T0),
  ]), false);
});

test("untrusted STOP with trusted /land after => no stop (untrusted STOP ignored)", () => {
  assert.equal(hasTrustedStop([
    comment("STOP — do not land", "NONE", T0),
    comment("/land", "OWNER", T1),
  ]), false);
});

test("'don't land' body does NOT clear a STOP", () => {
  assert.equal(hasTrustedStop([
    comment("STOP — do not land", "OWNER", T0),
    comment("don't land", "OWNER", T1),
  ]), true);
});

test("'Landing blocked' body does NOT clear a STOP", () => {
  assert.equal(hasTrustedStop([
    comment("STOP — do not land", "OWNER", T0),
    comment("Landing blocked due to incident", "OWNER", T1),
  ]), true);
});

test("/land comment that also contains STOP does NOT clear", () => {
  // e.g. "STOP /land" or "/land STOP" — the STOP regex matches; it must win
  // over any /land interpretation because the comment is itself a stop too.
  assert.equal(hasTrustedStop([
    comment("STOP — do not land", "OWNER", T0),
    comment("STOP /land", "OWNER", T1), // has STOP + /land — counts as a new STOP
  ]), true);
});

test("future-dated commits are irrelevant (commit dates not used)", () => {
  // If we used commit dates, a future commit would silence the STOP.
  // With the new semantics, only /land clears, so this STOP must still hold.
  // We test hasTrustedStop directly — it has no concept of commits.
  const comments = [
    comment("STOP — do not land", "OWNER", T0),
    // No /land comment — STOP stands regardless of any commit timestamp.
  ];
  assert.equal(hasTrustedStop(comments), true);
});

test("A2: missing createdAt on a trusted STOP fails closed", () => {
  const c = { body: "STOP", authorAssociation: "OWNER", createdAt: undefined };
  assert.equal(hasTrustedStop([c]), true);
});

test("A2: null createdAt on a trusted STOP fails closed", () => {
  const c = { body: "STOP", authorAssociation: "OWNER", createdAt: null };
  assert.equal(hasTrustedStop([c]), true);
});

test("A2: empty string createdAt on a trusted STOP fails closed (unparseable)", () => {
  const c = { body: "STOP", authorAssociation: "OWNER", createdAt: "" };
  assert.equal(hasTrustedStop([c]), true);
});

test("A2: trusted /land with missing createdAt is skipped (order unverifiable)", () => {
  // The /land has no timestamp — cannot prove it was after the STOP.
  assert.equal(hasTrustedStop([
    comment("STOP — do not land", "OWNER", T0),
    { body: "/land", authorAssociation: "OWNER", createdAt: undefined },
  ]), true);
});

test("multiple STOPs: latest wins; /land must be after the latest", () => {
  assert.equal(hasTrustedStop([
    comment("STOP first", "OWNER", T0),
    comment("/land", "OWNER", T1), // clears T0 STOP
    comment("STOP second", "OWNER", T2), // new STOP after the /land
  ]), true); // STOP at T2 is not cleared

  assert.equal(hasTrustedStop([
    comment("STOP first", "OWNER", T0),
    comment("STOP second", "OWNER", T1),
    comment("/land", "OWNER", T2), // after both STOPs
  ]), false); // cleared
});

test("MEMBER and COLLABORATOR are trusted associations", () => {
  assert.equal(hasTrustedStop([comment("STOP", "MEMBER", T0)]), true);
  assert.equal(hasTrustedStop([comment("STOP", "COLLABORATOR", T0)]), true);
});

test("trusted /land variants: /land with trailing whitespace clears", () => {
  assert.equal(hasTrustedStop([
    comment("STOP", "OWNER", T0),
    comment("/land   ", "OWNER", T1),
  ]), false);
});

test("partial /land substring does not clear (strict prefix regex)", () => {
  // "/lander" or "re/land" should not match /^\/land(\s|$)/
  assert.equal(hasTrustedStop([
    comment("STOP", "OWNER", T0),
    comment("/lander please", "OWNER", T1),
  ]), true);
  assert.equal(hasTrustedStop([
    comment("STOP", "OWNER", T0),
    comment("re/land", "OWNER", T1),
  ]), true);
});
