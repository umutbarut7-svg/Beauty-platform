# Provider acceptance artifact review

This proposal keeps the deployed IAM trust, existing callers and one-shot tags
unchanged. The AWS role currently trusts the existing reusable workflow SHA.
These proposed workflows cannot use that role under the current trust policy.

The rehearsal workflow builds the fixed application revision and lock on a
standard runner with read-only repository access. It uses a disposable
loopback PostgreSQL service and uploads the resulting archive. It has no OIDC
permission, provider credentials or provider call. No rehearsal is dispatched
by this PR.

An authorized reviewer must download the resulting artifact through GitHub,
inspect the archive contents and provenance, and compute its SHA-256
independently. Record the exact application and lock, staging run ID, artifact
ID and archive digest. The digest emitted by the build is transfer evidence.
It is not sufficient approval to execute the artifact with credentials.

A future, separately approved activation must preserve the protected main
branch and fixed one-shot tags, verify current artifact availability before
claiming, and explicitly review the immutable caller and IAM trust references.
The caller would need to delegate actions read access for cross-run download.
This proposal does not change either caller or the current IAM policy.

Only after those decisions should a repository administrator set the three
reviewed provenance values:

- `STAGE33_REVIEWED_ARTIFACT_RUN_ID`
- `STAGE33_REVIEWED_ARTIFACT_ID`
- `STAGE33_REVIEWED_BUNDLE_SHA256`

Keep `STAGE33_PROVIDER_TRANSITION_ENABLED` unset during review. If activation
is later approved, the credential-free gate validates the successful staging
run, artifact association and expiry, the reviewed digest and the enclosed
lock before the credential-bearing job starts. The latter uses the validated
identifiers and checks the same digest before extraction. Expiry or mismatch
fails closed. Do not delete the one-shot marker or retry a live acceptance.
