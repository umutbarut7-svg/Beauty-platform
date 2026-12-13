/* eslint-disable @typescript-eslint/consistent-type-imports */
import { createHash } from "node:crypto";
import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  Header,
  Inject,
  Injectable,
  Param,
  Post,
  ServiceUnavailableException,
} from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { Equals, IsString, Matches } from "class-validator";
import { CurrentUser } from "../auth/auth.decorators.js";
import type { AuthenticatedUser } from "../auth/auth.types.js";
import { PermissionsService } from "../auth/permissions.service.js";
import { ResourceIdPipe } from "../businesses/resource-id.pipe.js";
import { ConnectorsService } from "../connectors/connectors.service.js";
import { googleCalendarPilotId } from "../connectors/google-oauth.js";
import { PRISMA_SERVICE } from "../database/database.tokens.js";
import type { PrismaService } from "../database/prisma.service.js";
import { AuditService } from "../infrastructure/audit.service.js";
import {
  connectorJson,
  connectorRequestJson,
  providerNotFound,
} from "./connector-http.js";

const title = "ORZELL";
const appointmentIdFormat = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const fingerprintFormat = /^[0-9a-f]{64}$/;
const select = { id: true, startsAt: true, endsAt: true } as const;
const unavailable = () =>
  new ServiceUnavailableException("Google Calendar event pilot unavailable");
const digest = (parts: string[]) =>
  createHash("sha256").update(JSON.stringify(parts)).digest("hex");

type CalendarAppointment = { id: string; startsAt: Date; endsAt: Date };
type ReconciliationAppointment = CalendarAppointment & {
  status: "CONFIRMED" | "CANCELLED";
};

function eventIdentity(businessId: string, appointmentId: string) {
  return {
    id: digest([
      "ORZELL_GOOGLE_CALENDAR_APPOINTMENT_V1",
      businessId,
      appointmentId,
    ]),
    bookingMarker: digest([
      "ORZELL_GOOGLE_CALENDAR_MARKER_V1",
      businessId,
      appointmentId,
    ]),
  };
}

function reconciliationCandidate(
  businessId: string,
  calendarId: string,
  row: ReconciliationAppointment,
) {
  const base = candidate(businessId, calendarId, row);
  return {
    ...base,
    status: row.status,
    fingerprint: digest([base.fingerprint, row.status, "RECONCILE_V1"]),
  };
}

function assertApproval(input: ApprovedCalendarAppointment) {
  if (
    input.approved !== true ||
    !appointmentIdFormat.test(input.appointmentId) ||
    !fingerprintFormat.test(input.fingerprint)
  )
    throw new BadRequestException("Invalid Google Calendar event approval");
}

function candidate(
  businessId: string,
  calendarId: string,
  row: CalendarAppointment,
) {
  const startsAt = row.startsAt.toISOString();
  const endsAt = row.endsAt.toISOString();
  return {
    appointmentId: row.id,
    startsAt,
    endsAt,
    fingerprint: digest([businessId, calendarId, row.id, startsAt, endsAt]),
  };
}

function field(value: unknown, key: string): unknown {
  if (!value || typeof value !== "object" || Array.isArray(value))
    return undefined;
  return (value as Record<string, unknown>)[key];
}

class ApprovedCalendarAppointment {
  @IsString() @Matches(appointmentIdFormat) appointmentId!: string;
  @IsString() @Matches(fingerprintFormat) fingerprint!: string;
  @Equals(true) approved!: true;
}

@Injectable()
export class GoogleCalendarEventsService {
  constructor(
    private readonly permissions: PermissionsService,
    private readonly connectors: ConnectorsService,
    @Inject(PRISMA_SERVICE) private readonly db: PrismaService,
    private readonly audit: AuditService,
  ) {}

