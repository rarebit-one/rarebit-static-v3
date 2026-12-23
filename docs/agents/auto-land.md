# Gated auto-land

Moved verbatim from the old `CLAUDE.md` ("Gated auto-land"); the workspace merge rule is cited as **Rule 5** (merge on green), since the workspace `AGENTS.md` no longer numbers it #7. The invariants are summarised in [`AGENTS.md`](../../AGENTS.md).

## Gated auto-land (in-repo automation of Rule 5)

PRs in this repo auto-merge once reviewed + green, with no manual merge step at all. This
**aligns with** workspace `AGENTS.md` Rule 5 (merge autonomously once required CI is green,
mergeable, and any required review is satisfied) — it just *automates* that merge here via repo
settings + workflows instead of an agent invoking `/ship`/`/land`. The wider workspace reaches the
same outcome (autonomous merge on green); this repo wires it into the repo's settings + CI so it
happens with zero human or agent intervention. Tracked in issue #29.

- **Review verdict** runs trusted base code under `pull_request_target`. It reads the
  GitHub Codex connector summary for up to eight minutes and requires a completed
  review with no unresolved findings for the exact PR head. The app and bot IDs,
  marker format and verdict checks live in `.github/scripts/codex-state.mjs`.
  Missing, stale or ambiguous evidence fails closed. Enable automatic Codex reviews
  on each push. If needed, request `@codex review` and rerun the verdict workflow
  after it finishes. The sweeper also verifies the live summary before merging.
  Only this trusted workflow publishes `review/clear`. Supplementary local model
  reviews have no merge authority. Content generation still uses its own API key.
- **`.github/workflows/auto-land.yml`** (+ `.github/scripts/auto-land.mjs`) — the event-driven
  sweeper. A PR is eligible iff it has label `auto-land`, is not a draft, lacks `hold`/
  `no-auto-land`, has no trusted `STOP` comment in force (see below), is `MERGEABLE`, and has
  ALL required contexts green: **`Type-check & build`**, **`Link check`**, **`review/clear`**
  (advisory **`Lighthouse (advisory)`** is intentionally NOT required). Eligibility keys on the
  **label**, not author identity. Merges (squash + delete-branch) use a **non-ambient** token so
  downstream CI/deploy `workflow_run` jobs fire, resolved by the precedence **`rarebit-one` App
  installation token → `AUTOLAND_PAT` → `GITHUB_TOKEN`**. The App rung (org var
  `RELEASE_BOT_CLIENT_ID` + org secret `RELEASE_BOT_PRIVATE_KEY`) never expires and is the normal
  path; the PAT is a retained fallback, no longer required. The `GITHUB_TOKEN` rung fires **no
  `push` event**, so it is a last-resort degradation that announces itself with a `::warning::`
  and a job-summary block naming the deploys that will not run — never a silent success.
  **DRY-RUN unless repo var `AUTOLAND_LIVE == "true"`** — until flipped, it logs `would land #N`
  and merges nothing.
- **`scripts/autoland/enable.sh`** — the ONE place repo-settings changes are described (labels +
  `main` branch protection requiring the three contexts above, `required_pull_request_reviews:
  null`, `required_conversation_resolution: true`). Run once by a human after `AUTOLAND_PAT` is
  set; it is never executed by any workflow. The go-live one-liner
  (`gh variable set AUTOLAND_LIVE --body true`) lives at its bottom.
- **`field-notes.yml`** rides this lane: instead of pushing the weekly note to main, it opens an
  `auto-land` PR (branch `field-notes/<slug>`, pushed + created via `AUTOLAND_PAT`) so CI +
  `review/clear` run, then the sweeper merges it.

### STOP semantics

A trusted STOP comment (from an `OWNER`, `MEMBER`, or `COLLABORATOR`) halts landing until a
trusted `/land` comment (body matching `/^\/land(\s|$)/`, strict prefix) is posted **strictly
after** the STOP. Key points:

- Pushing a commit does **not** clear a STOP. Only a trusted `/land` comment can.
- The `/land` must be strictly newer than the STOP (by `createdAt` timestamp); same-time does not
  clear.
- Untrusted `/land` comments (from non-trusted authors) have no effect.
- Freeform bodies like "don't land" or "Landing blocked" that contain `STOP` halt merging, but
  they are not cleared by anything other than a strict `/land` command from a trusted author.
- If a trusted STOP has a missing or unparseable `createdAt`, the sweeper fails closed (treats it
  as an active STOP).
- Multiple STOPs: the latest one wins; a `/land` must be posted after the latest STOP to clear it.

**Future agents: do NOT "fix" `auto-land.yml` or `field-notes.yml`'s PR-path (or this section) as
a Rule 5 governance violation.** It is the intended automation of Rule 5's autonomous-merge
policy for this repo, not a contradiction of it. If you think it's wrong, raise it with the owner
via issue #29 — don't revert it.
