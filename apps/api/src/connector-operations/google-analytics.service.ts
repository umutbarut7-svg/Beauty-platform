/* eslint-disable @typescript-eslint/consistent-type-imports */
import { Injectable, ServiceUnavailableException } from "@nestjs/common";
import type { AuthenticatedUser } from "../auth/auth.types.js";
import { PermissionsService } from "../auth/permissions.service.js";
import { ConnectorsService } from "../connectors/connectors.service.js";
import { connectorJson } from "./connector-http.js";

const metrics = ["activeUsers", "sessions", "screenPageViews"] as const;
const unavailable = () =>
  new ServiceUnavailableException("Google Analytics report unavailable");

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw unavailable();
  return value as Record<string, unknown>;
}

function total(value: unknown) {
  const { value: raw } = object(value);
  if (typeof raw !== "string" || !/^[0-9]{1,16}$/.test(raw))
    throw unavailable();
  const amount = Number(raw);
  if (!Number.isSafeInteger(amount)) throw unavailable();
  return amount;
}

@Injectable()
export class GoogleAnalyticsService {
  constructor(
    private readonly permissions: PermissionsService,
    private readonly connectors: ConnectorsService,
  ) {}

  async report(user: AuthenticatedUser, businessId: string) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "settings:update",
    );
    const propertyId = process.env.ORZELL_GOOGLE_ANALYTICS_PROPERTY_ID;
    if (
      process.env.ORZELL_GOOGLE_ANALYTICS_REPORT_ENABLED !== "true" ||
      process.env.ORZELL_GOOGLE_ANALYTICS_PILOT_BUSINESS_ID !== businessId ||
      !propertyId ||
      !/^[1-9][0-9]{0,19}$/.test(propertyId)
    )
      throw unavailable();

    const token = await this.connectors.getAccessToken(
      user,
      businessId,
      "GOOGLE_ANALYTICS",
    );
    const url = new URL(
      `https://analyticsdata.googleapis.com/v1beta/properties/${propertyId}:runReport`,
    );
    const result = object(
      await connectorJson(url, token, {
        dateRanges: [{ startDate: "30daysAgo", endDate: "yesterday" }],
        metrics: metrics.map((name) => ({ name })),
        limit: "1",
      }),
    );
    const headers = result.metricHeaders;
    if (
      !Array.isArray(headers) ||
      headers.length !== metrics.length ||
      !metrics.every((name, index) => object(headers[index]).name === name)
    )
      throw unavailable();
    const rows = result.rows ?? [];
    if (
      !Array.isArray(rows) ||
      rows.length > 1 ||
      (result.rowCount !== undefined && result.rowCount !== rows.length)
    )
      throw unavailable();
    if (!rows.length) return { businessId, days: 30, totals: null };
    const values = object(rows[0]).metricValues;
    if (!Array.isArray(values) || values.length !== metrics.length)
      throw unavailable();
    return {
      businessId,
      days: 30,
      totals: {
        activeUsers: total(values[0]),
        sessions: total(values[1]),
        screenPageViews: total(values[2]),
      },
    };
  }
}
