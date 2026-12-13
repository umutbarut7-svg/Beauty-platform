# Work handoff — 2026-12-07

Drafts #280–283 are unverified foundations, not release-ready. Preserve final-candidate-1241, no production deployment, no additional spend. Do not merge main-based drafts into release candidate without reviewing its newer changes. Reconcile shared AI registry edits in #281/#282. Inspect failed CI logs first; do not repeat passing checks unnecessarily.

## Work-owned integration

- #280: validate planner routing, explicit tool/intent handling, ambiguous requests and regression cases.
- #281: verify customer ownership, consent, minimal completed service history, privacy and UI. Appointment history is not verified Beauty Passport results.
- #282: verify active staff self scope, profile metadata, natural-language routing and UI. Career context remains open.
- #283: validate Prisma groupBy/raw SQL, source privacy, tenant permission, bounded output and counts. Touches and identified subjects are not new customers. Cross-source overlap is possible.
- Confirm attribution subject identity contract before linking appointments. Use actual settled payment records for revenue, not appointment price; preserve currency and refunds.
- Mobile: use existing App.tsx navigation and ui.tsx palette; BusinessDemand.tsx is the reference for load/error/empty states. Clear state on tenant changes and reject stale responses. No new navigation framework.
- Verify web/admin and mobile integration, then targeted CI and required physical acceptance. No new TestFlight without approval.

## Growth screen contract

GET /businesses/:businessId/growth/attribution/summary
Fields: since, until, metric, truncated, sources [{source,touches}], identifiedSubjectsBySource [{source,subjects}], identifiedSubjectsTruncated.
Show touches separately from identified subjects; do not sum subjects across sources. Label missing data and truncation. Never show unverified conversion or revenue as zero.
