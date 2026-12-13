/* eslint-disable @typescript-eslint/consistent-type-imports */
import { Injectable, ServiceUnavailableException } from "@nestjs/common";
import type { AuthenticatedUser } from "../auth/auth.types.js";
import { PermissionsService } from "../auth/permissions.service.js";
import { ConnectorsService } from "../connectors/connectors.service.js";
import { connectorRequestJson } from "./connector-http.js";

const unavailable = () =>
  new ServiceUnavailableException("Google Ads account inventory unavailable");

@Injectable()
export class GoogleAdsService {
  constructor(
    private readonly permissions: PermissionsService,
    private readonly connectors: ConnectorsService,
  ) {}

  async accounts(user: AuthenticatedUser, businessId: string) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "growth:manage",
    );
    const {
      ORZELL_GOOGLE_ADS_SYNC_ENABLED: enabled,
      ORZELL_GOOGLE_ADS_PILOT_BUSINESS_ID: allowedBusiness,
      ORZELL_GOOGLE_ADS_API_VERSION: version,
      ORZELL_GOOGLE_ADS_DEVELOPER_TOKEN: developerToken,
    } = process.env;
    if (
      enabled !== "true" ||
      allowedBusiness !== businessId ||
      !version ||
      !/^v[1-9][0-9]$/.test(version) ||
      !developerToken ||
      !/^[a-zA-Z0-9_-]{1,128}$/.test(developerToken)
    )
      throw unavailable();

    const access = await this.connectors.getAccessToken(
      user,
      businessId,
      "GOOGLE_ADS",
    );
    const raw = await connectorRequestJson(
      new URL(
        `https://googleads.googleapis.com/${version}/customers:listAccessibleCustomers`,
      ),
      {
        method: "GET",
        headers: {
          authorization: `Bearer ${access}`,
          "developer-token": developerToken,
        },
      },
    );
    if (!raw || typeof raw !== "object" || Array.isArray(raw) || "error" in raw)
      throw unavailable();
    const names = "resourceNames" in raw ? raw.resourceNames : [];
    if (!Array.isArray(names) || names.length > 500) throw unavailable();
    const seen = new Set<string>();
    const items = names.map((name) => {
      if (
        typeof name !== "string" ||
        !/^customers\/[0-9]{10}$/.test(name) ||
        seen.has(name)
      )
        throw unavailable();
      seen.add(name);
      return { id: name.slice("customers/".length) };
    });
    return { businessId, items };
  }
}
