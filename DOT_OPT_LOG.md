# Dot optimization log

## 2026-12-24 — verified isolated improvements

- Baseline: `69e298dc66d6acd01b904b21d429c58ea1c4f37c` (main; isolated optimization branch).
- Changes: Three independently tested local correctness fixes: preserve 64-bit message IDs when parsing the nested JSON recall payload so a withdrawn message is not surfaced in the fetched batch; show diary event/ledger times and multi-day ranges in the user's local calendar across daylight-saving changes, retaining UTC storage; make diary tail --n 0 return zero lines and reject malformed record/day limits before printing any log. Four file additions/modifications, no deletions or changes to workflows, credentials or deployments. No branches, commits or writes on remote performed by this worker.
- Verification in Dot cloud:
  - The fully cloned baseline (127 tracked files, Git HEAD equals baseSha) on Dot cloud Linux / Node v24.24.0 / npm 11.21.3 passed npm test: 173 passed, 0 failed or skipped; all 110 .js/.mjs files under lib, tools and tests passed node --check. There is no separate linter script.
  - Locked dependencies installed with npm ci --ignore-scripts --no-audit --no-fund. All test processes ran behind a network namespace without external routes and with fresh HOME/TMPDIR/no account credentials. Only the repository's synthetic fixtures and mocked HTTP/DSH model interfaces were used; no Bilibili/AI requests or real messages.
  - Four real-CLI regressions failed against the unmodified implementation (0/4): a neighboring >2^53 message was suppressed instead of the actual recalled message; two Europe/Berlin DST transitions produced incorrect bounds for a two-calendar-day range; diary tail --n 0 printed the entire synthetic event log.
  - All four regressions passed after the fixes (4/4). npm test passed in full: 177 passed, 0 failed or skipped (15.14 s). All 111 JS files passed the repository's CI-equivalent node --check, and git diff --check passed. Linux only; no Windows/Node 20/22 CI claim.
- Next: review the isolated diff, avoid overlapping open PRs, and investigate only reproducible remaining issues using local synthetic inputs. No main update, deployment, release, CI edit or deletion.

## 2026-12-25 — fix: preserve pending drafts through failed and concurrent edits
- Reject corrupt queues and invalid inputs, atomically replace complete draft files, and serialize read/edit/replace using the existing process lock. Five reproduced defects repaired; 182/182 tests, 113 syntax checks and 8-way concurrent draft stress passed. All synthetic, no notifications, external network or real messages. Linux Node 24 only.

## 2026-12-25 — Enforce minimum spacing between completed API requests

- Base: `991dd06dfc88ba9c480ec016894a2a4c0171603a`. In-process reads now wait at least 300 ms after the preceding operation settles. Workers sharing a local guard wait one configured interval after the previous holder finishes, including on failure. An expired but not demonstrably dead holder cannot be replaced; after confirmed death, a full interval elapses before another dispatch. This trades speed for a conservative lower bound. Budgets, backoff, manual approvals, and duplicate-write protections are unchanged.
- Eight deterministic synthetic regressions failed on untouched code and passed after the change on Linux Node 20.20.2, 22.24.0, and 24.24.0. Starting too early previously produced 180–230 ms against a 300 ms in-process minimum and 60 ms against a configured 100 ms shared minimum. The existing real-clock tests were not weakened and both passed twice more on each runtime.
- Complete offline suite: 190/190 on each runtime, zero skipped; all 113 JavaScript files passed `node --check` on each. Tests used temporary homes, mock data, and an isolated network namespace with loopback only. No external account, message, or service was used.
- The lock-readiness test retains its ten-second deadline. Separate synthetic controls confirmed that early exit and a still-running mock child give different failures without printing child output. This improves the next diagnosis; it does **not** establish why the earlier hosted Node 22 job failed. Candidate Windows was not run locally. Require fresh hosted checks on the reviewed PR head before merge.

## 2026-12-25 — distinguish an incomplete diary report from zero activity

- Starting point: `71911d62feb7a55746ce672c608bf3d81508848e`. The two diary files had not changed in the intervening timing fix. No write, quota, notification, or API behavior was changed.
- `diary show` and `diary tail` now distinguish missing files from unreadable sources. Malformed ledger data cannot produce a false zero count. Within the selected event window, a damaged record gets a diagnostic and exit code 1 without printing the discarded line; valid neighbors and independent report sections remain visible. Missing or confirmed-empty sources remain successful; `tail --n 0` still reads no event data.
- Linux Node 20.20.2, 22.24.0, and 24.24.0: the unchanged baseline passed all 190 tests on each runtime. Three of the seven diary CLI tests failed on the old implementation with the new regression cases; all seven passed on the fix, on each runtime. The complete candidate passed all 194 tests on each runtime with zero skips, and all 113 JavaScript sources passed the workflow syntax check on each runtime.
- All runs used temporary homes, synthetic files, offline lockfile dependencies with install scripts disabled, and only loopback networking. No real diary, account, notifications, or external service was used. This is local Linux evidence only; require fresh hosted checks, including Windows, on the proposed commit before merging.

## 2026-12-25 — reject damaged local video-cache inputs before replacing a result

- Base: `2909506e4fe7c58075b77b073ca596ed1b55bcf0`. The local `video-cache show|record` CLI now accepts a single UTF-8 BOM on scope JSON. Invalid UTF-8 in the scope or body fails before any cached result can be read under a substituted scope or overwritten. A parse error reports the problem without echoing the scope. Valid body content, including a literal BOM, U+FFFD and line endings, is preserved; cache keys, format, size limits and delivery behavior are unchanged.
- Untouched Linux Node 24.24.0 baseline: 194/194 tests. All four new CLI regressions failed on the old implementation and passed on the fix. Complete candidate: 198/198 tests, zero skips, and 114 JavaScript syntax checks on each of Linux Node 20.20.2, 22.24.0 and 24.24.0.
- An independent Python strict-UTF-8 oracle matched the CLI on 14 valid and 20 malformed byte sequences and verified the exact 64 KiB scope and 1 MiB body boundaries and one-byte overflows. Tests used temporary homes, synthetic files and no external network; no real media, account or message was used. Hosted checks on the proposed head, including Windows, remain required before merging.