  private async authorize(user: AuthenticatedUser, businessId: string) {
    const calendarId = googleCalendarPilotId(businessId);
    if (!calendarId) throw unavailable();
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "appointment:manage",
    );
    // The shared vault independently verifies settings:update and the active session.
    const token = await this.connectors.getAccessToken(
      user,
      businessId,
      "GOOGLE_CALENDAR_EVENTS",
    );
    return { calendarId, token };
  }

  async candidates(user: AuthenticatedUser, businessId: string) {
    const { calendarId } = await this.authorize(user, businessId);
    const appointments = await this.db.appointment.findMany({
      where: { businessId, status: "CONFIRMED", startsAt: { gt: new Date() } },
      orderBy: [{ startsAt: "asc" }, { id: "asc" }],
      select,
      take: 20,
    });
    return {
      businessId,
      items: appointments.map((row: CalendarAppointment) =>
        candidate(businessId, calendarId, row),
      ),
    };
  }

  async create(
    user: AuthenticatedUser,
    businessId: string,
    approval: ApprovedCalendarAppointment,
  ) {
    assertApproval(approval);
    const { calendarId, token } = await this.authorize(user, businessId);
    const readCurrent = async () => {
      const row = await this.db.appointment.findFirst({
        where: {
          id: approval.appointmentId,
          businessId,
          status: "CONFIRMED",
          startsAt: { gt: new Date() },
        },
        select,
      });
      if (!row)
        throw new BadRequestException("Confirmed appointment unavailable");
      const current = candidate(businessId, calendarId, row);
      if (
        current.fingerprint !== approval.fingerprint ||
        row.endsAt <= row.startsAt
      )
        throw new BadRequestException(
          "Appointment changed; review the current time",
        );
      return current;
    };
    const current = await readCurrent();
    const { id, bookingMarker } = eventIdentity(
      businessId,
      current.appointmentId,
    );
    const collection = new URL(
      `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events`,
    );
    const fields =
      "id,status,summary,visibility,transparency,start(dateTime),end(dateTime),attendees,extendedProperties/private";
    const individual = new URL(collection.href + "/" + id);
    individual.searchParams.set("fields", fields);
    collection.search = new URLSearchParams({
      sendUpdates: "none",
      fields,
    }).toString();
    const matches = (event: unknown) => {
      const attendees = field(event, "attendees");
      return (
        field(event, "id") === id &&
        field(event, "status") === "confirmed" &&
        field(event, "summary") === title &&
        field(event, "visibility") === "private" &&
        field(event, "transparency") === "opaque" &&
        (attendees === undefined ||
          (Array.isArray(attendees) && attendees.length === 0)) &&
        field(
          field(field(event, "extendedProperties"), "private"),
          "orzellBooking",
        ) === bookingMarker &&
        Date.parse(String(field(field(event, "start"), "dateTime"))) ===
          Date.parse(current.startsAt) &&
        Date.parse(String(field(field(event, "end"), "dateTime"))) ===
          Date.parse(current.endsAt)
      );
    };
    // On an ambiguous write, verify the single deterministic event directly.
    const existing = await connectorRequestJson(
      individual,
      { headers: { authorization: `Bearer ${token}` } },
      { allowNotFound: true },
    );
    if (existing !== providerNotFound) {
      if (!matches(existing)) throw unavailable();
    } else {
      await this.audit.record({
        businessId,
        actorId: user.id,
        actorType: user.role,
        action: "GOOGLE_CALENDAR_EVENT_DISPATCH_APPROVED",
        resourceType: "Appointment",
        resourceId: current.appointmentId,
        result: "SUCCEEDED",
      });
      const verified = await this.authorize(user, businessId);
      if (calendarId !== verified.calendarId || token !== verified.token)
        throw unavailable();
      await readCurrent();
      let event: unknown;
      try {
        event = await connectorJson(collection, token, {
          id,
          summary: title,
          visibility: "private",
          transparency: "opaque",
          start: { dateTime: current.startsAt },
          end: { dateTime: current.endsAt },
          reminders: { useDefault: false, overrides: [] },
          extendedProperties: { private: { orzellBooking: bookingMarker } },
        });
      } catch {
        event = await connectorJson(individual, token);
      }
      if (!matches(event)) throw unavailable();
    }
    return {
      businessId,
      appointmentId: current.appointmentId,
      state: "VERIFIED",
    };
  }

  private async authorizeReconciliation(
    user: AuthenticatedUser,
    businessId: string,
  ) {
    if (process.env.ORZELL_GOOGLE_CALENDAR_RECONCILE_ENABLED !== "true")
      throw unavailable();
    return this.authorize(user, businessId);
  }

  private reconciliationFilter(businessId: string) {
    return {
      businessId,
      OR: [
        { status: "CONFIRMED" as const, startsAt: { gt: new Date() } },
        { status: "CANCELLED" as const, cancelledAt: { not: null } },
      ],
    };
  }

  async reconciliationCandidates(user: AuthenticatedUser, businessId: string) {
    const { calendarId } = await this.authorize(user, businessId);
    if (process.env.ORZELL_GOOGLE_CALENDAR_RECONCILE_ENABLED !== "true")
      return { businessId, items: [], enabled: false };
    const appointments = await this.db.appointment.findMany({
      where: this.reconciliationFilter(businessId),
      orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
      select: { ...select, status: true },
      take: 20,
    });
    return {
      businessId,
      enabled: true,
      items: appointments.map((row: ReconciliationAppointment) =>
        reconciliationCandidate(businessId, calendarId, row),
      ),
    };
  }

  async reconcile(
    user: AuthenticatedUser,
    businessId: string,
    approval: ApprovedCalendarAppointment,
  ) {
    assertApproval(approval);
    const { calendarId, token } = await this.authorizeReconciliation(
      user,
      businessId,
    );
    const readCurrent = async () => {
      const row: ReconciliationAppointment | null =
        await this.db.appointment.findFirst({
          where: {
            id: approval.appointmentId,
            ...this.reconciliationFilter(businessId),
          },
          select: { ...select, status: true },
        });
      if (
        !row ||
        row.endsAt <= row.startsAt ||
        (row.status !== "CONFIRMED" && row.status !== "CANCELLED")
      )
        throw new BadRequestException(
          "Appointment unavailable for Google Calendar reconciliation",
        );
      const current = reconciliationCandidate(businessId, calendarId, row);
      if (current.fingerprint !== approval.fingerprint)
        throw new ConflictException(
          "Appointment changed; review the current status and time",
        );
      return current;
    };

    const current = await readCurrent();
    const { id, bookingMarker } = eventIdentity(
      businessId,
      current.appointmentId,
    );
    const eventUrl = new URL(
      `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events/${id}`,
    );
    const fields =
      "id,etag,status,summary,visibility,transparency,start(dateTime),end(dateTime),attendees,attendeesOmitted,organizer(email,self),recurrence,recurringEventId,eventType,extendedProperties/private";
    eventUrl.searchParams.set("fields", fields);
    const isOrzellEvent = (event: unknown) => {
      const attendees = field(event, "attendees");
      const organizer = field(event, "organizer");
      return (
        field(event, "id") === id &&
        field(event, "status") === "confirmed" &&
        field(event, "summary") === title &&
        field(event, "visibility") === "private" &&
        field(event, "transparency") === "opaque" &&
        field(event, "recurrence") === undefined &&
        field(event, "recurringEventId") === undefined &&
        (field(event, "eventType") === undefined ||
          field(event, "eventType") === "default") &&
        field(event, "attendeesOmitted") !== true &&
        (attendees === undefined ||
          (Array.isArray(attendees) && attendees.length === 0)) &&
        field(organizer, "self") === true &&
        field(organizer, "email") === calendarId &&
        field(
          field(field(event, "extendedProperties"), "private"),
          "orzellBooking",
        ) === bookingMarker
      );
    };
    const sameTimes = (event: unknown) =>
      Date.parse(String(field(field(event, "start"), "dateTime"))) ===
        Date.parse(current.startsAt) &&
      Date.parse(String(field(field(event, "end"), "dateTime"))) ===
        Date.parse(current.endsAt);
    const event = await connectorJson(eventUrl, token);
    const etag = field(event, "etag");
    if (
      !isOrzellEvent(event) ||
      typeof etag !== "string" ||
      !/^"[A-Za-z0-9._-]{1,128}"$/.test(etag)
    )
      throw unavailable();

    const cancel = current.status === "CANCELLED";
    const receipt = {
      businessId,
      appointmentId: current.appointmentId,
      state: cancel ? "CANCELLED" : "UPDATED",
    };
    if (!cancel && sameTimes(event))
      return { ...receipt, state: "ALREADY_CURRENT" };

    await this.audit.record({
      businessId,
      actorId: user.id,
      actorType: user.role,
      action: cancel
        ? "GOOGLE_CALENDAR_EVENT_CANCEL_APPROVED"
        : "GOOGLE_CALENDAR_EVENT_RESCHEDULE_APPROVED",
      resourceType: "Appointment",
      resourceId: current.appointmentId,
      result: "SUCCEEDED",
    });
    const verified = await this.authorizeReconciliation(user, businessId);
    if (calendarId !== verified.calendarId || token !== verified.token)
      throw unavailable();
    await readCurrent();

    eventUrl.searchParams.set("sendUpdates", "none");
    const updated = await connectorRequestJson(eventUrl, {
      method: "PATCH",
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
        "if-match": etag,
      },
      body: JSON.stringify(
        cancel
          ? { status: "cancelled" }
          : {
              start: { dateTime: current.startsAt },
              end: { dateTime: current.endsAt },
            },
      ),
    });
    if (
      cancel
        ? field(updated, "id") !== id ||
          field(updated, "status") !== "cancelled"
        : !isOrzellEvent(updated) || !sameTimes(updated)
    )
      throw unavailable();
    return receipt;
  }
}

@Controller("businesses/:businessId/connectors/google-calendar/events")
export class GoogleCalendarEventsController {
  constructor(private readonly service: GoogleCalendarEventsService) {}

  @Get("candidates")
  @Header("Cache-Control", "no-store")
  @Throttle({ default: { limit: 8, ttl: 60_000 } })
  candidates(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
  ) {
    return this.service.candidates(user, businessId);
  }

  @Get("reconciliation-candidates")
  @Header("Cache-Control", "no-store")
  @Throttle({ default: { limit: 8, ttl: 60_000 } })
  reconciliationCandidates(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
  ) {
    return this.service.reconciliationCandidates(user, businessId);
  }

  @Post("reconcile")
  @Header("Cache-Control", "no-store")
  @Throttle({ default: { limit: 3, ttl: 60_000 } })
  reconcile(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Body() approval: ApprovedCalendarAppointment,
  ) {
    return this.service.reconcile(user, businessId, approval);
  }

  @Post()
  @Header("Cache-Control", "no-store")
  @Throttle({ default: { limit: 3, ttl: 60_000 } })
  create(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Body() approval: ApprovedCalendarAppointment,
  ) {
    return this.service.create(user, businessId, approval);
  }
}
