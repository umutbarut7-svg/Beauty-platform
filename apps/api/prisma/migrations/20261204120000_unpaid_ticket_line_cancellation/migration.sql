ALTER TABLE "TicketLineReturn"
  ADD COLUMN "waivedMinor" BIGINT NOT NULL DEFAULT 0 CHECK ("waivedMinor" >= 0),
  ADD COLUMN "reason" VARCHAR(500);
