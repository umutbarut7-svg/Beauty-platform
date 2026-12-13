CREATE TABLE "WhatsAppInboxConsent" (
    "businessId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "linkedCustomer" TEXT NOT NULL,
    "senderHash" TEXT NOT NULL,
    "revision" TEXT NOT NULL,
    "pendingUntil" TIMESTAMP(3) NOT NULL,
    "verifiedAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    CONSTRAINT "WhatsAppInboxConsent_pkey" PRIMARY KEY ("businessId", "customerId"),
    CONSTRAINT "WhatsAppInboxConsent_businessId_customerId_fkey" FOREIGN KEY ("businessId", "customerId") REFERENCES "BusinessCustomer"("businessId", "id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE "WhatsAppInboxMessage" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "revision" TEXT NOT NULL,
    "messageKey" TEXT NOT NULL,
    "ciphertext" TEXT NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "WhatsAppInboxMessage_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "WhatsAppInboxMessage_businessId_customerId_fkey" FOREIGN KEY ("businessId", "customerId") REFERENCES "BusinessCustomer"("businessId", "id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "WhatsAppInboxMessage_businessId_messageKey_key" ON "WhatsAppInboxMessage"("businessId", "messageKey");
CREATE INDEX "WhatsAppInboxMessage_businessId_receivedAt_id_idx" ON "WhatsAppInboxMessage"("businessId", "receivedAt", "id");
CREATE INDEX "WhatsAppInboxMessage_businessId_customerId_idx" ON "WhatsAppInboxMessage"("businessId", "customerId");
CREATE INDEX "WhatsAppInboxMessage_businessId_expiresAt_idx" ON "WhatsAppInboxMessage"("businessId", "expiresAt");
