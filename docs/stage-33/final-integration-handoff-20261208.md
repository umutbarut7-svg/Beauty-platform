# ORZELL integration handoff — 2026-12-08

Status: integration preparation, NOT release acceptance. No new production deployment, spend, TestFlight or merge. Keep #205 and recovery suspension; recovery is a production gate. Keep #218 and physical acceptance 1241 unchanged. #24 is the canonical coordination record.

## Verified release boundary

GitHub compare main...3dcdb98ef05d1b3592245162765314c618804ded (#218) returned **diverged: ahead 215, behind 505; 238 changed files returned**. This is a comparison, not a conflict count, and does not establish readiness. Do not wholesale merge main, overwrite candidate, or blindly cherry-pick old PR stacks. Create a separate integration branch from the protected candidate when Work resumes. Reconcile only relevant deltas against its existing files and acceptance evidence. Keep a commit mapping for every accepted or intentionally superseded change.

The current open PR heads below were rechecked and match the previous #24 CI handoff (issuecomment-7526967867). CI status is carried forward from that record, not freshly rerun:

| PR | Verified head | Recorded CI / action |
|---|---|---|
| #284 | 7f284e17eabda8048231c219030abb4a6e1c3d68 | PASS 48129871705; preserve unchanged evidence |
| #285 | 7ae8cb23dad5ccf09a4338ea02dd216865285274 | PASS 48124545388; preserve unchanged evidence |
| #286 | a7a1066978b3008e1179265dcc65eb8a187af528 | PASS 48125055427; preserve unchanged evidence |
| #287 | 36cd35c8294c87486d0295a385a2bb525848686f | FAIL 48129834877; monetization.service.ts formatting |
| #288 | 85f26100246de65e2d4faec333eb0d74e7f0ec05 | FAIL 48129974655; ai-cost-receipt.service.test.ts formatting; preceding schema/DB/API/workspace gates passed |
| #289 | 58c8da6276e2d119158deed8f26968392f71390c | FAIL 48130686597; monetization service and test formatting |
| #280 | 60a574d19c1fb4eaad6b4c6f6e951f114c0d9cbb | FAIL recorded; inspect only failed gates |
| #281 | 9227f79441b0d528b807efbd2c2515240bb1cd84 | FAIL recorded; inspect only failed gates |
| #282 | 8f3ba57b4386106a9ed2394e011139fd9d207983 | FAIL recorded; inspect only failed gates |
| #283 | cd155ee5c1494a627bf866aa9ea0929e09a5ba10 | FAIL recorded; inspect type/format failures |

Use pinned formatter and repo toolchain once on reconciled changes. Do not guess formatting or repeatedly rerun unchanged checks. Earlier PASS is not inherited automatically by a changed integration head.

## Verified dependency bundles

All 17 comparisons below reported ahead with behind=0 at verification; counts are additional commits relative to named base, not evidence of test success. Use leaf deltas once; intermediate branch commits are already contained. For the earlier foundations, review base delta as well; do not assume they are in #218. Head SHAs below are the recorded last commits, not a guarantee of future branch state. Recheck heads only when acting on them.

| Base | Leaf branch (work/) | Extra commits | Last recorded SHA |
|---|---|---:|---|
| #288 | ai-cost-budget-integration | 4 | 13b2d43a65166538f20b54d2a89b75dc6f1060b5 |
| #287 | forecast-local-calendar | 4 | cda19e427e0a81693910d2765f594f21dba0b50d |
| #276 | external-tender-reconciliation | 2 | ec859127f141f292c5dda3cd966e0cc0329a002a |
| #264 | staff-payment-integrity | 2 | 2cb280f84502bd16e067d6a44aef3abed4b29140 |
| #264 | operating-profit-evidence | 2 | ba53a792c6cf1b5371108657f19466d26cceed6b |
| main | grant-linked-credit-balance | 2 | fd6a22625718f3392b69436d098f98c91dba9bc9 |
| #280 | agent-confirmed-outcome-safety | 6 | cdc75503cf9402c7c64573470913bf0480b975e1 |
| #281 | customer-assistant-owner-bound-history | 4 | de2f1f65d54c727799e530879cc55a093cdf802f |
| #282 | professional-assistant-booking-scope | 3 | 596be3a4c061e1bec7db6ea92ce79a1b06bb1dc7 |
| #280 | business-metric-evidence-integrity | 3 | 5c112e3bd5cf548a47ee1915f578bde960f3be1c |
| #271 | professional-evidence-replay-integrity | 5 | ae570a6fd60ca4f5e2360ffe9bbfa2b7e32ff5ee |
| #283 | category-booking-policy-integration | 22 | 7ba4deeea8aed83727560ab11d3ee3b9bebe7e5d |
| local-foundations-integration-20261207 | consent-lifecycle-integrity | 2 | ed2f79f4a4b78ebdb9638cde58b2941f460d69fd |
| api-credential-rotation-20261207 | api-active-credential-boundary | 3 | 81421ca8d2d17e739c22732b6673d3ab4c819561 |
| webhook-egress-foundation-20261207 | webhook-egress-active-boundary | 5 | e0dd1f51a82bafd2e5483142f932793b798cc72e |
| performance-rate-limit-foundation-20261207 | worker-exhausted-attempt-boundary | 10 | 610065a6a61bd70ffa61c223553817b78a98179c |
| main | targeted-query-indexes | 2 | e52f7b2abcaffbaf21309af3571f1cc2a5153877 |

Intermediate chains already included:
- #280 → agent-operation-preflight → agent-confirmed-outcome-safety.
- #271 → matching-slot-identity → professional-evidence-replay-integrity.
- #283 → attribution-touch-integrity → referral-redemption-integrity → referral-reward-receipt-integrity → growth-booking-cohort-evidence → opaque-campaign-reference → active-market-policy-integrity → category-booking-policy-integration.
- performance-rate-limit-foundation-20261207 → public-api-bounded-rate-buckets → expired-rate-bucket-maintenance → worker-exhausted-attempt-boundary.

## Confirmed shared-file risk and reconciliation

The compare results confirm overlapping edits in ai/tool-registry.service.ts (#281 and #282 descendants). Combine customer ownership and professional staff scope, retain nonprofessional behavior and tests. Finance #287 calendar descendant modifies monetization.service.ts/test; reconcile with #284 and #289 and existing cash/receipt changes, preserving each real feature. Growth chain contains schema.prisma, database/prisma.service.ts and campaign migration, so reconcile with #288 and independent index migration; no blind schema replacement. Credential, webhook and rate-limit foundations touch adjacent public-api modules; verify the combined boundary. Existing worker fencing, category scope, privacy helpers, recovery and governance policy floor must not be reimplemented or overwritten. File overlap is a review trigger, not proof of a merge conflict.

## Ordered Work execution

1. Establish isolated integration baseline from #218; compare only unresolved #238–279 acceptance and #280–289 drafts against the candidate. Preserve device evidence; do not rerun unchanged passing tests. No new TestFlight until the agreed acceptance package is ready.
2. Finance/AI costs first: exact usage receipts, authoritative rate and trusted run binding, atomic reserve/settle/replay/limits, credit grant consumption and reversal; refund and tender/commission/cash reconciliation using real DB, no phantom revenue; local forecast horizon and coverage, historical costs/expense evidence. Wire finance APIs to existing iPhone/web/desktop screens. Do not label incomplete cash-flow data as profit.
3. AI and matching: combine registry ownership, session state CAS, safe confirmation outcomes and budget checks; real booking/tool idempotency, verified professional evidence, consented no-match/recheck; actual screen wiring and privacy.
4. Growth: enforce immutable reward rule and beneficiary/qualification evidence, true identity/consent-bound conversions, no unsupported channel or revenue attribution. Preserve existing Smart Links parser; campaign references remain internal until approved abuse, consent, category/market and public endpoint contracts. Use actual Restart pilot data only after approved rollout.
5. Security/multi-sector: reconcile consent lifecycle, active market policy and category hierarchy, API credential rotation and grant revalidation, webhook durable claim and network validation, bounded rate limits and maintenance. No real cleanup or new schedule until tested; 600/min aggregate, 24-hour grace and batch sizes are provisional decisions. Validate the proposed indexes with isolated representative data and read-only EXPLAIN; keep only demonstrably useful indexes.
6. Targeted verification: real PostgreSQL migration, rollback, concurrency and tenant-isolation tests; format/typecheck/lint/build and new/changed regression tests; combined acceptance on all relevant platforms. Avoid counting mock definitions or source readback as PASS. Check material integration differences even when constituent heads passed.
7. Release gates: required backup/restore/rollback assurance (#205/recovery remains suspended until safe resolution), pilot at Restart Hair Design, privacy and payment safety, physical device acceptance, store submission and controlled rollout. No production deployment or extra cost without owner approval. Android build issue remains separate. Owner intervention only for required device tests and explicit approvals. Prelaunch marketing begins one month before verified release, not on a guessed date.

This is a docs-only handoff. No production action, CI rerun or merge was performed. The previous #24 entries contain individual caveats and exact test status; use them as the detailed evidence ledger. No claim that all planned features are finished.
