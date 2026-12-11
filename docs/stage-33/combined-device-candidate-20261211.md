# Stage 33 device and pilot acceptance

Application: `aa98097a0b7d6fbee2fe79a0a58d25e13be7e0a4`. Dependency lock SHA-256: `a8158156dfd24d7ea5842cb82e3998f479802888e8d9214b6b6e5b584cad00e2`.

The pinned preview and iOS simulator workflows are manual review gates. The iOS workflow produces simulator evidence only. TestFlight 1241 remains the installed reference for earlier confirmed cases. Do not attribute 1241 observations to this candidate or distribute a new build without the required device and distribution approval.

| Surface           | Focused acceptance on an isolated test tenant                                                                                                                   |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Web and desktop   | Sign-in, business switch, create and cancel a test reservation, CRM history, stock movement, Beauty Passport history and access denial from a second tenant.    |
| Physical iPhone   | Record model, OS, exact signed build and API target. Cold launch, repeat the same critical journey once and confirm persistence after restart.                  |
| Synthetic finance | Verify split cash, POS and transfer, product return, commission, drawer expected/count variance and single audit entry on replay. No real statement or payment. |
| AI                | Verify closed and unavailable states from both panels. Keep live provider calls gated separately.                                                               |

Record PASS, FAIL or BLOCKED with the exact application revision and independent evidence. Publish no supplier or customer data. Garanti BBVA and Beko merchant reconciliation starts during the controlled Restart Hair Design pilot. Real users follow actual device and recovery acceptance. Android remains last.

## Candidate-specific finance and physical iPhone

On the synthetic tenant, give an authorized operator a signed settlement summary with POS and bank transfer lines. Verify the mobile finance panel compares each method to the expected amount, shows a method-specific discrepancy when amounts are swapped, and leaves the drawer and ledger unchanged. Confirm invalid signatures, an out-of-scope tenant and an unauthorized role cannot obtain comparison data. Record masked totals and status only.

The application pin includes both the #318 baseline and the #319 native finance screen and shared API client. Web gateway and simulator checks cover candidate build and smoke evidence. Record desktop interaction and a physical iPhone session separately, with device or host model, OS, exact build identity and isolated API target.

If no signed internal build exists for this exact application commit, request approval for one TestFlight internal build before signing or uploading. Reuse the existing app identifier and approved signing configuration, reserve a unique build number, and confirm the build points to the isolated acceptance API. Restrict distribution to the approved testing group and record the application commit, signed build number and tester evidence. Keep 1241 as the prior acceptance reference.

## Recovery and rollback readiness

Use the version ID, byte count and SHA-256 from the #205 metadata-only binding for the 29 November snapshot. The independent approval and verified-restore flags remain false. After authorization, use the existing protected handoff and isolated controller with a disposable network-isolated PostgreSQL target. Verify package identity and signature before passing a sealed dump descriptor, validate the independently pinned schema and core domain checks, quarantine twice, and capture noncontent evidence and cleanup. If identity, schema, isolation or domain checks fail, stop and dispose of the target. The previous accepted application and data environment remain the rollback boundary. The rehearsal must prove disposal and access revocation before any reopening decision. This package authorizes no #205 change, restore, AWS mutation or production action.
