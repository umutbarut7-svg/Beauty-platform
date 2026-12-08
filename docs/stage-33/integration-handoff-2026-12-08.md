# ORZELL — integration handoff, 2026-12-08

Status: implementation branches exist; not a release approval. Preserve #218 / TestFlight 1241 (verified #218 head 3dcdb98ef05d1b3592245162765314c618804ded), #205 and recovery hold. No production deployment, spend, new TestFlight, or forced merge of device-gated work. The #24 issue remains the authoritative coordination record.

## 1. Existing CI evidence (unchanged heads verified Dec 8)

| PR | Head prefix | Last recorded result | Work action |
|---|---|---|---|
| #284 | 7f284e1 | PASS 48129871705 | reuse evidence; reconcile prior refund/webhook protections |
| #285 | 7ae8cb2 | PASS 48124545388 | reuse evidence; reconcile #219 |
| #286 | a7a1066 | PASS 48125055427 | reuse evidence |
| #287 | 36cd35c | FAIL 48129834877 | pinned Prettier on service; integrate calendar branch first |
| #288 | 85f2610 | FAIL 48129974655 | pinned Prettier on test; earlier schema/migration/API/workspace checks passed |
| #289 | 58c8da6 | FAIL 48130686597 | pinned Prettier on service/test; validate SQL |
| #280–283 | 60a574d / 9227f79 / 8f3ba57 / cd155ee | previously failed | inspect only failed steps and integrate fixes |

These are recorded CI results, not newly rerun checks. Changed/reconciled heads need their applicable required gates. Do not waive gates or repeat unchanged successful checks manually. Use repository-pinned formatters, not speculative formatting commits.

## 2. Dependency groups (GitHub compare verified)

Apply each leaf delta once, relative to its listed parent. Intermediate branches are not separate integration packages. Inspect against the actual candidate, do not overwrite its files with older main versions.

| Base | Leaf | Ahead commits |
|---|---|---:|
| #288 85f2610 | work/ai-cost-budget-integration | 4 |
| #287 36cd35c | work/forecast-local-calendar | 4 |
| #276 814ae19 | work/external-tender-reconciliation | 2 |
| #264 7d69945 | work/staff-payment-integrity | 2 |
| #264 7d69945 | work/operating-profit-evidence | 2 |
| main | work/grant-linked-credit-balance | 2 |
| #280 60a574d | work/agent-confirmed-outcome-safety | 6 |
| #281 9227f79 | work/customer-assistant-owner-bound-history | 4 |
| #282 8f3ba57 | work/professional-assistant-booking-scope | 3 |
| #280 60a574d | work/business-metric-evidence-integrity | 3 |
| #271 b70894d | work/professional-evidence-replay-integrity | 5 |
| #283 cd155ee | work/category-booking-policy-integration | 22 |
| work/local-foundations-integration-20261207 | work/consent-lifecycle-integrity | 2 |
| work/api-credential-rotation-20261207 | work/api-active-credential-boundary | 3 |
| work/webhook-egress-foundation-20261207 | work/webhook-egress-active-boundary | 5 |
| work/performance-rate-limit-foundation-20261207 | work/worker-exhausted-attempt-boundary | 10 |
| main | work/targeted-query-indexes | 2 |

Total 17 verified leaf deltas, 80 ahead commits relative to their individual bases (not a count of all project changes). All compare results ahead/0 behind at inspection. This is a dependency inventory, not evidence of conflict-free merges. Earlier foundations and PRs still require reconciliation.

## 3. Integration sequence and hard acceptance criteria

