// Pure, side-effect-free logic extracted from auto-land.mjs for testability.
// Imported by auto-land.mjs and scripts/autoland/auto-land.test.mjs.

export const REQUIRED_CONTEXTS = ["Type-check & build", "Link check", "review/clear"];
export const TRUSTED_ASSOC = new Set(["OWNER", "MEMBER", "COLLABORATOR"]);

// statusCheckRollup entries are a union of CheckRun and StatusContext shapes.
// Normalize each to { name, ok } where ok means "succeeded".
export function rollupResult(node) {
  // CheckRun: has __typename "CheckRun", status, conclusion, name
  if (node.__typename === "CheckRun" || node.status !== undefined) {
    const name = node.name;
    const completed = node.status === "COMPLETED";
    const conclusion = (node.conclusion || "").toUpperCase();
    return { name, ok: completed && (conclusion === "SUCCESS" || conclusion === "NEUTRAL") };
  }
  // StatusContext: has context, state
  const name = node.context;
  const state = (node.state || "").toUpperCase();
  return { name, ok: state === "SUCCESS" };
}

export function requiredContextsGreen(rollup) {
  const byName = new Map();
  for (const node of rollup || []) {
    const { name, ok } = rollupResult(node);
    if (!name) continue;
    // AND across duplicate context names: a context that ever failed in this
    // rollup snapshot is not green, even if a later entry for the same name
    // was green (re-run ordering is not guaranteed).
    byName.set(name, (byName.get(name) ?? true) && ok);
  }
  const missing = [];
  for (const ctx of REQUIRED_CONTEXTS) {
    if (byName.get(ctx) !== true) missing.push(ctx);
  }
  return { ok: missing.length === 0, missing };
}

// STOP semantics (A2):
// A trusted STOP comment halts landing.
// It can only be cleared by a trusted /land comment (body matching /^\/land(\s|$)/)
// posted STRICTLY AFTER the STOP.
// - If a trusted STOP has no parseable createdAt, we fail closed (treat as STOP).
// - Commit dates are NOT used (they are author-controlled and skew-vulnerable).
// - Untrusted /land comments never clear a STOP.
// - Bodies like "don't land" or "Landing blocked" that contain STOP are halting,
//   but they are NOT cleared by anything that isn't a strict /land command.
export function hasTrustedStop(comments) {
  // Find the latest trusted STOP comment.
  let latestStopAt = null; // ms since epoch, or "unparseable"
  for (const c of comments) {
    const body = (c.body || "").trim();
    if (!/\bSTOP\b/.test(body)) continue;
    const assoc = (c.authorAssociation || "").toUpperCase();
    if (!TRUSTED_ASSOC.has(assoc)) continue;
    // Trusted STOP found. Check its timestamp.
    const raw = c.createdAt;
    if (!raw) {
      // Missing createdAt on a trusted STOP — fail closed.
      return true;
    }
    const at = new Date(raw).getTime();
    if (!Number.isFinite(at)) {
      // Unparseable timestamp on a trusted STOP — fail closed.
      return true;
    }
    if (latestStopAt === null || at > latestStopAt) {
      latestStopAt = at;
    }
  }

  // No trusted STOP found — no halt.
  if (latestStopAt === null) return false;

  // A trusted STOP exists. Check if a trusted /land comment was posted strictly
  // after it. Only the strict regex /^\/land(\s|$)/ counts.
  const LAND_RE = /^\/land(\s|$)/;
  for (const c of comments) {
    const body = (c.body || "").trim();
    if (!LAND_RE.test(body)) continue;
    const assoc = (c.authorAssociation || "").toUpperCase();
    if (!TRUSTED_ASSOC.has(assoc)) continue;
    const raw = c.createdAt;
    if (!raw) continue; // missing timestamp on a /land — skip it; can't verify order
    const at = new Date(raw).getTime();
    if (!Number.isFinite(at)) continue;
    if (at > latestStopAt) {
      // A trusted /land comment posted after the STOP clears it.
      return false;
    }
  }

  // STOP stands.
  return true;
}
