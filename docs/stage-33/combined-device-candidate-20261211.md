# Stage 33 device and pilot acceptance

Application: `3fea81bd1c2c2f92738260d81c87908e08626f20`. Dependency lock SHA-256: `a8158156dfd24d7ea5842cb82e3998f479802888e8d9214b6b6e5b584cad00e2`.

The pinned preview and iOS simulator workflows are manual review gates. The iOS workflow produces simulator evidence only. TestFlight 1241 remains the installed reference for earlier confirmed cases. Do not attribute 1241 observations to this candidate or distribute a new build without the required device and distribution approval.

| Surface           | Focused acceptance on an isolated test tenant                                                                                                                   |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Web and desktop   | Sign-in, business switch, create and cancel a test reservation, CRM history, stock movement, Beauty Passport history and access denial from a second tenant.    |
| Physical iPhone   | Record model, OS, exact signed build and API target. Cold launch, repeat the same critical journey once and confirm persistence after restart.                  |
| Synthetic finance | Verify split cash, POS and transfer, product return, commission, drawer expected/count variance and single audit entry on replay. No real statement or payment. |
| AI                | Verify closed and unavailable states from both panels. Keep live provider calls gated separately.                                                               |

Record PASS, FAIL or BLOCKED with the exact application revision and independent evidence. Publish no supplier or customer data. Garanti BBVA and Beko merchant reconciliation starts during the controlled Restart Hair Design pilot. Real users follow actual device and recovery acceptance. Android remains last.

## Recovery and rollback readiness

Use the version ID, byte count and SHA-256 from the #205 metadata-only binding for the 29 November snapshot. The independent approval and verified-restore flags remain false. After authorization, use the existing protected handoff and isolated controller with a disposable network-isolated PostgreSQL target. Verify package identity and signature before passing a sealed dump descriptor, validate the independently pinned schema and core domain checks, quarantine twice, and capture noncontent evidence and cleanup. If identity, schema, isolation or domain checks fail, stop and dispose of the target. The previous accepted application and data environment remain the rollback boundary. The rehearsal must prove disposal and access revocation before any reopening decision. This package authorizes no #205 change, restore, AWS mutation or production action.
