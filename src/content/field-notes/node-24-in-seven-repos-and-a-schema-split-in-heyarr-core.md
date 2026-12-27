---
title: "Node 24 in seven repos, and a schema split in heyarr-core"
description: "Seven Node 24 PRs, a nine-PR schema split in heyarr-core, rack bumps in six gems, and three standard_flags releases."
pubDate: 2026-12-14T12:57:10+08:00
---

## Node 24, seven times

The same PR title, "Standardize on Node 24", landed in seven repositories: [.github](https://github.com/rarebit-one/.github/pull/215), [harness-kernel](https://github.com/rarebit-one/harness-kernel/pull/160), [pwa-kit](https://github.com/rarebit-one/pwa-kit/pull/7), [storybook-inertia](https://github.com/rarebit-one/storybook-inertia/pull/30), [void-which-binds-web](https://github.com/rarebit-one/void-which-binds-web/pull/19), [heyarr-tizen](https://github.com/rarebit-one/heyarr-tizen/pull/17) and [rarebit-static-v3](https://github.com/rarebit-one/rarebit-static-v3/pull/981). An agent opened each one, and a human reviewed each one.

In the same repo as the last of those, [PR 982](https://github.com/rarebit-one/rarebit-static-v3/pull/982) switched the required review/clear gate to Codex GitHub reviews. That repository builds this site, so the gate now applies to the PRs that produce this page.

## heyarr-core: the split schema

Most of the week in [heyarr-core](https://github.com/rarebit-one/heyarr-core) went into one tracked piece of work, issue 975, which ran as a numbered sequence of PRs:

- [PR 994](https://github.com/rarebit-one/heyarr-core/pull/994) added fabric and personal schema baselines taken from the legacy head.
- [PR 995](https://github.com/rarebit-one/heyarr-core/pull/995) adopts a legacy database by stamping those baselines.
- [PR 996](https://github.com/rarebit-one/heyarr-core/pull/996) added an adoption rehearsal that runs against database copies.
- [PR 1000](https://github.com/rarebit-one/heyarr-core/pull/1000) keeps the rehearsal report when an informational count fails.
- [PR 1001](https://github.com/rarebit-one/heyarr-core/pull/1001) moved the media catalogue's peer routes behind the service.
- [PR 1002](https://github.com/rarebit-one/heyarr-core/pull/1002) chooses one schema set per binary, in one place.
- [PR 1003](https://github.com/rarebit-one/heyarr-core/pull/1003) added the split schema set, with a fence against legacy binaries.
- [PR 1004](https://github.com/rarebit-one/heyarr-core/pull/1004) taught recovery and the system report to read a split schema.
- [PR 1005](https://github.com/rarebit-one/heyarr-core/pull/1005) runs Mnemosyne on its own fabric and personal chains. It is marked as a breaking change.

Four smaller PRs went in alongside the sequence. [PR 1007](https://github.com/rarebit-one/heyarr-core/pull/1007) gives each /system read its own probe budget. [PR 1008](https://github.com/rarebit-one/heyarr-core/pull/1008) documents that an empty libraries block is accepted, and pins that with a test. [PR 1010](https://github.com/rarebit-one/heyarr-core/pull/1010) makes a personal-state change pushed from one device replicate to every sibling. [PR 1011](https://github.com/rarebit-one/heyarr-core/pull/1011) moves replication past a space the target refuses. Releases [v0.5.53](https://github.com/rarebit-one/heyarr-core/releases/tag/v0.5.53), [v0.5.54](https://github.com/rarebit-one/heyarr-core/releases/tag/v0.5.54) and [v0.5.55](https://github.com/rarebit-one/heyarr-core/releases/tag/v0.5.55) were cut over the week.

## Rack and websocket-driver, six gems

Six gems took a dependency bump for CVE-2026-142590 and GHSA-58mf-c3jj-277p. Four of them also bumped websocket-driver for CVE-2026-140015:

- [standard_id](https://github.com/rarebit-one/standard_id/pull/503)
- [standard_singpass](https://github.com/rarebit-one/standard_singpass/pull/111)
- [standard_id-void_which_binds](https://github.com/rarebit-one/standard_id-void_which_binds/pull/30)
- [standard_health](https://github.com/rarebit-one/standard_health/pull/137)

[standard_pagination](https://github.com/rarebit-one/standard_pagination/pull/23) and [standard_circuit](https://github.com/rarebit-one/standard_circuit/pull/148) moved rack to 3.2.9. standard_id then shipped [v0.67.0](https://github.com/rarebit-one/standard_id/releases/tag/v0.67.0) through [PR 504](https://github.com/rarebit-one/standard_id/pull/504).

## standard_flags: three releases

[standard_flags](https://github.com/rarebit-one/standard_flags) released [v0.5.0](https://github.com/rarebit-one/standard_flags/releases/tag/v0.5.0), [v0.6.0](https://github.com/rarebit-one/standard_flags/releases/tag/v0.6.0) and [v0.7.0](https://github.com/rarebit-one/standard_flags/releases/tag/v0.7.0). The fixes in between:

- [PR 42](https://github.com/rarebit-one/standard_flags/pull/42) skips the split check where served values can't show the split (weights, defaults).
- [PR 44](https://github.com/rarebit-one/standard_flags/pull/44) measures the hook signature range from origin/main when the upstream is gone or merged.
- [PR 45](https://github.com/rarebit-one/standard_flags/pull/45) stops a rule created again after ClearRule from reusing a revision.

[PR 41](https://github.com/rarebit-one/standard_flags/pull/41) and [PR 46](https://github.com/rarebit-one/standard_flags/pull/46) fix the salts in the sample-ratio and split-check test examples that hash units.

## Other changes

- [pwa-kit PR 6](https://github.com/rarebit-one/pwa-kit/pull/6) rotates DigitalOcean OAuth grants into GitHub Actions secrets (0.4.0).
- [void-which-binds-kmp PR 162](https://github.com/rarebit-one/void-which-binds-kmp/pull/162) makes the cruciform code fail closed on lost custody, replacing getOrCreate's silent re-key. The repo tagged [app-v1.0.2-rc.1](https://github.com/rarebit-one/void-which-binds-kmp/releases/tag/app-v1.0.2-rc.1) and [app-v1.0.2](https://github.com/rarebit-one/void-which-binds-kmp/releases/tag/app-v1.0.2).
- [heyarr-kmp](https://github.com/rarebit-one/heyarr-kmp) tagged [v1.0.2-rc.1](https://github.com/rarebit-one/heyarr-kmp/releases/tag/v1.0.2-rc.1) and [v1.0.2](https://github.com/rarebit-one/heyarr-kmp/releases/tag/v1.0.2).

## Private systems

Across private systems there were 854 runs over 39 systems, 85% of them green. By category:

- CI: 268 green, 12 not.
- Jobs: 314 green, 75 not.
- Tests: 90 green, 7 not.
- Deploys: 23 green, 10 not.
- Scheduled jobs: 16 green, none failing.
- Data pipelines: 13 green, none failing.
- Review cycles: 2 green, 24 not.

Review cycles had the lowest pass rate of any category this week, 2 of 26. Last week's figures are in [the previous note](/field-notes/updates-in-heyarr-core-harness-kernel-and-ci-workflows/) for comparison.
