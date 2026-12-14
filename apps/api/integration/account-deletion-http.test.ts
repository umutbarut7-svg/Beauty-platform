import { randomUUID } from "node:crypto";
import { ValidationPipe } from "@nestjs/common";
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from "@nestjs/platform-fastify";
import { Test } from "@nestjs/testing";
import { PrismaClient } from "@prisma/client";
import { hash } from "bcryptjs";
import { afterAll, expect, it, vi } from "vitest";
import { AppModule } from "../src/app.module.js";

const databaseUrl = process.env.STAGE32_TEST_DATABASE_URL;
if (
  databaseUrl !==
    "postgresql://postgres:postgres@localhost:5432/beauty_platform_ci?schema=public" ||
  process.env.DATABASE_URL !== databaseUrl
) {
  throw new Error(
    "Account erasure acceptance requires disposable CI PostgreSQL",
  );
}
const db = new PrismaClient({ datasourceUrl: databaseUrl });
afterAll(() => db.$disconnect());

it("accepts and completes erasure through the signed-in HTTP flow", async () => {
  const password = randomUUID();
  const email = () => `erasure-${randomUUID()}@example.test`;
  const subjectEmail = email();
  const otherEmail = email();
  const operator = await db.user.create({
    data: {
      email: email(),
      passwordHash: await hash(password, 12),
      role: "SUPER_ADMIN",
    },
  });
  vi.stubEnv("NODE_ENV", "test");
  vi.stubEnv("JWT_ACCESS_SECRET", randomUUID() + randomUUID());
  vi.stubEnv("JWT_REFRESH_SECRET", randomUUID() + randomUUID());
  vi.stubEnv("JWT_ACCESS_TTL", "15m");
  vi.stubEnv("JWT_REFRESH_TTL", "30d");
  vi.stubEnv("MVP_REDIS_ENABLED", "false");
  vi.stubEnv("AI_MAX_ESTIMATED_COST_MICROS", "0");

  let app: NestFastifyApplication | undefined;
  try {
    const module = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = module.createNestApplication<NestFastifyApplication>(
      new FastifyAdapter(),
    );
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.listen(0, "127.0.0.1");
    const base = await app.getUrl();
    const request = (path: string, token?: string, body?: object) =>
      fetch(base + path, {
        method: body ? "POST" : "GET",
        headers: {
          ...(body ? { "Content-Type": "application/json" } : {}),
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
      });
    const signIn = async (mode: "register" | "login", address: string) => {
      const response = await request(`/auth/${mode}`, undefined, {
        email: address,
        password,
      });
      expect(response.status).toBe(mode === "register" ? 201 : 200);
      return (await response.json()) as {
        user: { id: string };
        accessToken: string;
        refreshToken: string;
      };
    };

    const subject = await signIn("register", subjectEmail);
    const other = await signIn("register", otherEmail);
    const reviewer = await signIn("login", operator.email);
    const path = "/auth/account-deletion";
    expect((await request(path)).status).toBe(401);
    const empty = await request(path, subject.accessToken);
    expect(empty.status).toBe(200);
    expect(await empty.json()).toEqual({ request: null });

    expect(
      (
        await request(path, subject.accessToken, {
          password: "incorrect",
          confirm: true,
        })
      ).status,
    ).toBe(403);
    const submit = () =>
      request(path, subject.accessToken, { password, confirm: true });
    const submitted = await submit();
    expect(submitted.status).toBe(202);
    const receipt = (await submitted.json()) as { id: string };
    expect(receipt.id).toEqual(expect.any(String));
    const retry = await submit();
    expect(retry.status).toBe(202);
    expect(await retry.json()).toEqual(receipt);
    const foreignReceipt = await request(path, other.accessToken);
    expect(await foreignReceipt.json()).toEqual({ request: null });

    const completion = {
      retentionReviewed: true,
      evidenceRef: "ci-case-" + randomUUID(),
    };
    const completionPath = `${path}/${receipt.id}/complete`;
    expect(
      (await request(completionPath, other.accessToken, completion)).status,
    ).toBe(403);
    const completed = await request(
      completionPath,
      reviewer.accessToken,
      completion,
    );
    expect(completed.status).toBe(200);
    expect(await completed.json()).toMatchObject({
      id: receipt.id,
      completedAt: expect.any(String),
    });
    expect((await request("/auth/me", subject.accessToken)).status).toBe(401);
    expect(
      (
        await request("/auth/refresh", undefined, {
          refreshToken: subject.refreshToken,
        })
      ).status,
    ).toBe(401);
    expect(
      (
        await request("/auth/login", undefined, {
          email: subjectEmail,
          password,
        })
      ).status,
    ).toBe(401);
    expect((await request("/auth/me", other.accessToken)).status).toBe(200);
    expect(
      await db.accountDeletionRequest.findUnique({
        where: { id: receipt.id },
      }),
    ).toMatchObject({
      userId: subject.user.id,
      completedBy: operator.id,
      evidenceRef: completion.evidenceRef,
    });
    expect(
      await db.refreshSession.count({ where: { userId: subject.user.id } }),
    ).toBe(0);
  } finally {
    await app?.close();
    vi.unstubAllEnvs();
  }
}, 60_000);
