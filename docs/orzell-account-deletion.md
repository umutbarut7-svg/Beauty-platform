# ORZELL account erasure operations

The customer starts erasure in Hesabım → Hesabı sil and can retrieve the receipt while authenticated. The request stops new photo consent, revokes existing photos and leaves their physical deletion to the existing worker.

An authorized platform operator reviews the pending queue at GET /auth/account-deletion/pending. Validate the subject and scope from the receipt. Record the approved basis and expiry for retained records. Identify and erase or anonymize personal copies in downstream systems and tenant-linked records where required. Keep the evidence reference opaque and store the evidence in the restricted case system. Never include customer data in the reference.

Use POST /auth/account-deletion/{id}/complete with retentionReviewed set to true and the case evidenceRef only after verifying disposition. Arrange completion notification through the approved support channel and record delivery in the case. The endpoint blocks unresolved business/staff links, active appointments and any photos pending physical deletion. Preserve financial and operational records according to the approved retention schedule. Do not remove another tenant's data to clear a blocker.

Before production, the data controller must approve the schedule, processor handoff, evidence retention and notification ownership. The App Store review note should list Hesabım → Hesabı sil and the review account must be able to reach this flow. Verify one deletion end-to-end using an authorized disposable account and check that unrelated accounts and retained financial records survive.

## App Review notes for Build 1242

Paste the following into App Store Connect only after the candidate and the dedicated review account have been verified:

> Sign in with the test account supplied in App Review Information. Open **Hesabım** (My account), then **Hesabı sil** (Delete account). Tap **Hesabı silme talebi oluştur**, enter the test account password and confirm. The app displays a request number. Tap **Talep durumunu kontrol et** to check its status. The request is processed by an authorized operator. Records subject to mandatory retention may be kept for the applicable period. When processing finishes, the test account can no longer sign in.

Use a disposable review account with no real customer data, live payment access, staff membership or open booking. Supply credentials only in the App Review Information fields. If Apple needs a separate test of the completion and sign-in denial steps, keep another review account available for the rest of the app. Paste no credential, case evidence, or private URL into GitHub.

The HTTP acceptance test covers the empty receipt, password confirmation, duplicate submission, other-account isolation, operator completion and denial of previous sessions. The signed iPhone candidate still requires one end-to-end test against the approved acceptance backend, including completion notification and evidence for any retained records. Confirm the review sign-in works before submitting.
