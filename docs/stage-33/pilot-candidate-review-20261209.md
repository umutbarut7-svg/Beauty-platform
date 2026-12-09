# ORZELL pilot candidate review — 9 December 2026

Status: PROPOSED HARNESS ONLY. NO LIVE ACCEPTANCE OR RELEASE APPROVAL.

Application: `e56e838ba6014c205d801a0b9913284f3b78eaf0` (draft PR #293). Combined CI
[673](https://github.com/umutbarut7-svg/Beauty-platform/actions/runs/48339741927)
completed successfully. Preserve this application revision and the existing
TestFlight 1241. This separate harness branch is based on main `37356fb2808361a92de882812db9ed2206a74764`;
do not merge or dispatch without review and authorization.

## Proposed manual-only gates

- Live adapters: synthetic OpenAI embedding/vision and private S3.
- Live storage: synthetic object lifecycle and erasure.
- Live HTTP journey: disposable database, consent and privacy worker.
- Preview containers: disposable loopback stack, no AWS credentials.

Each proposed workflow pins the application SHA, checks it before building,
retains the main-only job gate and requires a manual dispatch with explicit
approval. Existing automatic push triggers are removed in this proposal.
Existing scoped OIDC identity checks and synthetic-data restrictions remain.
Before integrating into main, independently review the full application and
trusted harness diff, credentials boundaries, cost and cleanup. The boolean is
an execution guard, not independent proof of authorization.

## Blocked or separate gates

- Bank/POS: signed synthetic totals passed; actual bank/POS institution,
  authorized interface, transaction-level verification and durable statement
  evidence still required. No live transaction or bank login.
- Native: legacy preview overlays are not appropriate for the current ORZELL
  candidate. Current Android emulator harness references
  scripts/stage33-native-config.cjs, absent from this application tree.
  iOS simulator harness downloads a historical artifact. Do not repin either
  until compatible native preparation and exact artifact evidence exist.
  Simulator acceptance is not physical iPhone or Android acceptance.
- Production backup/restore and rollback remain blocked by the existing
  recovery hold; no change to backup key or deployment policy.
- Real-photo quality and reviewed consent/privacy/provider/registry policies
  are separate from synthetic acceptance. No live user data.
- Restart Hair Design pilot: require exact revision, restricted tenant/roles,
  verified backup and rollback, end-to-end device evidence, and approved
  operational scope before actual customer or financial data. Run an opening
  balance, appointment-to-checkout, cash/POS/transfer and refund reconciliation
  with labeled test data before authorizing real records. Stop on unexplained
  differences, cross-tenant leakage, provider failure or failed restore evidence.

No workflow was dispatched, no main or production change is included in this
branch, and no paid provider call is authorized by this document.

## Additional review — OpenAI safety boundary

The candidate's OpenAiBeautyProvider intentionally requires an injected test
transport and rejects real calls (including legacy direct embed/analyze).
Visual consent/upload capability is also closed. The legacy adapter and HTTP
journey workflows cannot prove live acceptance on this revision. This proposal
removes OIDC and secret retrieval from both; the adapter workflow can only
prove negative offline admission with a synthetic placeholder, then explicitly
fails its live gate. The journey fails immediately. Neither should be dispatched
as a live test. Do not inject real fetch into a test environment or bypass
budget admission. The separate S3-only and loopback container workflows remain
independent, subject to review and cost approval.

Before restoring live AI gates: reviewed bounded request/usage contract per
model (including image token accounting), authorized price and spending limits,
durable reservation/dispatch/settlement through the actual adapter, no retry
after ambiguous outcome, actor/tenant policy and verified privacy controls.
Then pin the newly reviewed application revision and test synthetic data only.

## Integrated review candidate — 9 December 2026

PR #303 combines application `b84544e5d6ba807bf75b0994f953a1f643ee5b39` (CI #695 PASS), the provider
harness (#295, CI #696 PASS), and iOS simulator harness (#296, CI #676 PASS).
The application tree under apps/ and packages/ is unchanged from #302.
The lockfile, mobile source, storage adapter/config and preview infrastructure
are unchanged from the earlier reviewed #293 application. The four proposed
runtime gates (single synthetic embedding, private S3, loopback containers and
offline iOS simulator) now pin the same exact application commit, with matching
script revision checks where applicable. This is pin alignment, not runtime
acceptance; the negative-only legacy gates remain on their original historical
reference and must not be used for live acceptance.

No actual provider call, cost authorization, customer data processing, native
runner dispatch, production deployment or restore authorization is implied.
The direct synthetic embedding harness proves only adapter and ledger scope,
not the authenticated application search journey. AWS role trust and job-wide
OIDC review, actual provider/statement evidence, restore hold, web and physical
iPhone journeys and controlled salon pilot remain outstanding. Android last.
