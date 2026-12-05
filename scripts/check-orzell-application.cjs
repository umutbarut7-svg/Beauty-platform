/* eslint-disable @typescript-eslint/no-require-imports */
/* global require, process, console, URL, document, innerWidth */
// Synthetic UI contract tests. Every non-local request is intercepted or aborted.
const assert = require("node:assert/strict");
const path = require("node:path");
const { expect, webkit } = require("@playwright/test");
const { main } = require("./orzell-web-server.cjs");

async function journey(browser, origin, output, engine) {
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    timezoneId: "Europe/Istanbul",
  });
  const errors = [],
    unexpected = [],
    calls = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const appointmentPayments = [];
  let appointmentTicket = null;
  let cashOpen = null;
  let cashClosed = null;
  const drawerMovements = [];
  const shiftPath = "/businesses/business-1/financial/cash-shift";
  let passportAvailable = false;
  let bookings = [],
    deny = false,
    catalogueMode = "legacy",
    availabilityMode = "slots",
    failResultRead = false,
    failResultWrite = false;
  const results = new Map(),
    resultWrites = [];
  const startsAt =
    new Date(Date.now() + 86400000 * 3).toISOString().slice(0, 10) +
    "T10:00:00.000Z";
  const rescheduleDay = new Date(Date.now() + 86400000 * 5)
    .toISOString()
    .slice(0, 10);
  const newStart = rescheduleDay + "T12:00:00.000Z";
  let rescheduleAttempts = 0;
  const business = {
    id: "business-1",
    name: "Deneme Salonu",
    isVerified: false,
  };
  const service = {
    id: "service-1",
    name: "Saç bakımı",
    price: "250.75",
    currency: "TRY",
    durationMinutes: 45,
  };
  await page.route("**/*", async (route) => {
    const request = route.request(),
      url = new URL(request.url());
    if (url.origin === origin) return route.continue();
    if (url.origin !== "https://preview.13-51-112-228.sslip.io") {
      unexpected.push(url.origin);
      return route.abort();
    }
    const headers = {
      "access-control-allow-origin": origin,
      "access-control-allow-headers": "authorization,content-type",
      "access-control-allow-methods": "GET,POST,PATCH,OPTIONS",
    };
    if (request.method() === "OPTIONS")
      return route.fulfill({ status: 204, headers });
    const endpoint = url.pathname.replace(/^\/api/, "");
    calls.push({
      endpoint,
      method: request.method(),
      body: request.postDataJSON(),
    });
    let value,
      status = 200;
    if (endpoint === "/auth/login" || endpoint === "/auth/register")
      value = {
        accessToken: "synthetic-token",
        refreshToken: "synthetic-refresh",
        user: { id: "user-1", role: "CUSTOMER" },
      };
    else if (endpoint === "/auth/logout") value = { ok: true };
    else if (endpoint === "/discovery/search")
      value = {
        items:
          url.searchParams.get("query") === "none"
            ? []
            : [
                {
                  businessId: business.id,
                  name: business.name,
                  city: "İstanbul",
                  verified: false,
                },
              ],
      };
    else if (endpoint === "/mvp/v1/catalog/business-1")
      value = {
        ...business,
        services: [service],
        locations: [
          { id: "location-1", name: "Merkez" },
          { id: "location-2", name: "Merkez" },
        ],
        staff: [
          {
            id: "staff-1",
            displayName: "Deneme Uzmanı",
            ...(catalogueMode === "scoped"
              ? { locations: [{ locationId: "location-2" }] }
              : {}),
            services: [{ serviceId: service.id }],
          },
        ],
      };
    else if (endpoint === "/businesses/business-1/availability") {
      assert.equal(url.searchParams.get("locationId"), "location-2");
      if (availabilityMode === "error") {
        status = 404;
        value = {
          message: "Active staff member is not assigned to this location",
        };
      } else
        value =
          availabilityMode === "empty"
            ? []
            : [{ startsAt, staffId: "staff-1" }];
    } else if (
      endpoint === "/businesses/business-1/appointments" &&
      request.method() === "POST"
    ) {
      const body = request.postDataJSON();
      assert.deepEqual(
        Object.keys(body).sort(),
        [
          "bookForSelf",
          "locationId",
          "serviceId",
          "staffMemberId",
          "startsAt",
        ].sort(),
      );
      assert.equal(body.bookForSelf, true);
      assert.equal(body.locationId, "location-2");
      assert.equal(body.staffMemberId, "staff-1");
      assert.equal(body.serviceId, service.id);
      value = {
        id: "booking-1",
        businessId: business.id,
        service,
        price: service.price,
        currency: service.currency,
        startsAt,
        status: "PENDING",
      };
      bookings = [value];
    } else if (endpoint === "/mvp/v1/bookings") {
      if (url.searchParams.get("cursor") === "older") {
        value = {
          items: bookings.length
            ? [
                {
                  ...bookings[0],
                  id: "older-booking",
                  service: { name: "Eski bakım" },
                },
              ]
            : [],
          nextCursor: null,
        };
      } else {
        value = {
          items: bookings,
          nextCursor: bookings.length ? "older" : null,
        };
      }
    } else if (endpoint.endsWith("/result")) {
      const appointmentId = endpoint.split("/").at(-2);
      if (request.method() === "POST") {
        const body = request.postDataJSON();
        resultWrites.push({ appointmentId, body });
        if (failResultWrite) {
          status = 503;
          value = {};
        } else {
          value = {
            id: "result-" + appointmentId,
            appointmentId,
            businessId: business.id,
            summary: body.summary,
            satisfaction: null,
          };
          results.set(appointmentId, value);
        }
      } else if (failResultRead) {
        status = 503;
        value = {};
      } else value = { result: results.get(appointmentId) ?? null };
    } else if (endpoint.endsWith("/cancel")) {
      bookings = bookings.map((b) => ({ ...b, status: "CANCELLED" }));
      value = bookings[0];
    } else if (endpoint === "/mvp/v1/passport")
      value = {
        items: passportAvailable
          ? [
              {
                id: "published-result",
                appointmentId: "completed-booking",
                businessId: business.id,
                createdAt: startsAt,
                summary: "Kayıtlı bakım sonucu",
                satisfaction: { outcome: "SATISFIED" },
                appointment: {
                  startsAt,
                  completedAt: startsAt,
                  service,
                  business: { name: business.name },
                },
              },
            ]
          : [],
      };
    else if (endpoint === "/businesses") {
      value = [business];
      if (deny) {
        status = 403;
        value = { message: "Forbidden" };
      }
    } else if (endpoint === "/businesses/business-1/appointments")
      value = bookings;
    else if (
      endpoint ===
      "/businesses/business-1/financial/tickets/ticket-first/lines/2/returns"
    ) {
      const { requestId, ...returnLine } = request.postDataJSON();
      assert.match(requestId, /^line-return-/);
      assert.deepEqual(returnLine, {
        quantity: 1,
        restock: true,
        reason: "Satılabilir",
        allocations: [{ originalEntryId: "payment-1", amountMinor: "2500" }],
      });
      appointmentTicket.lines[1].returnedQuantity = 1;
      value = {
        id: "return-first",
        businessId: "business-1",
        ticketId: "ticket-first",
        position: 2,
        quantity: 1,
        restocked: true,
      };
      status = 201;
    } else if (endpoint === "/businesses/business-1/products")
      value = {
        items: [
          {
            id: "retail-1",
            name: "Şampuan",
            unit: "UNIT",
            price: "25.00",
            currency: "TRY",
            isActive: true,
          },
          {
            id: "inactive",
            name: "Pasif ürün",
            unit: "UNIT",
            price: "25.00",
            currency: "TRY",
            isActive: false,
          },
        ],
        nextCursor: null,
      };
    else if (
      endpoint ===
      "/businesses/business-1/appointments/booking-1/self-reschedule"
    ) {
      if (request.method() === "GET") {
        assert.equal(url.searchParams.get("date"), rescheduleDay);
        value = {
          businessId: business.id,
          appointmentId: "booking-1",
          date: rescheduleDay,
          timezone: "Europe/Istanbul",
          currentStartsAt: startsAt,
          items: [
            { startsAt: newStart, endsAt: rescheduleDay + "T12:30:00.000Z" },
          ],
        };
      } else {
        assert.equal(request.method(), "PATCH");
        assert.deepEqual(request.postDataJSON(), {
          startsAt: newStart,
          expectedStartsAt: startsAt,
        });
        bookings = bookings.map((item) =>
          item.id === "booking-1" ? { ...item, startsAt: newStart } : item,
        );
        value = bookings.find((item) => item.id === "booking-1");
      }
    } else if (
      endpoint ===
      "/businesses/business-1/appointments/reschedule-one/reschedule-options"
    ) {
      assert.equal(url.searchParams.get("date"), rescheduleDay);
      value = {
        businessId: business.id,
        appointmentId: "reschedule-one",
        date: rescheduleDay,
        timezone: "Europe/Istanbul",
        currentStartsAt: startsAt,
        items: [
          { startsAt: newStart, endsAt: rescheduleDay + "T12:30:00.000Z" },
        ],
      };
    } else if (
      endpoint === "/businesses/business-1/appointments/reschedule-one" &&
      request.method() === "PATCH"
    ) {
      assert.deepEqual(request.postDataJSON(), {
        startsAt: newStart,
        expectedStartsAt: startsAt,
      });
      rescheduleAttempts++;
      if (rescheduleAttempts === 1) {
        status = 409;
        value = { message: "Requested reschedule slot is unavailable" };
      } else {
        bookings = bookings.map((item) =>
          item.id === "reschedule-one" ? { ...item, startsAt: newStart } : item,
        );
        value = bookings.find((item) => item.id === "reschedule-one");
      }
    } else if (
      endpoint ===
      "/businesses/business-1/financial/appointments/completed-first/ticket"
    ) {
      if (request.method() === "POST") {
        assert.equal(appointmentTicket, null);
        assert.deepEqual(request.postDataJSON(), {
          products: [{ productId: "retail-1", quantity: 2 }],
        });
        appointmentTicket = {
          id: "ticket-first",
          businessId: "business-1",
          appointmentId: "completed-first",
          currency: "TRY",
          lines: [
            {
              position: 1,
              kind: "SERVICE",
              label: "İlk bakım",
              quantity: 1,
              unitAmountMinor: "25075",
            },
            {
              position: 2,
              kind: "PRODUCT",
              label: "Şampuan",
              quantity: 2,
              unitAmountMinor: "2500",
            },
          ],
        };
        status = 201;
      }
      value = { ticket: appointmentTicket };
    } else if (
      endpoint ===
      "/businesses/business-1/financial/appointments/completed-first/collection"
    ) {
      if (request.method() === "POST") {
        const payload = request.postDataJSON();
        const expected =
          appointmentPayments.length === 0
            ? { method: "POS", amountMinor: "10075" }
            : { method: "BANK_TRANSFER", amountMinor: "20000" };
        const { requestId, ...payment } = payload;
        assert.match(requestId, /^collection-/);
        assert.deepEqual(payment, expected);
        value = {
          id: "payment-" + (appointmentPayments.length + 1),
          businessId: "business-1",
          appointmentId: "completed-first",
          method: payment.method,
          amountMinor: payment.amountMinor,
          currency: "TRY",
        };
        appointmentPayments.push(value);
        status = 201;
      } else {
        value = {
          businessId: "business-1",
          appointmentId: "completed-first",
          currency: "TRY",
          remainingMinor: String(
            30075 -
              appointmentPayments.reduce(
                (total, row) => total + Number(row.amountMinor),
                0,
              ),
          ),
          items: appointmentPayments,
        };
      }
    } else if (endpoint === shiftPath && request.method() === "GET")
      value = {
        businessId: "business-1",
        currency: "TRY",
        current: cashOpen,
        lastClosed: cashClosed,
        movements: drawerMovements,
      };
    else if (endpoint === shiftPath && request.method() === "POST") {
      assert.equal(cashOpen, null);
      assert.deepEqual(request.postDataJSON(), {
        amountMinor: "125050",
        currency: "TRY",
      });
      cashOpen = {
        id: "shift-1",
        businessId: "business-1",
        currency: "TRY",
        openingMinor: "125050",
        expectedClosingMinor: "125050",
        countedClosingMinor: null,
      };
      value = cashOpen;
      status = 201;
    } else if (
      endpoint === shiftPath + "/shift-1/movements" &&
      request.method() === "POST"
    ) {
      assert.ok(cashOpen);
      const { requestId, ...movement } = request.postDataJSON();
      assert.match(requestId, /^drawer-/);
      assert.deepEqual(movement, {
        direction: "IN",
        amountMinor: "35025",
        reason: "Bozuk para takviyesi",
      });
      value = {
        ...movement,
        id: "drawer-in-one",
        businessId: business.id,
        shiftId: cashOpen.id,
        actorId: "staff-one",
        currency: "TRY",
      };
      cashOpen.expectedClosingMinor = "160075";
      drawerMovements.push(value);
      status = 201;
    } else if (endpoint.endsWith("/financial/daily-close")) {
      value = {
        businessId: business.id,
        timezone: "Europe/Istanbul",
        day: "2026-12-04",
        shifts: [],
        totals: [
          {
            currency: "TRY",
            collectedMinor: "25075",
            refundedMinor: "0",
            commissionMinor: "5075",
            platformFeeMinor: "0",
            discountMinor: "0",
            netMinor: "20000",
            tenders: [
              { method: "POS", collectedMinor: "25075", refundedMinor: "0" },
            ],
            staff: [
              {
                actorId: "staff-one",
                name: "Deneme Uzmanı",
                ticketCount: 1,
                collectedMinor: "25075",
                refundedMinor: "0",
                cashInMinor: "35025",
                cashOutMinor: "0",
              },
            ],
          },
        ],
      };
    } else if (
      endpoint === shiftPath + "/shift-1/close" &&
      request.method() === "POST"
    ) {
      assert.ok(cashOpen);
      assert.deepEqual(request.postDataJSON(), {
        countedMinor: "150075",
        varianceReason: "Sayım fişi",
      });
      cashClosed = {
        ...cashOpen,
        countedClosingMinor: "150075",
        expectedClosingMinor: "160075",
        closingVarianceMinor: "-10000",
        closingVarianceReason: "Sayım fişi",
      };
      cashOpen = null;
      value = cashClosed;
      status = 201;
    } else if (endpoint.endsWith("/financial/summary"))
      value = {
        status: "AVAILABLE",
        currency: "TRY",
        grossRevenueMinor: "25075",
        netRevenueMinor: "20000",
      };
    else {
      unexpected.push(request.method() + " " + endpoint);
      return route.abort();
    }
    return route.fulfill({
      status,
      headers,
      contentType: "application/json",
      body: JSON.stringify(value),
    });
  });
  const click = (name) =>
    page.getByRole("button", { name, exact: true }).click();
  const tab = (name) => page.getByRole("tab", { name, exact: true }).click();
  const shot = async (name) => {
    const suffix = engine === "chromium" ? "" : `-${engine}`;
    await page.screenshot({ path: path.join(output, name + suffix + ".png") });
  };
  await page.goto(origin);
  await click("Giriş yap");
  await expect(page.getByRole("alert")).toHaveText(
    "Geçerli bir e-posta adresi girin.",
  );
  assert.equal(calls.length, 0);
  await click("Hesap oluştur ekranı");
  await page.getByLabel("E-posta", { exact: true }).fill(" TEST@example.test ");
  await page.getByLabel("Parola", { exact: true }).fill("short");
  await click("Hesap oluştur");
  await expect(page.getByRole("alert")).toContainText("en az 12");
  assert.equal(calls.length, 0);
  await page
    .getByLabel("Parola", { exact: true })
    .fill("Synthetic-password-33");
  await click("Hesap oluştur");
  await expect(
    page.getByRole("tab", { name: "Keşfet", exact: true }),
  ).toBeVisible();
  assert.equal(calls[0].body.email, "test@example.test");
  await shot("home");
  const search = page.getByLabel("Hizmet veya işletme ara", { exact: true });
  await search.fill("none");
  await click("Ara");
  await expect(
    page.getByText("Henüz sonuç bulamadık", { exact: true }),
  ).toBeVisible();
  await search.fill("Saç");
  await click("Ara");
  await click("Deneme Salonu hizmetlerini gör");
  await click("Saç bakımı hizmetini seç");
  await click("Merkez · tion-1");
  const missingBranchData = page.getByText(
    "Bu şube için profesyonel bilgileri doğrulanamadı. Bilgileri yenileyip yeniden seçim yapabilirsin.",
    { exact: true },
  );
  await expect(missingBranchData).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Deneme Uzmanı", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Müsait saatleri bul", exact: true }),
  ).toHaveCount(0);
  assert.equal(
    calls.filter((c) => c.endpoint.endsWith("/availability")).length,
    0,
  );
  await missingBranchData.scrollIntoViewIfNeeded();
  await shot("booking-location-data-missing");
  catalogueMode = "scoped";
  await click("Hizmet ve şube bilgilerini yenile");
  await expect(
    page.getByRole("button", { name: "Deneme Uzmanı ✓", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Müsait saatleri bul", exact: true }),
  ).toHaveCount(0);
  await click("Saç bakımı hizmetini seç");
  await click("Merkez · tion-1");
  await expect(
    page.getByText(
      /Bu şubede seçtiğin hizmet için rezervasyona açık profesyonel yok/,
    ),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Deneme Uzmanı", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Müsait saatleri bul", exact: true }),
  ).toHaveCount(0);
  await click("Merkez · tion-2");
  await click("Deneme Uzmanı");
  await click("Merkez · tion-1");
  await click("Merkez · tion-2");
  await expect(
    page.getByRole("button", { name: "Deneme Uzmanı ✓", exact: true }),
  ).toHaveCount(0);
  await click("Deneme Uzmanı");
  const dateInput = page.getByLabel("Başka tarih (YYYY-MM-DD)", {
    exact: true,
  });
  const availabilityCalls = () =>
    calls.filter((c) => c.endpoint.endsWith("/availability")).length;
  const beforeDates = availabilityCalls();
  for (const [value, message] of [
    ["2099-02-31", "Geçerli bir takvim tarihi girin."],
    ["2000-01-01", "Bugün veya ileri bir tarih seçin."],
  ]) {
    await dateInput.fill(value);
    await click("Müsait saatleri bul");
    await expect(page.getByRole("alert")).toHaveText(message);
    assert.equal(availabilityCalls(), beforeDates);
  }
  await page
    .getByLabel("Başka tarih (YYYY-MM-DD)", { exact: true })
    .fill(startsAt.slice(0, 10));
  availabilityMode = "error";
  await click("Müsait saatleri bul");
  await expect(
    page.getByText(
      "Seçilen şube, hizmet ve profesyonel birlikte rezervasyona açık değil. Başka bir şube veya profesyonel seçebilirsin.",
      { exact: true },
    ),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: /^Saat seç:/ })).toHaveCount(0);
  availabilityMode = "empty";
  await click("Müsait saatleri bul");
  await expect(
    page.getByText(
      "Bu tarih için müsait saat bulunamadı. Başka bir gün veya şube seçebilirsin.",
      { exact: true },
    ),
  ).toBeVisible();
  availabilityMode = "slots";
  await click("Müsait saatleri bul");
  await page.getByRole("button", { name: /^Saat seç:/ }).click();
  await expect(page.getByText("Randevun hazır", { exact: true })).toBeVisible();
  assert.equal(
    calls.filter(
      (c) => c.endpoint.endsWith("/appointments") && c.method === "POST",
    ).length,
    0,
  );
  await page
    .getByRole("button", { name: "Randevuyu onayla", exact: true })
    .scrollIntoViewIfNeeded();
  await shot("booking-review");
  await click("Randevuyu onayla");
  await expect(
    page.getByRole("button", { name: /Saç bakımı.*Onay bekliyor/ }),
  ).toBeVisible();
  assert.equal(
    calls.filter(
      (c) => c.endpoint.endsWith("/appointments") && c.method === "POST",
    ).length,
    1,
  );
  await click("Randevu saatini değiştir");
  await page
    .getByLabel("Yeni randevu günü (YYYY-AA-GG)", { exact: true })
    .fill(rescheduleDay);
  await click("Yeni saatleri göster");
  await click("Yeni saat · 15:00");
  await expect(
    page.getByText("Randevudaki mevcut fiyat korunur."),
  ).toBeVisible();
  await click("Yeni randevu saatini onayla");
  await expect(page.getByText(/Randevu saati güncellendi/)).toBeVisible();
  await click("Randevu saatini değiştir");
  await click("Saat düzenlemeyi kapat");
  await shot("bookings");
  await click("Eski randevuları göster");
  await expect(page.getByRole("button", { name: /Eski bakım/ })).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Eski randevuları göster" }),
  ).toHaveCount(0);
  await click("Randevuyu iptal et");
  assert.equal(calls.filter((c) => c.endpoint.endsWith("/cancel")).length, 0);
  await click("Vazgeç");
  await click("Randevuyu iptal et");
  await click("İptali onayla");
  await expect(page.getByRole("alert")).toHaveText("Randevunuz iptal edildi.");
  await expect(
    page.getByRole("button", { name: "Randevuyu iptal et", exact: true }),
  ).toHaveCount(0);
  await click("Bu hizmete yeniden randevu al");
  await expect(
    page.getByText("02 · YERİN VE PROFESYONELİN", { exact: true }),
  ).toBeVisible();
  assert.equal(
    calls.filter(
      (call) =>
        call.endpoint.endsWith("/appointments") && call.method === "POST",
    ).length,
    1,
  );
  await tab("Bakımım");
  await expect(
    page.getByText("Hikâyen burada birikecek", { exact: true }),
  ).toBeVisible();
  passportAvailable = true;
  await click("Bakım geçmişimi yenile");
  await expect(
    page.getByText("Kayıtlı bakım sonucu", { exact: true }),
  ).toBeVisible();
  await expect(page.getByText("Saç bakımı", { exact: true })).toBeVisible();
  await click("Bu bakımı yeniden planla");
  await expect(
    page.getByText("02 · YERİN VE PROFESYONELİN", { exact: true }),
  ).toBeVisible();
  assert.equal(
    calls.filter(
      (call) =>
        call.endpoint.endsWith("/appointments") && call.method === "POST",
    ).length,
    1,
  );
  await tab("Hesabım");
  await click("İşletme alanına geç");
  await expect(
    page.getByRole("button", { name: "Deneme Salonu · Seçili ✓", exact: true }),
  ).toBeVisible();
  await shot("business");
  await tab("Özet");
  await click("Kasa durumunu göster");
  await expect(page.getByText("Kasa kapalı", { exact: true })).toBeVisible();
  await page.getByLabel("Açılış nakdi (TRY)", { exact: true }).fill("1250,50");
  await click("Kasayı aç");
  await expect(page.getByText(/^Kasa açık · Açılış/)).toBeVisible();
  await click("Nakit giriş");
  await page
    .getByLabel("Nakit hareketi tutarı (TRY)", { exact: true })
    .fill("350,25");
  await page
    .getByLabel("Nakit hareketi gerekçesi", { exact: true })
    .fill("Bozuk para takviyesi");
  await click("Nakit hareketini kaydet");
  await expect(
    page.getByText(/Nakit giriş · .*350,25.*Bozuk para takviyesi/),
  ).toBeVisible();
  await page.getByLabel("Sayılan nakit (TRY)", { exact: true }).fill("1500,75");
  await page
    .getByLabel("Kasa farkı gerekçesi", { exact: true })
    .fill("Sayım fişi");
  await click("Kasa sayımını kaydet ve kapat");
  await expect(page.getByText("Kasa kapalı", { exact: true })).toBeVisible();
  await expect(
    page.getByText(/^Son kapanış sayımı · .*1[.]500,75/),
  ).toBeVisible();
  await expect(
    page.getByText(/^Son kapanış beklenen nakit · .*1[.]600,75/),
  ).toBeVisible();
  await expect(page.getByText(/^Kasa açığı · .*100,00/)).toBeVisible();
  await expect(
    page.getByText("Kasa farkı gerekçesi · Sayım fişi", { exact: true }),
  ).toBeVisible();
  await click("Günlük kapanış raporunu göster");
  await expect(
    page.getByText("Günlük net gelir · ₺200,00", { exact: true }),
  ).toBeVisible();
  await expect(page.getByText(/Deneme Uzmanı · 1 adisyon/)).toBeVisible();
  await expect(page.getByText("₺250,75", { exact: true })).toBeVisible();
  await expect(
    page.getByText("Net gelir · ₺200,00", { exact: true }),
  ).toBeVisible();
  await shot("business-summary");
  await tab("Randevular");
  await page.getByRole("button", { name: /Saç bakımı.*İptal edildi/ }).click();
  await expect(
    page.getByRole("button", { name: "İşlemi başlat", exact: true }),
  ).toHaveCount(0);

  bookings.push({
    ...bookings[0],
    id: "reschedule-one",
    startsAt,
    service: { ...service, name: "Saat değişimi" },
    status: "CONFIRMED",
  });
  await click("Randevuları yenile");
  await page.getByRole("button", { name: /Saat değişimi.*Onaylandı/ }).click();
  await click("Randevu saatini değiştir");
  await page
    .getByLabel("Yeni randevu günü (YYYY-AA-GG)", { exact: true })
    .fill(rescheduleDay);
  await click("Yeni saatleri göster");
  await click("Yeni saat · 15:00");
  await click("Yeni randevu saatini onayla");
  await expect(
    page.getByText(/Randevu veya saat müsaitliği değişti/),
  ).toBeVisible();
  await click("Yeni saatleri göster");
  await click("Yeni saat · 15:00");
  await click("Yeni randevu saatini onayla");
  await expect(page.getByText(/Randevu saati güncellendi/)).toBeVisible();
  assert.equal(rescheduleAttempts, 2);

  // Result drafts belong to one selected appointment; a failed read is not absence.
  const completed = (id, name) => ({
    ...bookings[0],
    id,
    service: { ...service, name },
    status: "COMPLETED",
  });
  bookings = [
    completed("completed-first", "İlk bakım"),
    completed("completed-second", "İkinci bakım"),
  ];
  await click("Randevuları yenile");
  const first = page.getByRole("button", { name: /İlk bakım.*Tamamlandı/ });
  const second = page.getByRole("button", { name: /İkinci bakım.*Tamamlandı/ });
  const summary = page.getByLabel("Yapılan işlemin sonucu", { exact: true });
  const saveResult = page.getByRole("button", {
    name: "Sonucu kaydet",
    exact: true,
  });
  await first.click();
  await expect(summary).toBeVisible();
  await click("Randevu adisyonunu göster");
  await click("Adisyon için ürünleri göster");
  await expect(page.getByLabel(/Pasif ürün/)).toHaveCount(0);
  await page
    .getByLabel("Şampuan · 25.00 TRY · adet", { exact: true })
    .fill("2");
  await click("Ürünlerle adisyon oluştur");
  await expect(
    page.getByText("2 × Şampuan · ₺25,00", { exact: true }),
  ).toHaveCount(1);
  await expect(
    page.getByText("1 × İlk bakım · ₺250,75", { exact: true }),
  ).toBeVisible();
  await click("Randevu adisyonunu göster");
  await expect(
    page.getByText("1 × İlk bakım · ₺250,75", { exact: true }),
  ).toHaveCount(1);
  const collectionButton = page
    .getByRole("button", { name: "Tahsilat kaydını göster", exact: true })
    .and(page.locator("button:enabled"));
  const [collectionResponse] = await Promise.all([
    page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname.endsWith(
          "/financial/appointments/completed-first/collection",
        ) && response.request().method() === "GET",
      { timeout: 10000 },
    ),
    collectionButton.click(),
  ]);
  assert.equal(collectionResponse.status(), 200);
  const received = page.getByLabel("Alınan tutar (TRY)", { exact: true });
  await received.fill("100,75");
  await click("POS");
  await click("POS tahsilatını kaydet");
  await expect(page.getByText("POS · ₺100,75", { exact: true })).toHaveCount(1);
  await expect(
    page.getByText("Kalan tahsilat · ₺200,00", { exact: true }),
  ).toBeVisible();
  await received.fill("200");
  await click("Havale");
  await click("Havale tahsilatını kaydet");
  await expect(page.getByText("Havale · ₺200,00", { exact: true })).toHaveCount(
    1,
  );
  await expect(
    page.getByText("Kalan tahsilat · ₺0,00", { exact: true }),
  ).toBeVisible();
  await expect(received).toHaveCount(0);
  await click("Şampuan iadesini aç");
  await page.getByLabel("İade adedi", { exact: true }).fill("1");
  await page.getByLabel("İade nedeni", { exact: true }).fill("Satılabilir");
  await page.getByLabel(/^POS iadesi/).fill("25");
  await click("Satılabilir ürünü stoğa ekle");
  await click("Yapılmış kalem iadesini kaydet");
  await expect(
    page.getByText("İade edilen adet · 1", { exact: true }),
  ).toBeVisible();

  await summary.fill("Only the first appointment's draft");
  await second.click();
  await expect(summary).toHaveValue("");
  await summary.fill("Only the second appointment's draft");
  await tab("İşletmem");
  await tab("Randevular");
  await first.click();
  await expect(summary).toHaveValue("");
  await summary.fill("Another first appointment draft");

  failResultRead = true;
  await second.click();
  await expect(
    page.getByText("Sonuç bilgisi yüklenemedi. Tekrar yükleyin.", {
      exact: true,
    }),
  ).toBeVisible();
  await expect(summary).toHaveCount(0);
  await expect(saveResult).toHaveCount(0);
  assert.equal(resultWrites.length, 0);
  results.set("completed-second", {
    id: "existing-result",
    appointmentId: "completed-second",
    businessId: business.id,
    summary: "Already recorded second appointment result",
    satisfaction: null,
  });
  failResultRead = false;
  await click("Sonuç bilgisini yeniden yükle");
  await expect(
    page.getByText("Already recorded second appointment result", {
      exact: true,
    }),
  ).toBeVisible();
  await expect(summary).toHaveCount(0);
  await expect(saveResult).toHaveCount(0);
  assert.equal(resultWrites.length, 0);

  await first.click();
  await expect(summary).toHaveValue("");
  await expect(summary).toHaveAttribute("maxLength", "2000");
  await summary.fill("x".repeat(2001));
  await expect(summary).toHaveValue("x".repeat(2000));
  await summary.fill("   ");
  await saveResult.click();
  await expect(page.getByRole("alert")).toHaveText(
    "Sonucu 1–2000 karakter arasında yazın.",
  );
  assert.equal(resultWrites.length, 0);
  const recordedSummary = "First appointment's confirmed result";
  await summary.fill(recordedSummary);
  failResultWrite = true;
  await saveResult.click();
  await expect(page.getByRole("alert")).toHaveText(
    "Bu özellik şu anda kullanılamıyor.",
  );
  await expect(summary).toHaveValue(recordedSummary);
  failResultWrite = false;
  await saveResult.click();
  await expect(page.getByRole("alert")).toHaveText("Sonuç kaydedildi.");
  await expect(page.getByText(recordedSummary, { exact: true })).toBeVisible();
  await expect(summary).toHaveCount(0);
  assert.equal(resultWrites.length, 2);
  assert.deepEqual(resultWrites[0], resultWrites[1]);
  assert.equal(resultWrites[1].appointmentId, "completed-first");
  assert.equal(resultWrites[1].body.summary, recordedSummary);
  await shot("business-result-recovery");
  await tab("İşletmem");
  await click("İşletme ayarları");
  await expect(page.getByText("Profil", { exact: true })).toBeVisible();
  await click("İşletmeme dön");
  for (const width of [320, 390, 768]) {
    await page.setViewportSize({ width, height: 844 });
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth > innerWidth,
      ),
      false,
      `overflow ${width}`,
    );
    await expect(
      page.getByRole("tab", { name: "Hesabım", exact: true }),
    ).toBeInViewport();
    await shot(`business-${width}`);
  }
  deny = true;
  await click("İşletmelerimi yenile");
  await expect(page.getByRole("alert")).toHaveText(
    "Bu işlem için yetkiniz yok.",
  );
  await tab("Hesabım");
  await click("Çıkış yap");
  await expect(page.getByLabel("Parola", { exact: true })).toHaveValue("");
  await expect(page.getByRole("tab")).toHaveCount(0);
  assert.deepEqual(errors, []);
  assert.deepEqual(unexpected, []);
  await page.close();
  console.log(
    `${engine} synthetic application journey: PASS (unknown branch assignments, refresh, registration, discovery, explicit booking/cancellation, tabs, business summary, terminal status, result draft isolation, failed-read recovery, immutable existing result, validated save retry, authorization, logout)`,
  );
}

main(async (browser, origin, output) => {
  await journey(browser, origin, output, "chromium");
  const safari = await webkit.launch({ headless: true });
  try {
    await journey(safari, origin, output, "webkit");
  } finally {
    await safari.close();
  }
}).catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
