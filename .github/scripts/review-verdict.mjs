import { execFileSync } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import { readVerdict } from "./codex-state.mjs";

const { GITHUB_REPOSITORY: repo, SHA, PR, GITHUB_SERVER_URL, GITHUB_RUN_ID } = process.env;
function report(state, description) {
  execFileSync("gh", ["api", "--silent", "--method", "POST", `repos/${repo}/statuses/${SHA}`,
    "-f", "context=review/clear", "-f", "state=" + state, "-f", "description=" + description,
    "-f", `target_url=${GITHUB_SERVER_URL}/${repo}/actions/runs/${GITHUB_RUN_ID}`]);
}

try {
  report("pending", "Waiting for Codex on this commit");
  const deadline = Date.now() + 8 * 60_000;
  let state;
  do {
    state = readVerdict(repo, PR, SHA);
    if (state !== "pending") break;
    await sleep(15000);
  } while (Date.now() < deadline);
  if (state === "success") {
    report("success", "Codex completed with no unresolved findings");
  } else {
    report("failure", state === "pending" ? "No completed Codex review for this commit" : "Unresolved Codex findings");
    process.exitCode = 1;
  }
} catch {
  process.exitCode = 1;
  console.error("Unable to read Codex evidence or publish review status.");
  try {
    report("failure", "Could not verify Codex review");
  } catch {
    console.error("GitHub rejected the failure status. Check the workflow token and API availability.");
  }
}
