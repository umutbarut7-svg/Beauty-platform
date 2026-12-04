CREATE TABLE "AppointmentTicket" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "appointmentId" TEXT NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdById" TEXT NOT NULL,
    CONSTRAINT "AppointmentTicket_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "AppointmentTicket_businessId_appointmentId_fkey"
      FOREIGN KEY ("businessId", "appointmentId") REFERENCES "Appointment"("businessId", "id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "AppointmentTicket_businessId_appointmentId_key" ON "AppointmentTicket"("businessId", "appointmentId");

CREATE TABLE "AppointmentTicketLine" (
    "ticketId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "kind" TEXT NOT NULL,
    "referenceId" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "unitAmountMinor" BIGINT NOT NULL,
    CONSTRAINT "AppointmentTicketLine_pkey" PRIMARY KEY ("ticketId", "position"),
    CONSTRAINT "AppointmentTicketLine_ticketId_fkey" FOREIGN KEY ("ticketId") REFERENCES "AppointmentTicket"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "AppointmentTicketLine_amount_check" CHECK ("position" > 0 AND "quantity" > 0 AND "unitAmountMinor" >= 0),
    CONSTRAINT "AppointmentTicketLine_kind_check" CHECK ("kind" = 'SERVICE')
);