1. **Financial/AI cost P0:** reconcile #284–289 with #238–276, #191, #219 and #221. Combine edits to monetization.service.ts and its tests, database/prisma.service.ts, schema.prisma, module registration and migration order. Exact cost receipts must bind to actual trusted AI invocation, atomically reserve budget and settle/release without duplicate billing. Credit balance requires grant-linked consumption and reversal. No fabricated cost, revenue or profit. Forecast local periods and evidence coverage; tender reconciliation requires independent external evidence. Staff payment reconciliation requires actual drawer/bank evidence. Operating profit requires immutable cost/expense/accrual records, not collections alone. Connect financial API to existing mobile/admin screens; reject stale tenant responses.
2. **AI P0:** reconcile #280–282 shared tool-registry.service.ts changes manually (customer and professional scopes both preserved), orchestrator CAS/confirmation/retry and outcome projection. Verify authorization before quota/side effects, trusted consent, actual result receipts, no blind retry of unknown outcomes. Connect existing assistants and verify routing/UI. BI revenue/average ticket unavailable until actual ledger evidence; do not substitute booked prices.
3. **Matching/booking:** reconcile #266–279 and matching leaf; real staff/service availability, consented result evidence and identity, rebooking/reschedule/booking retry; category hierarchy and market policy on all paths. Legacy compatibility must not become permission bypass.
4. **Growth:** category-booking leaf includes attribution, referral redemption/reward, booking cohort, opaque campaign reference, market policy and category integration. Do not separately cherry-pick its six intermediate branches. No channel attribution without verified booking linkage and consent; no arbitrary reward amount/rule or spendable revoked credits. Keep Smart Links parser unchanged and tracking disabled pending verified integration. Category-scoped campaigns currently denied pending mapping.
5. **Privacy/security:** reconcile existing governance/consent/retention/erasure foundations, #47/#109, privacy workers and current candidate. Cross-market withdrawal, trusted subject identity/notice and actual processing guards. Reconcile API credential rotation, webhook transport and attempt states, server-owned operation IDs, aggregate rate limits. No raw secret/PII; real TLS/DNS/SSRF tests, durable webhook claim/lease, revocation and concurrent grant checks. No claims of legal compliance or exactly-once delivery without evidence.
6. **Performance:** worker leaf includes bounded rate buckets and expiry maintenance. Verify SQL, strict attempt limits, unknown final outcomes and existing worker registrations. Provisional 600/min client limit, 24h grace, 250/1000 cleanup batch and 25 quarantine limit require measured load acceptance; no scheduler activation or live deletion. Index migration is independent; compare existing candidate indexes, measure query plans, storage/write overhead and lock time on isolated representative DB before retaining. No unmeasured speedup claims.
7. **Final release:** reconcile protected #218 and all applicable #238–279 device acceptance changes; preserve completed evidence, use targeted end-to-end checks for changed paths. Actual iPhone/web/desktop acceptance, tenant isolation, permissions, concurrency, rollback, currency, financial integrity and pilot at Restart Hair Design. Resolve recovery/rollback gate safely before release. #205 remains on hold unless explicitly cleared; no production operations or paid services. User only needed for physical device testing and explicit cost/deployment/store approvals. Notify for social launch around 30 days before verified release.

## 4. Cross-file reconciliation hotspots

- schema.prisma + migration directories: AI cost receipts, growth campaign reference, four proposed indexes; retain candidate-only schema changes and actual chronological unique migrations.
- prisma.service.ts: campaign reference and AI cost receipt delegates; verify generated client rather than replacing whole file.
- monetization.service.ts / test: #284, #287, #289 and forecast leaf; preserve refund atomic audit and exact replay.
- tool-registry.service.ts: both #281 and #282 leaves; merge per tool scope, not whole file replacement.
- growth.service.ts: #283 and 22-commit growth/category leaf; verify referral grant/reversal and attribution identity.
- infrastructure.module.ts, public-api guard/usage, background-jobs: maintain existing module registrations and worker fencing. Reconcile all prior API/worker changes.
- governance.service.ts: preserve existing governance policy-floor and privacy worker changes.

All recent mock test definitions are unexecuted unless #24 explicitly records a successful targeted logic check. Do not classify a branch as done based on source readback. Each integration result must record head SHA, test/CI evidence, remaining blockers and device gate in #24. Prior successful physical tests need not be repeated unless affected by the merged change. Avoid creating more speculative branches before completing these critical integration gates.
