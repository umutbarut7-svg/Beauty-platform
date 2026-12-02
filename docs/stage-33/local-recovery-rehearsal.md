# Local recovery rehearsal

Run `python3 infra/operations/restore-local-rehearsal.py --help` on a trusted Linux workstation with swap disabled, OpenSSL, and the digest-pinned PostgreSQL image already available to its local Docker daemon. Supply generated synthetic archives, independently obtained fingerprints, the reviewed schema fingerprint and snapshot window, and owner-readable-only key and optional passphrase files. The isolated restore workflow shows how to build a compatible fixture.

The command verifies the signed context before key access, opens the plaintext dump in sealed memory, then passes only the dump to a disposable network-disabled PostgreSQL container. It checks quarantine and domain integrity and verifies removal of the temporary database before reporting success. It does not require AWS, a remote session, a credential transfer, or a production database endpoint. The Docker host and image remain part of the trust boundary.

This entry point accepts only signed synthetic snapshots. Real recovery still requires a separately reviewed and approved offline host and snapshot binding, with the real key kept under the owner's control. A synthetic receipt does not verify a real backup or authorize production deployment.
