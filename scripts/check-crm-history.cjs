/* eslint-disable @typescript-eslint/no-require-imports */
/* global require, process, console, URL, document, innerWidth */
const assert = require("node:assert/strict");
const { expect, webkit } = require("@playwright/test");
const { main } = require("./orzell-web-server.cjs");

async function journey(browser, origin, width) {
  const page = await browser.newPage({ viewport: { width, height: 844 } });
  const businessId = "business-1";
  const customer = {
    id: "profile-1",
    businessId,
    firstName: "Ada",
    lastName: "Deneme",
  };
  const customerPath = `/businesses/${businessId}/customers`;
  const ids = Array.from({ length: 205 }, (_, i) => `appointment-${i + 1}`);
  const rows = ids.map((id, i) => ({
    id,
    businessId,
    businessCustomerId: customer.id,
    startsAt: "2026-12-01T10:00:00Z",
    status: "COMPLETED",
    service: { name: `Geçmiş ${String(i + 1).padStart(3, "0")}` },
  }));
  const cursors = [];
  const unexpected = [];
  let injectForeignRow = true;
  try {
    await page.route("**/*", async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.origin === origin) return route.continue();
      if (url.origin !== "https://preview.13-51-112-228.sslip.io") {
        unexpected.push(url.origin);
        return route.abort();
      }
      const headers = {
        "access-control-allow-origin": origin,
        "access-control-allow-headers": "authorization,content-type",
        "access-control-allow-methods": "GET,POST,OPTIONS",
      };
      if (request.method() === "OPTIONS")
        return route.fulfill({ status: 204, headers });
      const endpoint = url.pathname.replace(/^\/api/, "");
      let data;
      if (endpoint === "/auth/login") {
        data = {
          accessToken: "synthetic",
          refreshToken: "synthetic",
          user: { id: "user", role: "CUSTOMER" },
        };
      } else if (endpoint === "/businesses") {
        data = [{ id: businessId, name: "Deneme Salonu", isVerified: false }];
      } else if (endpoint === customerPath) {
        data = {
          items: [customer],
          page: 1,
          pages: 1,
          activityVersion: 1,
          appointmentHistoryVersion: 1,
        };
      } else if (endpoint === `${customerPath}/${customer.id}`) {
        data = {
          customer,
          summary: { completedAppointments: 205, upcomingAppointments: 0 },
        };
      } else if (endpoint === `${customerPath}/${customer.id}/history/page`) {
        assert.equal(request.method(), "GET");
        assert.equal(url.searchParams.get("limit"), "50");
        const after = url.searchParams.get("after");
        cursors.push(after);
        const start = after ? ids.indexOf(after) + 1 : 0;
        assert.ok(!after || start > 0);
        const items = rows.slice(start, start + 50);
        const nextCursor = start + 50 < rows.length ? items.at(-1).id : null;
        if (injectForeignRow && after) {
          injectForeignRow = false;
          data = {
            items: [
              ...items,
              {
                ...items[0],
                id: "foreign",
                businessId: "foreign-business",
                service: { name: "Yabancı Randevu" },
              },
            ],
            nextCursor,
          };
        } else {
          data = {
            items: after ? [rows[start - 1], ...items, items[0]] : items,
            nextCursor,
          };
        }
      } else {
        unexpected.push(endpoint);
        return route.abort();
      }
      return route.fulfill({ status: 200, headers, json: data });
    });

    const button = (name) => page.getByRole("button", { name, exact: true });
    const entries = page.getByRole("button", { name: /^Geçmiş \d{3} ·/ });
    await page.goto(origin);
    await page.getByLabel("E-posta", { exact: true }).fill("test@example.test");
    await page
      .getByLabel("Parola", { exact: true })
      .fill("Synthetic-password-33");
    await button("Giriş yap").click();
    await page.getByRole("tab", { name: "Hesabım", exact: true }).click();
    await button("İşletme alanına geç").click();
    await button("Müşteriler (CRM)").click();
    await button("Müşterileri listele").click();
    await button("Ada Deneme").click();
    await button("Randevular").click();
    await expect(entries).toHaveCount(50);
    await button("Daha fazla göster").click();
    await expect(
      page.getByText("Bağlantı kurulamadı. Yeniden deneyin."),
    ).toBeVisible();
    await expect(page.getByText("Yabancı Randevu")).toHaveCount(0);
    await expect(entries).toHaveCount(50);
    for (const count of [100, 150, 200, 205]) {
      await button("Daha fazla göster").click();
      await expect(entries).toHaveCount(count);
    }
    await expect(button("Daha fazla göster")).toHaveCount(0);
    assert.deepEqual(cursors, [
      null,
      ids[49],
      ids[49],
      ids[99],
      ids[149],
      ids[199],
    ]);
    assert.equal(new Set(await entries.allTextContents()).size, 205);
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth > innerWidth,
      ),
      false,
    );
    assert.deepEqual(unexpected, []);
  } finally {
    await page.close();
  }
}

main(async (chromium, origin) => {
  await journey(chromium, origin, 1366);
  const safari = await webkit.launch({ headless: true });
  try {
    await journey(safari, origin, 390);
  } finally {
    await safari.close();
  }
}).catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
