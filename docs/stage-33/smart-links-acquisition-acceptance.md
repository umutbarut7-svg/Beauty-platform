# Smart Links acquisition acceptance contract

This is an integration preparation, not a public endpoint or tracking activation.
Preserve candidate 1241's createOrzellShareLink, parseOrzellShareLink and prepareServiceShare contracts.

- A service link identifies only the published business/service and optional professional. Never include customer IDs, phone, email, session tokens or private result IDs.
- The current parser rejects unknown and duplicate parameters. Do not append UTM parameters to these links or weaken that parser.
- A source label is an unverified observation, not proof of a social platform referral. Do not infer a platform from a substring of a URL.
- Before any tracking extension, review a separate server-issued opaque campaign reference with expiry, tenant binding, consent requirements and replay handling. No identity or conversion attribution until a verified booking relation exists.
- Preserve current resultId publication denial; see result-sharing-acceptance.md.
- Do not automatically create bookings, accounts or marketing consent from navigation.

## Acceptance cases for Work

1. Existing published service link opens the intended service; unavailable or unpublished target fails closed.
2. Foreign origin, credentials, fragments, duplicate IDs, unknown query parameters and malformed IDs are rejected.
3. A mismatched professional/business/service combination is rejected by server projection.
4. Revoked or unpublished service cannot be resolved using an earlier share URL.
5. Opening a link does not grant marketing consent or establish a verified customer identity.
6. A source label alone cannot increase completed booking or paid revenue metrics.
7. Repeated navigation cannot create duplicate booking or conversion events.
8. No private result media or personal identifiers are emitted into links, analytics or logs.

Reuse existing candidate tests for cases already covered; add only missing cases after reconciliation.
