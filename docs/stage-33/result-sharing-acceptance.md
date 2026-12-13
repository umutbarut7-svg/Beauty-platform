# Public result sharing: integration acceptance contract

Status: draft, not enabled. Candidate 1241 currently rejects resultId in SharedServiceService and prepareServiceShare. Preserve those guards until a separate publication implementation passes acceptance.

## Required publication boundary

- Private passport publication is not public internet consent. MvpPhotoConsent is not sufficient either.
- Use a separate explicit, revocable publication grant bound to the exact result, business, owner, approved media revision and public purpose.
- Verify ownership through the completed appointment and customer identity on the server. Staff cannot grant on behalf of a customer.
- Default deny for health/medical results and any unreviewed category; no raw result summary, satisfaction notes, customer identity or private storage URL in public projection.
- Revalidate public business, active service, professional assignment and publication grant on every public resolution. Revocation must stop subsequent access; define cache/media invalidation before enabling.
- Preserve current trusted origin and strict query validation. No tracking identifiers or arbitrary redirects in public links.

## Acceptance cases for Work

1. Private passport only, photo consent only, missing grant, revoked grant: same generic unavailable response.
2. Wrong tenant, wrong customer, wrong service, wrong result or media revision: deny.
3. Explicit approved publication: only approved public projection; no customer identifiers, private notes or unapproved media.
4. Withdraw grant or unpublish business/service: subsequent public resolution denied; verify cached/media access policy.
5. Repeated grant/revoke and concurrent publication: idempotent and fail closed.
6. Booking remains explicit and uses current catalog, price and availability; no automatic booking or inferred conversion.
7. Existing public service links continue to work without resultId.

No schema migration, public endpoint activation, media copying, external posting or deployment is authorized by this draft.
