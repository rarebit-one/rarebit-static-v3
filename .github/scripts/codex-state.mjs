// Only trust the connector's own summary, never a pasted marker or a reaction.
import { execFileSync } from "node:child_process";

export function evaluate(comments, sha) {
  if (!/^[a-f0-9]{40}$/.test(sha)) throw new Error("Invalid head SHA");
  const summaries = comments.filter(c =>
    c.user?.id === 199175422 && c.user.login === "chatgpt-codex-connector[bot]" &&
    c.user.type === "Bot" && c.performed_via_github_app?.id === 1144995 &&
    c.body?.startsWith("<!-- codex-pull-request-review-summary -->"));
  if (!summaries.length) return "pending";
  if (summaries.length !== 1) throw new Error("Ambiguous Codex summaries");
  const lines = summaries[0].body.split(/\r?\n/);
  const marker = /^<!-- codex-review-state:v1 (\{.*\}) -->$/.exec(lines[1]);
  if (!marker || lines.filter(l => l.includes("codex-review-state:")).length !== 1)
    throw new Error("Unrecognized Codex summary");
  const review = JSON.parse(marker[1]).code_review;
  if (!review || review.commit_sha !== sha) return "pending";
  if (review.status !== "completed") return "pending";
  if (review.has_unresolved_findings === true) return "failure";
  if (review.has_unresolved_findings !== false || typeof review.has_any_findings !== "boolean")
    throw new Error("Incomplete Codex verdict");
  return "success";
}

export function readVerdict(repo, number, sha) {
  if (!/^\d+$/.test(String(number))) throw new Error("Invalid PR number");
  const pages = JSON.parse(execFileSync("gh", ["api", "--paginate", "--slurp",
    `repos/${repo}/issues/${number}/comments?per_page=100`],
    { encoding: "utf8", maxBuffer: 16 * 1024 * 1024 }));
  return evaluate(pages.flat(), sha);
}
