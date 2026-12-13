/* eslint-disable @typescript-eslint/consistent-type-imports */
import {
  Controller,
  Delete,
  Get,
  Header,
  Param,
  Post,
  Query,
  Redirect,
} from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { CurrentUser, Public } from "../auth/auth.decorators.js";
import type { AuthenticatedUser } from "../auth/auth.types.js";
import { ResourceIdPipe } from "../businesses/resource-id.pipe.js";
import { ConnectorsService } from "./connectors.service.js";
import { oauthProviders } from "./google-oauth.js";

@Controller("businesses/:businessId/connectors")
export class ConnectorsController {
  constructor(private readonly service: ConnectorsService) {}

  @Get()
  @Header("Cache-Control", "no-store")
  list(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
  ) {
    return this.service.list(user, businessId);
  }

  @Post(":provider/authorize")
  @Header("Cache-Control", "no-store")
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  authorize(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Param("provider") provider: string,
  ) {
    return this.service.authorize(user, businessId, provider);
  }

  @Delete(":provider")
  @Header("Cache-Control", "no-store")
  disconnect(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Param("provider") provider: string,
  ) {
    return this.service.disconnect(user, businessId, provider);
  }
}

@Controller("connectors/oauth/:provider")
export class ConnectorCallbackController {
  constructor(private readonly service: ConnectorsService) {}

  @Public()
  @Get("callback")
  @Header("Cache-Control", "no-store")
  @Header("Referrer-Policy", "no-referrer")
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Redirect()
  async callback(
    @Param("provider") rawProvider: string,
    @Query("state") state: unknown,
    @Query("code") code: unknown,
    @Query("error") error: unknown,
  ) {
    const provider = oauthProviders.find(
      (item) => item.toLowerCase() === rawProvider,
    );
    const ok =
      provider &&
      (await this.service
        .finish(state, error === undefined ? code : undefined, provider)
        .catch(() => false));
    // Relative same-origin redirect removes the provider code from the visible URL.
    return { url: ok ? "./connected" : "./failed", statusCode: 303 };
  }

  @Public()
  @Get("connected")
  @Header("Cache-Control", "no-store")
  @Header("Content-Type", "text/plain; charset=utf-8")
  connected() {
    return "Sağlayıcı yetkilendirmesi kaydedildi. ORZELL işletme paneline dönüp bağlantı durumunu yenileyin.";
  }

  @Public()
  @Get("failed")
  @Header("Cache-Control", "no-store")
  @Header("Content-Type", "text/plain; charset=utf-8")
  failed() {
    return "Sağlayıcı yetkilendirmesi tamamlanamadı. ORZELL işletme paneline dönün.";
  }
}
