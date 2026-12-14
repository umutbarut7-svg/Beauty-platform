ALTER TABLE "Notification" ADD COLUMN "messageId" TEXT;
CREATE INDEX "Notification_businessId_messageId_idx" ON "Notification"("businessId", "messageId");
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_businessId_messageId_fkey" FOREIGN KEY ("businessId", "messageId") REFERENCES "Message"("businessId", "id") ON DELETE CASCADE ON UPDATE CASCADE;
