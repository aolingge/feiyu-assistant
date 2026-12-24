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
