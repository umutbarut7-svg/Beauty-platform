/* eslint-disable @typescript-eslint/consistent-type-imports */
import { Injectable, ServiceUnavailableException } from "@nestjs/common";
import { hasAsciiControlCharacters } from "@beauty-platform/types";
import type { AuthenticatedUser } from "../auth/auth.types.js";
import { PermissionsService } from "../auth/permissions.service.js";
import { connectorJson } from "./connector-http.js";

const unavailable = () =>
  new ServiceUnavailableException("WhatsApp Business account unavailable");

@Injectable()
export class WhatsAppBusinessService {
  constructor(private readonly permissions: PermissionsService) {}

  async account(user: AuthenticatedUser, businessId: string) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "settings:update",
    );
    const {
      ORZELL_WHATSAPP_SYNC_ENABLED: enabled,
      ORZELL_WHATSAPP_PILOT_BUSINESS_ID: pilotBusinessId,
      ORZELL_WHATSAPP_BUSINESS_ACCOUNT_ID: accountId,
      ORZELL_WHATSAPP_SYSTEM_TOKEN: token,
      ORZELL_META_GRAPH_VERSION: version,
    } = process.env;
    if (
      enabled !== "true" ||
      pilotBusinessId !== businessId ||
      !accountId ||
      !/^[0-9]{1,32}$/.test(accountId) ||
      !token ||
      !/^[!-~]{1,8192}$/.test(token) ||
      !version ||
      !/^v[1-9][0-9]\.0$/.test(version)
    )
      throw unavailable();

    const url = new URL(`https://graph.facebook.com/${version}/${accountId}`);
    url.searchParams.set("fields", "id,name");
    const raw = await connectorJson(url, token);
    if (!raw || typeof raw !== "object" || Array.isArray(raw))
      throw unavailable();
    const { id, name } = raw as Record<string, unknown>;
    if (
      id !== accountId ||
      typeof name !== "string" ||
      !name.trim() ||
      name.length > 500 ||
      hasAsciiControlCharacters(name)
    )
      throw unavailable();
    return { businessId, account: { id, name } };
  }
}
