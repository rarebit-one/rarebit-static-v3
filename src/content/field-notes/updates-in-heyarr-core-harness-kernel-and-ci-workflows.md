---
title: "Updates in heyarr-core, harness-kernel, and CI Workflows"
description: "This week covers new features and fixes in heyarr-core, dependency updates in harness-kernel, and changes in CI workflow notifications."
pubDate: 2026-11-30T06:01:52+08:00
---

## Heyarr-Core Enhancements

Several updates were made to the "heyarr-core" repository this week. A fix was implemented to limit incremental inventory replica reads ([PR 944](https://github.com/rarebit-one/heyarr-core/pull/944)), while fixes in the reconciliation flow addressed sweeping and upgrade scanning efforts ([PR 943](https://github.com/rarebit-one/heyarr-core/pull/943)). The ability to match music requests to individual tracks has also been introduced ([PR 941](https://github.com/rarebit-one/heyarr-core/pull/941)). Alongside these was the release of "heyarr-core" version v0.5.48 ([v0.5.48 Release](https://github.com/rarebit-one/heyarr-core/releases/tag/v0.5.48)).

## Dependency Updates in Harness-Kernel

The "harness-kernel" repository saw a raft of dependency updates. The minor-patch group was updated with eight changes ([PR 154](https://github.com/rarebit-one/harness-kernel/pull/154)), while the actions-all group underwent two updates ([PR 153](https://github.com/rarebit-one/harness-kernel/pull/153)).

## Changes in CI Workflow Notifications

A number of repositories were updated to remove private tracker references from CI workflow comments. This cleanup spanned across public repositories like "rarebit-static-v3" ([PR 955](https://github.com/rarebit-one/rarebit-static-v3/pull/955)) and "standard_id" ([PR 499](https://github.com/rarebit-one/standard_id/pull/499)). Additionally, transitions were made from Slack notifications to run summaries, as seen in updates to the ".github" repository ([PR 210](https://github.com/rarebit-one/.github/pull/210)).

## Private Operations

Across private systems, 913 runs processed with a green percentage of 88. Successful runs were primarily in jobs (337), CI (256), and tests (99).

For more context on similar dependency and CI updates, refer to a past note on [Weekly Updates and Maintenance Coordination](/field-notes/weekly-updates-and-maintenance-coordination).
