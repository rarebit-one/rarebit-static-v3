---
title: "Advisory bumps, stricter checks, and per-song album facts"
description: "Dependency bumps across the standard_* repos, check changes in autoland and .github, heyarr-core music work, and 667 private runs at 87% green."
pubDate: 2026-12-28T06:02:06+08:00
---

## Dependency advisories

The crass 1.0.10 bump ran across the standard_* repos, with several PR titles citing GHSA-r354-rvfx-wqvc: [standard_audit](https://github.com/rarebit-one/standard_audit/pull/231), [standard_circuit](https://github.com/rarebit-one/standard_circuit/pull/151), [standard_flags](https://github.com/rarebit-one/standard_flags/pull/51), [standard_ledger](https://github.com/rarebit-one/standard_ledger/pull/124), [standard_id-apple](https://github.com/rarebit-one/standard_id-apple/pull/166) and [standard_id-google](https://github.com/rarebit-one/standard_id-google/pull/161). [standard_id](https://github.com/rarebit-one/standard_id/pull/508), [standard_id-void_which_binds](https://github.com/rarebit-one/standard_id-void_which_binds/pull/34) and [standard_singpass](https://github.com/rarebit-one/standard_singpass/pull/116) bumped jwt to 3.3.2 and action_text-trix to 2.1.21 alongside it. [standard_health](https://github.com/rarebit-one/standard_health/pull/140) took crass and action_text-trix, and [standard_pagination](https://github.com/rarebit-one/standard_pagination/pull/26) bumped crass while dropping an orphaned code review caller from CI.

rdoc went to 8.2.0 in [standard_id](https://github.com/rarebit-one/standard_id/pull/509), [standard_audit](https://github.com/rarebit-one/standard_audit/pull/232), [standard_flags](https://github.com/rarebit-one/standard_flags/pull/52), [standard_id-void_which_binds](https://github.com/rarebit-one/standard_id-void_which_binds/pull/35) and [standard_pagination](https://github.com/rarebit-one/standard_pagination/pull/27), the last also moving pagy to 43.8.15. standard_flags bumped [simplecov to 1.3.3](https://github.com/rarebit-one/standard_flags/pull/53) and has a [v0.8.0 release](https://github.com/rarebit-one/standard_flags/releases/tag/v0.8.0).

## What the checks accept

autoland now [ANDs check nodes that share a name, and no longer anchors STOP on a commit date the author controls](https://github.com/rarebit-one/autoland/pull/5).

In .github, the action pin check [reports an unverified pin separately from a missing object](https://github.com/rarebit-one/.github/pull/228). Sweeps [exit non-zero when a search fails and skip PRs they cannot read](https://github.com/rarebit-one/.github/pull/227). The licence check now [judges foreign git gems and Go module replacements](https://github.com/rarebit-one/.github/pull/226).

The audit [skips its week-over-week delta when snapshots do not match](https://github.com/rarebit-one/.github/pull/230), and CI now runs both the [week-over-week tests](https://github.com/rarebit-one/.github/pull/232) and the [reconcile logic test](https://github.com/rarebit-one/.github/pull/229). The fake-claude shell used in evals is [isolated from system rc files](https://github.com/rarebit-one/.github/pull/231).

## Music, releases and rate limits

heyarr-core gained an [ADR for light albums](https://github.com/rarebit-one/heyarr-core/pull/1020) and now [stores per-song album facts with their source asset](https://github.com/rarebit-one/heyarr-core/pull/1023). An ffprobe process killed by a signal is [treated as a transient failure](https://github.com/rarebit-one/heyarr-core/pull/1021).

In heyarr-kmp, Android reruns now [preserve published release assets](https://github.com/rarebit-one/heyarr-kmp/pull/278). ktor-armour [keeps Retry-After on the plugin's 429 path](https://github.com/rarebit-one/ktor-armour/pull/103). common-cycles added [v1 cycle files and holiday overlays](https://github.com/rarebit-one/common-cycles/pull/1), then [planning overlays with validatePlanning and planRange](https://github.com/rarebit-one/common-cycles/pull/2).

This site's repository has its own entry, a [weekly voice evolution](https://github.com/rarebit-one/rarebit-static-v3/pull/1047). The note you are reading is filed under the same farm.

## Private systems

Across 42 private systems there were 667 runs, 87% of them green. The 89 that were not green break down as:

- 60 of 333 jobs
- 14 of 194 CI runs
- 9 of 12 review cycles
- 6 of 73 test runs

Scheduled jobs (29), data pipeline runs (15) and deploys (11) all came back green.
