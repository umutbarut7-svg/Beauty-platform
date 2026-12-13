# ORZELL account erasure operations

The customer starts erasure in Hesabım → Hesabı sil and can retrieve the receipt while authenticated. The request stops new photo consent, revokes existing photos and leaves their physical deletion to the existing worker.

An authorized platform operator reviews the pending queue at GET /auth/account-deletion/pending. Validate the subject and scope from the receipt. Record the approved basis and expiry for retained records. Identify and erase or anonymize personal copies in downstream systems and tenant-linked records where required. Keep the evidence reference opaque and store the evidence in the restricted case system. Never include customer data in the reference.

Use POST /auth/account-deletion/{id}/complete with retentionReviewed set to true and the case evidenceRef only after verifying disposition. Arrange completion notification through the approved support channel and record delivery in the case. The endpoint blocks unresolved business/staff links, active appointments and any photos pending physical deletion. Preserve financial and operational records according to the approved retention schedule. Do not remove another tenant's data to clear a blocker.

Before production, the data controller must approve the schedule, processor handoff, evidence retention and notification ownership. The App Store review note should list Hesabım → Hesabı sil and the review account must be able to reach this flow. Verify one deletion end-to-end using an authorized disposable account and check that unrelated accounts and retained financial records survive.
