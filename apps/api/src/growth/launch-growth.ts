import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Header,
  Inject,
  Injectable,
  NotFoundException,
  Param,
  Post,
} from "@nestjs/common";
import { Equals } from "class-validator";
import { Throttle } from "@nestjs/throttler";
import { CurrentUser, Public } from "../auth/auth.decorators.js";
import type { AuthenticatedUser } from "../auth/auth.types.js";
import { PRISMA_SERVICE } from "../database/database.tokens.js";
import type { PrismaService } from "../database/prisma.service.js";
const version = "LAUNCH_INTEREST_V1";
class InterestDto {
  @Equals(version) consentVersion!: string;
}
function own(user: AuthenticatedUser) {
  if (user.role !== "CUSTOMER")
    throw new ForbiddenException("Customer account required");
}
function enabled(flag: string) {
  if (process.env[flag] !== "true")
    throw new NotFoundException("Feature unavailable");
}
const active = (now: Date) => ({
  status: "ACTIVE",
  business: { status: "ACTIVE", isPublic: true },
  versions: {
    some: {
      effectiveFrom: { lte: now },
      OR: [{ effectiveTo: null }, { effectiveTo: { gt: now } }],
    },
  },
});
type CodeRow = {
  code: string;
  expiresAt: Date | null;
  usageLimit: number | null;
  usageCount: number;
  businessId: string;
  business: { name: string };
  program: { businessId: string; marketId: string };
  marketId: string;
};
const valid = (r: CodeRow) =>
  r.businessId === r.program.businessId &&
  r.marketId === r.program.marketId &&
  (r.usageLimit === null || r.usageCount < r.usageLimit);
@Injectable()
export class LaunchGrowthService {
  constructor(@Inject(PRISMA_SERVICE) private readonly db: PrismaService) {}
  async interest(user: AuthenticatedUser) {
    own(user);
    const r = await this.db.launchInterest.findUnique({
      where: { ownerId: user.id },
      select: { createdAt: true },
    });
    return {
      actorId: user.id,
      registered: !!r,
      registeredAt: r?.createdAt ?? null,
      joiningEnabled: process.env.ORZELL_LAUNCH_INTEREST_ENABLED === "true",
    };
  }
  async join(user: AuthenticatedUser, input: InterestDto) {
    own(user);
    enabled("ORZELL_LAUNCH_INTEREST_ENABLED");
    if (input.consentVersion !== version)
      throw new ForbiddenException("Explicit consent required");
    await this.db.launchInterest.upsert({
      where: { ownerId: user.id },
      create: { ownerId: user.id, consentVersion: version },
      update: {},
    });
    return this.interest(user);
  }
  async withdraw(user: AuthenticatedUser) {
    own(user);
    // Withdrawal is available even when enrollment is disabled.
    await this.db.launchInterest.deleteMany({ where: { ownerId: user.id } });
    return this.interest(user);
  }
  async ownCodes(user: AuthenticatedUser) {
    own(user);
    enabled("ORZELL_REFERRAL_SHARE_ENABLED");
    const now = new Date();
    const rows: CodeRow[] = await this.db.referralCode.findMany({
      where: {
        ownerType: "USER",
        ownerId: user.id,
        revokedAt: null,
        OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
        program: active(now),
        business: { status: "ACTIVE", isPublic: true },
      },
      select: {
        code: true,
        expiresAt: true,
        usageLimit: true,
        usageCount: true,
        businessId: true,
        marketId: true,
        business: { select: { name: true } },
        program: { select: { businessId: true, marketId: true } },
      },
      orderBy: { id: "asc" },
      take: 51,
    });
    if (rows.length > 50) throw new ForbiddenException("Referral list limit");
    return {
      actorId: user.id,
      items: rows.filter(valid).map((r) => ({
        code: r.code,
        businessName: r.business.name,
        expiresAt: r.expiresAt,
      })),
    };
  }
  async preview(raw: string) {
    enabled("ORZELL_REFERRAL_SHARE_ENABLED");
    if (!/^[A-Z0-9]{6,32}$/.test(raw))
      throw new NotFoundException("Referral unavailable");
    const now = new Date();
    const r: CodeRow | null = await this.db.referralCode.findFirst({
      where: {
        code: raw,
        revokedAt: null,
        OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
        program: active(now),
        business: { status: "ACTIVE", isPublic: true },
      },
      select: {
        code: true,
        expiresAt: true,
        usageLimit: true,
        usageCount: true,
        businessId: true,
        marketId: true,
        business: { select: { name: true } },
        program: { select: { businessId: true, marketId: true } },
      },
    });
    if (!r || !valid(r)) throw new NotFoundException("Referral unavailable");
    return {
      code: r.code,
      businessName: r.business.name,
      expiresAt: r.expiresAt,
      attribution: "NOT_RECORDED",
    };
  }
}
@Controller("growth/launch")
@Throttle({ default: { limit: 10, ttl: 60000 } })
export class LaunchGrowthController {
  constructor(private readonly service: LaunchGrowthService) {}
  @Header("Cache-Control", "no-store") @Get("interest") interest(
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.interest(user);
  }
  @Header("Cache-Control", "no-store") @Post("interest") join(
    @CurrentUser() user: AuthenticatedUser,
    @Body() input: InterestDto,
  ) {
    return this.service.join(user, input);
  }
  @Header("Cache-Control", "no-store") @Post("interest/withdraw") withdraw(
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.withdraw(user);
  }
  @Header("Cache-Control", "no-store") @Get("referrals") codes(
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.ownCodes(user);
  }
  @Public()
  @Header("Cache-Control", "no-store")
  @Get("referrals/:code")
  preview(@Param("code") code: string) {
    return this.service.preview(code);
  }
}
