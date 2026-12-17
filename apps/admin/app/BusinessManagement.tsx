"use client";

import { useState } from "react";
import { StaffPortraitForm } from "./StaffPortraitForm";
import { ServiceMaterialRecipeEditor } from "./ServiceMaterialRecipeEditor";
import {
  salonImport as setup,
  bookingBasket,
  businessWeek as weekPlan,
  portfolio,
  businessManagement as m,
  type MvpApiClient,
} from "@beauty-platform/types";

type Props = {
  api: MvpApiClient;
  businessId: string;
  currency: string;
  canManageInventory?: boolean;
  busy: boolean;
  run: (action: () => Promise<void>) => Promise<void>;
};

const emptyLocation = {
  name: "",
  address: "",
  city: "",
  district: "",
  isActive: true,
};
const emptyStaff: m.StaffFields = {
  firstName: "",
  lastName: "",
  displayName: "",
  title: "",
  isActive: true,
  acceptsBookings: true,
  locationIds: [],
};
const emptyCategory = { name: "", isActive: true };

export function BusinessManagement({
  api,
  businessId,
  currency,
  canManageInventory = false,
  busy,
  run,
}: Props) {
  const [records, setRecords] = useState<Awaited<ReturnType<typeof m.load>>>();
  const [locationId, setLocationId] = useState("");
  const [links, setLinks] = useState("");
  const [consent, setConsent] = useState(false);
  const [staffId, setStaffId] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [serviceId, setServiceId] = useState("");
  const [location, setLocation] = useState(emptyLocation);
  const [staff, setStaff] = useState(emptyStaff);
  const [category, setCategory] = useState(emptyCategory);
  const emptyService = {
    categoryId: "",
    name: "",
    price: "",
    currency,
    durationMinutes: 30,
    isActive: true,
    isBookable: true,
  };
  const [option, setOption] = useState<typeof m.emptyOption | null>(null);
  const [service, setService] = useState(emptyService);
  const [assignmentId, setAssignmentId] = useState("");
  const [notice, setNotice] = useState("");
  const [team, setTeam] = useState<Awaited<ReturnType<typeof m.loadTeam>>>();
  const [teamEmail, setTeamEmail] = useState("");
  const [teamRole, setTeamRole] = useState<m.TeamRole>("STAFF");
  const [memberId, setMemberId] = useState("");
  const [nextRole, setNextRole] = useState<m.TeamRole>("STAFF");
  const [accountId, setAccountId] = useState("");
  const manageableMembers = team ? m.manageableTeamMembers(team) : [];
  const selectedMember = manageableMembers.find((row) => row.id === memberId);
  const [revoking, setRevoking] = useState(false);

  const selectedStaff = records?.staff.find((row) => row.id === staffId);

  async function refresh() {
    setRecords(await m.load(api, businessId));
  }

  async function refreshTeam() {
    const next = await m.loadTeam(api, businessId);
    setTeam(next);
    if (
      !next.members.some(
        (row) => row.user.id === accountId && row.role === "STAFF",
      )
    )
      setAccountId("");
  }

  async function save(action: () => Promise<void>) {
    setNotice("");
    await action();
    setNotice("Kayıt kaydedildi.");
    await refresh();
  }

  const byUnit = bookingBasket.perUnit(option?.measure);
  const sizeText = byUnit
    ? option!.measure.trimStart().replace(/^adet(?:$|\s*·\s*)/i, "")
    : (option?.measure ?? "");
  function select(
    label: string,
    value: string,
    options: Array<{ id: string; name: string }>,
    onChange: (id: string) => void,
    placeholder = "Yeni kayıt",
  ) {
    return (
      <label>
        {label}
        <select
          disabled={busy}
          value={value}
          onChange={(event) => onChange(event.target.value)}
        >
          <option value="">{placeholder}</option>
          {options.map((row) => (
            <option key={row.id} value={row.id}>
              {row.name}
            </option>
          ))}
        </select>
      </label>
    );
  }

  function field(
    label: string,
    value: string,
    change: (value: string) => void,
    maxLength: number,
    minLength = 1,
  ) {
    return (
      <label>
        {label}
        <input
          disabled={busy}
          value={value}
          required={minLength > 0}
          minLength={minLength}
          maxLength={maxLength}
          onChange={(event) => change(event.target.value)}
        />
      </label>
    );
  }

  function flag(
    label: string,
    checked: boolean,
    change: (checked: boolean) => void,
  ) {
    return (
      <label>
        <input
          type="checkbox"
          disabled={busy}
          checked={checked}
          onChange={(event) => change(event.target.checked)}
        />
        {label}
      </label>
    );
  }

  return (
    <section aria-label="İşletme kayıtları">
      <h3>İşletme kayıtları</h3>
      <WeekEditor
        key={"week:" + businessId}
        api={api}
        businessId={businessId}
        busy={busy}
        run={run}
      />
      <SetupImport
        key={businessId}
        api={api}
        businessId={businessId}
        busy={busy}
        run={run}
        reload={refresh}
      />
      <button type="button" disabled={busy} onClick={() => void run(refresh)}>
        Yönetim kayıtlarını yükle
      </button>
      {notice && <p role="status">{notice}</p>}
      <section aria-label="İşletme ekibi">
        <h4>İşletme ekibi</h4>
        <button
          type="button"
          disabled={busy}
          onClick={() => void run(refreshTeam)}
        >
          Ekip üyelerini yükle
        </button>
        {team && (
          <>
            <ul>
              {team.members.map((row) => (
                <li key={row.id}>
                  {row.user.email} · {m.roleLabels[row.role]}
                </li>
              ))}
            </ul>
            {team.canManage && (
              <>
                <form
                  onSubmit={(event) => {
                    event.preventDefault();
                    void run(async () => {
                      await m.addTeamMember(
                        api,
                        businessId,
                        teamEmail,
                        teamRole,
                      );
                      setTeamEmail("");
                      await refreshTeam();
                    });
                  }}
                >
                  <label>
                    Kayıtlı hesap e-postası
                    <input
                      type="email"
                      value={teamEmail}
                      disabled={busy}
                      required
                      onChange={(event) => setTeamEmail(event.target.value)}
                    />
                  </label>
                  {select(
                    "Yeni üyenin rolü",
                    teamRole,
                    m.teamRoles.map((role) => ({
                      id: role,
                      name: m.roleLabels[role],
                    })),
                    (value) => {
                      if (m.teamRoles.some((role) => role === value))
                        setTeamRole(value as m.TeamRole);
                    },
                    "Rol seçin",
                  )}
                  <button disabled={busy}>Üyelik ver</button>
                </form>
                {select(
                  "Yönetilecek üye",
                  memberId,
                  manageableMembers.map((row) => ({
                    id: row.id,
                    name: row.user.email,
                  })),
                  (id) => {
                    setMemberId(id);
                    setRevoking(false);
                    const role = team.members.find(
                      (row) => row.id === id,
                    )?.role;
                    if (role && role !== "BUSINESS_OWNER") setNextRole(role);
                  },
                  "Üye seçin",
                )}
                {selectedMember && (
                  <>
                    <form
                      onSubmit={(event) => {
                        event.preventDefault();
                        void run(async () => {
                          await m.updateTeamRole(
                            api,
                            businessId,
                            selectedMember.id,
                            nextRole,
                          );
                          await refreshTeam();
                        });
                      }}
                    >
                      {select(
                        "Güncel işletme rolü",
                        nextRole,
                        m.teamRoles.map((role) => ({
                          id: role,
                          name: m.roleLabels[role],
                        })),
                        (value) => {
                          if (m.teamRoles.some((role) => role === value))
                            setNextRole(value as m.TeamRole);
                        },
                        "Rol seçin",
                      )}
                      <button
                        disabled={busy || selectedMember.role === nextRole}
                      >
                        Rolü kaydet
                      </button>
                    </form>
                    {revoking ? (
                      <div role="group" aria-label="Erişim kaldırma onayı">
                        <p>
                          {selectedMember.user.email} bu işletmedeki erişimini
                          kaybedecek.
                        </p>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            void run(async () => {
                              await m.revokeTeamMember(
                                api,
                                businessId,
                                selectedMember.id,
                              );
                              setRevoking(false);
                              setMemberId("");
                              setAccountId("");
                              setNotice("Üyenin işletme erişimi kaldırıldı.");
                              await refreshTeam();
                            })
                          }
                        >
                          Erişimi kaldırmayı onayla
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => setRevoking(false)}
                        >
                          Vazgeç
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => setRevoking(true)}
                      >
                        İşletme erişimini kaldır
                      </button>
                    )}
                  </>
                )}
              </>
            )}
          </>
        )}
      </section>

      {records && (
        <>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void run(() =>
                save(async () => {
                  const row = await m.saveLocation(
                    api,
                    businessId,
                    locationId || undefined,
                    {
                      ...location,
                      name: location.name.trim(),
                      city: location.city.trim(),
                      address: location.address.trim(),
                    },
                  );
                  setLocationId(row.id);
                }),
              );
            }}
          >
            <h4>Konumlar</h4>
            {select("Konum", locationId, records.locations, (id) => {
              const row = records.locations.find((item) => item.id === id);
              setLocationId(id);
              setLocation(
                row
                  ? {
                      name: row.name,
                      city: row.city,
                      address: row.address,
                      district: row.district ?? "",
                      isActive: row.isActive,
                    }
                  : emptyLocation,
              );
            })}
            {field(
              "Konum adı",
              location.name,
              (name) => setLocation({ ...location, name }),
              120,
              2,
            )}
            {field(
              "Adres",
              location.address,
              (address) => setLocation({ ...location, address }),
              300,
              3,
            )}
            {field(
              "Şehir",
              location.city,
              (city) => setLocation({ ...location, city }),
              100,
              2,
            )}
            {field(
              "İlçe",
              location.district,
              (district) => setLocation({ ...location, district }),
              100,
              0,
            )}
            {flag("Konum aktif", location.isActive, (isActive) =>
              setLocation({ ...location, isActive }),
            )}
            <button disabled={busy}>
              {locationId ? "Konumu kaydet" : "Konum ekle"}
            </button>
          </form>

          <form
            onSubmit={(event) => {
              event.preventDefault();
              void run(() =>
                save(async () => {
                  const row = await m.saveStaff(
                    api,
                    businessId,
                    staffId || undefined,
                    {
                      ...staff,
                      firstName: staff.firstName.trim(),
                      lastName: staff.lastName.trim(),
                      displayName: staff.displayName.trim(),
                    },
                  );
                  setStaffId(row.id);
                  setLinks(row.portfolioLinks?.join("\n") ?? "");
                  setConsent(false);
                }),
              );
            }}
          >
            <h4>Personel</h4>
            {select(
              "Personel profili",
              staffId,
              records.staff.map((row) => ({
                id: row.id,
                name: row.displayName,
              })),
              (id) => {
                const row = records.staff.find((item) => item.id === id);
                setStaffId(id);
                setLinks(row?.portfolioLinks?.join("\n") ?? "");
                setConsent(false);
                setAssignmentId("");
                setStaff(
                  row
                    ? {
                        firstName: row.firstName,
                        lastName: row.lastName,
                        displayName: row.displayName,
                        title: row.title ?? "",
                        isActive: row.isActive,
                        acceptsBookings: row.acceptsBookings,
                        locationIds: row.locations.map(
                          (item) => item.locationId,
                        ),
                      }
                    : emptyStaff,
                );
              },
            )}
            {field(
              "Ad",
              staff.firstName,
              (firstName) => setStaff({ ...staff, firstName }),
              80,
            )}
            {field(
              "Soyad",
              staff.lastName,
              (lastName) => setStaff({ ...staff, lastName }),
              80,
            )}
            {field(
              "Görünen ad",
              staff.displayName,
              (displayName) => setStaff({ ...staff, displayName }),
              120,
            )}
            {field(
              "Unvan",
              staff.title ?? "",
              (title) => setStaff({ ...staff, title }),
              120,
              0,
            )}
            {flag("Personel aktif", staff.isActive, (isActive) =>
              setStaff({ ...staff, isActive }),
            )}
            {flag(
              "Randevu kabul eder",
              staff.acceptsBookings,
              (acceptsBookings) => setStaff({ ...staff, acceptsBookings }),
            )}
            {!!records.locations.length && (
              <fieldset>
                <legend>Personel konumları</legend>
                {records.locations.map((row) => (
                  <div key={row.id}>
                    {flag(
                      row.name,
                      staff.locationIds.includes(row.id),
                      (checked) =>
                        setStaff({
                          ...staff,
                          locationIds: checked
                            ? [...staff.locationIds, row.id]
                            : staff.locationIds.filter((id) => id !== row.id),
                        }),
                    )}
                  </div>
                ))}
              </fieldset>
            )}
            <button disabled={busy}>
              {staffId ? "Personeli kaydet" : "Personel ekle"}
            </button>
          </form>

          {selectedStaff && (
            <StaffPortraitForm
              key={JSON.stringify([
                businessId,
                selectedStaff.id,
                selectedStaff.publicAvatarUrl,
              ])}
              staff={selectedStaff}
              busy={busy}
              save={(changes) =>
                run(() =>
                  save(async () => {
                    await m.patchStaff(
                      api,
                      businessId,
                      selectedStaff.id,
                      changes,
                    );
                  }),
                )
              }
            />
          )}
          {selectedStaff && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void run(() =>
                  save(async () => {
                    await m.patchStaff(
                      api,
                      businessId,
                      selectedStaff.id,
                      portfolio.publication(links, consent),
                    );
                    setConsent(false);
                  }),
                );
              }}
            >
              <h4>{selectedStaff.displayName} · Portföy</h4>
              <label>
                Herkese açık fotoğraf, Instagram gönderisi, TikTok veya YouTube
                Shorts · Her satıra bir bağlantı
                <textarea
                  rows={4}
                  disabled={busy}
                  value={links}
                  onChange={(e) => {
                    setLinks(e.target.value);
                    setConsent(false);
                  }}
                />
              </label>
              {flag(
                "Uzmanın ve görsellerde yer alan kişilerin herkese açık yayın iznini doğruladım",
                consent,
                setConsent,
              )}
              <p>
                En fazla 6 bağlantı. Yalnız doğrulanmış işletmenin herkese açık
                profilinde gösterilir.
              </p>
              <button disabled={busy || (!!links.trim() && !consent)}>
                {links.trim() ? "Portföyü kaydet" : "Portföyü kaldır"}
              </button>
            </form>
          )}
          {selectedStaff && (
            <section aria-label="Personel hizmetleri">
              <h4>Personel hizmetleri</h4>
              {team && (
                <>
                  {selectedStaff.userId && (
                    <p>
                      Bağlı hesap:{" "}
                      {team.members.find(
                        (row) => row.user.id === selectedStaff.userId,
                      )?.user.email ?? "Aktif işletme üyeliği yok"}
                    </p>
                  )}
                  {select(
                    "Personele bağlanacak hesap",
                    accountId,
                    team.members
                      .filter((row) => row.role === "STAFF")
                      .map((row) => ({
                        id: row.user.id,
                        name: row.user.email,
                      })),
                    setAccountId,
                    "Hesap seçin",
                  )}
                  {accountId && accountId !== selectedStaff.userId && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        void run(() =>
                          save(() =>
                            m.linkStaffUser(
                              api,
                              businessId,
                              selectedStaff.id,
                              accountId,
                            ),
                          ),
                        )
                      }
                    >
                      Hesabı profile bağla
                    </button>
                  )}
                </>
              )}

              {select(
                "Atama yapılacak hizmet",
                assignmentId,
                records.services,
                setAssignmentId,
                "Hizmet seçin",
              )}
              {assignmentId &&
                (() => {
                  const assigned = selectedStaff.services.some(
                    (row) => row.serviceId === assignmentId,
                  );
                  return (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        void run(() =>
                          save(() =>
                            m.setStaffService(
                              api,
                              businessId,
                              selectedStaff.id,
                              assignmentId,
                              !assigned,
                            ),
                          ),
                        )
                      }
                    >
                      {assigned
                        ? "Hizmet atamasını kaldır"
                        : "Personeli hizmete ata"}
                    </button>
                  );
                })()}
            </section>
          )}

          <form
            onSubmit={(event) => {
              event.preventDefault();
              void run(() =>
                save(async () => {
                  const row = await m.saveCategory(
                    api,
                    businessId,
                    categoryId || undefined,
                    { ...category, name: category.name.trim() },
                  );
                  setCategoryId(row.id);
                }),
              );
            }}
          >
            <h4>Hizmet kategorileri</h4>
            {select("Kategori", categoryId, records.categories, (id) => {
              const row = records.categories.find((item) => item.id === id);
              setCategoryId(id);
              setCategory(
                row
                  ? { name: row.name, isActive: row.isActive }
                  : emptyCategory,
              );
            })}
            {field(
              "Kategori adı",
              category.name,
              (name) => setCategory({ ...category, name }),
              120,
            )}
            {flag("Kategori aktif", category.isActive, (isActive) =>
              setCategory({ ...category, isActive }),
            )}
            <button disabled={busy}>
              {categoryId ? "Kategoriyi kaydet" : "Kategori ekle"}
            </button>
          </form>

          <form
            onSubmit={(event) => {
              event.preventDefault();
              void run(() =>
                save(async () => {
                  const row = await m.saveService(
                    api,
                    businessId,
                    serviceId || undefined,
                    {
                      ...service,
                      name: service.name.trim(),
                      ...m.serviceOption(service.name, option),
                    },
                  );
                  setServiceId(row.id);
                }),
              );
            }}
          >
            <h4>Hizmetler</h4>
            {select("Hizmet", serviceId, records.services, (id) => {
              const row = records.services.find((item) => item.id === id);
              setServiceId(id);
              setOption(row?.serviceGroup ? m.editOption(row) : null);
              setService(
                row
                  ? {
                      categoryId: row.categoryId ?? "",
                      name: row.serviceGroup ?? row.name,
                      price: row.price,
                      currency: row.currency,
                      durationMinutes: row.durationMinutes,
                      isActive: row.isActive,
                      isBookable: row.isBookable,
                    }
                  : emptyService,
              );
            })}
            {select(
              "Hizmet kategorisi",
              service.categoryId,
              records.categories,
              (categoryId) => setService({ ...service, categoryId }),
              "Kategori seçin",
            )}
            {field(
              "Hizmet adı",
              service.name,
              (name) => setService({ ...service, name }),
              120,
            )}
            {flag("Alt gruplu hizmet", !!option, (enabled) =>
              setOption(enabled ? m.emptyOption : null),
            )}
            {option && (
              <>
                {field(
                  "Alt grup (isteğe bağlı)",
                  option.subgroup,
                  (subgroup) => setOption({ ...option, subgroup }),
                  60,
                  0,
                )}
                {field(
                  "Seri (isteğe bağlı)",
                  option.series,
                  (series) => setOption({ ...option, series }),
                  60,
                  0,
                )}
                {field(
                  "Model",
                  option.modelName,
                  (modelName) => setOption({ ...option, modelName }),
                  60,
                )}
                {flag("Adet başına fiyatlandır", byUnit, (enabled) =>
                  setOption({
                    ...option,
                    measure: enabled
                      ? sizeText.trim()
                        ? "adet · " + sizeText.trim()
                        : "adet"
                      : sizeText,
                  }),
                )}
                {field(
                  "Ölçü (isteğe bağlı)",
                  sizeText,
                  (measure) =>
                    setOption({
                      ...option,
                      measure: byUnit
                        ? measure.trim()
                          ? "adet · " + measure
                          : "adet"
                        : measure,
                    }),
                  byUnit ? 53 : 60,
                  0,
                )}
              </>
            )}
            {field(
              byUnit
                ? `Birim fiyat (${service.currency}/adet)`
                : `Fiyat (${service.currency})`,
              service.price,
              (price) => setService({ ...service, price }),
              13,
            )}
            <label>
              {byUnit ? "Randevunun toplam süresi (dakika)" : "Süre (dakika)"}
              <input
                type="number"
                disabled={busy}
                value={service.durationMinutes || ""}
                min={1}
                max={1440}
                required
                onChange={(event) =>
                  setService({
                    ...service,
                    durationMinutes: Number(event.target.value),
                  })
                }
              />
            </label>
            {flag("Hizmet aktif", service.isActive, (isActive) =>
              setService({ ...service, isActive }),
            )}
            {flag("Randevuya açık", service.isBookable, (isBookable) =>
              setService({ ...service, isBookable }),
            )}
            <button disabled={busy || !service.categoryId}>
              {serviceId ? "Hizmeti kaydet" : "Hizmet ekle"}
            </button>
          </form>
          {canManageInventory &&
            records.services.some(
              (row) => row.id === serviceId && row.isActive,
            ) && (
              <ServiceMaterialRecipeEditor
                key={`${businessId}:${serviceId}`}
                api={api}
                businessId={businessId}
                serviceId={serviceId}
                busy={busy}
                run={run}
              />
            )}
        </>
      )}
    </section>
  );
}

function SetupImport({
  api,
  businessId,
  busy,
  run,
  reload,
}: {
  api: MvpApiClient;
  businessId: string;
  busy: boolean;
  run: (action: () => Promise<void>) => Promise<void>;
  reload: () => Promise<void>;
}) {
  const [sheet, choose] = useState<setup.Sheet>("Hizmetler");
  const [input, edit] = useState("");
  const [notice, notify] = useState("");
  const [plan, set] = useState<Awaited<ReturnType<typeof setup.preview>>>();
  const reset = (value: string) => {
    edit(value);
    set(undefined);
    notify("");
  };
  async function action() {
    notify("");
    if (!plan) {
      try {
        const next = await setup.preview(api, businessId, sheet, input);
        set(next);
        notify(
          next.count
            ? next.count + " satır eklenecek."
            : "Tüm satırlar kayıtlı.",
        );
      } catch (error) {
        notify(error instanceof Error ? error.message : "Önizleme alınamadı.");
        throw error;
      }
      return;
    }
    set(undefined);
    notify("Sonuç kesinleşmedi. Kayıtları yeniden önizleyin.");
    await setup.apply(api, businessId, plan);
    edit("");
    notify(plan.count + " satır aktarıldı.");
    await reload();
  }
  const title = plan ? "Aktarımı onayla" : "Önizle";
  const hint = setup.guidance(sheet);

  return (
    <details>
      <summary>Toplu salon aktarımı</summary>
      <p>{hint}</p>
      <label>
        Aktarım sayfası
        <select
          value={sheet}
          disabled={busy}
          onChange={(e) => {
            choose(e.target.value as setup.Sheet);
            reset("");
          }}
        >
          {setup.sheets.map((x) => (
            <option key={x}>{x}</option>
          ))}
        </select>
      </label>
      {sheet === "Hizmetler" && <p>{setup.modelHint}</p>}
      <label>
        {setup.formats[sheet]}
        <textarea
          rows={5}
          disabled={busy}
          value={input}
          autoComplete="off"
          spellCheck={false}
          onChange={(e) => reset(e.target.value)}
        />
      </label>
      {plan?.groups
        ? plan.groups.map((group, i) => (
            <details key={i}>
              <summary>{group.title}</summary>
              <ol>
                {group.items.map((item, j) => (
                  <li key={j}>{item}</li>
                ))}
              </ol>
            </details>
          ))
        : plan && (
            <ol>
              {plan.labels.map((x, i) => (
                <li key={i}>{x}</li>
              ))}
            </ol>
          )}
      {notice && <p role="status">{notice}</p>}
      <button
        type="button"
        disabled={busy || !input.trim() || plan?.count === 0}
        onClick={() => void run(action)}
      >
        {title}
      </button>
    </details>
  );
}

function WeekEditor({ api, businessId, busy, run }: Omit<Props, "currency">) {
  const [week, update] = useState<weekPlan.Week>();
  const [notice, notify] = useState("");
  const [confirming, confirm] = useState(false);
  const current = week?.businessId === businessId ? week : undefined;
  function change(value: weekPlan.Week) {
    update(value);
    confirm(false);
    notify("");
  }
  async function loadWeek() {
    update(undefined);
    confirm(false);
    notify("Saatler yüklenemedi.");
    change(await weekPlan.read(api, businessId));
  }
  async function saveWeek() {
    if (!current) return;
    if (!confirming) {
      confirm(true);
      return;
    }
    confirm(false);
    update(undefined);
    notify("Kayıt doğrulanamadı. Haftayı yeniden yükleyin.");
    change(await weekPlan.save(api, businessId, current));
    notify("İşletme saatleri kaydedildi.");
  }
  const title = confirming ? "Haftayı onayla" : "Değişiklikleri incele";

  return (
    <details>
      <summary>İşletme saatleri</summary>
      <p>
        Genel çalışma saatleri. Uzman vardiyaları ve mevcut randevular değişmez.
      </p>
      <button type="button" disabled={busy} onClick={() => void run(loadWeek)}>
        {current ? "Kayıtlı haftayı yeniden yükle" : "İşletme saatlerini yükle"}
      </button>
      {current && (
        <>
          {current.hours.map((h, i) => (
            <div
              key={h.dayOfWeek}
              style={{
                display: "flex",
                alignItems: "center",
                flexWrap: "wrap",
                gap: 10,
                marginBlock: 8,
                padding: 10,
                borderRadius: 14,
                background: h.isOpen ? "var(--raised)" : "var(--surface)",
              }}
            >
              <label style={{ minWidth: 145 }}>
                <input
                  type="checkbox"
                  disabled={busy || confirming}
                  checked={h.isOpen}
                  onChange={(e) =>
                    change(
                      weekPlan.edit(current, i, { isOpen: e.target.checked }),
                    )
                  }
                />
                {weekPlan.labels[i]} · {h.isOpen ? "Açık" : "Kapalı"}
              </label>
              {h.isOpen &&
                (confirming ? (
                  <strong>
                    {h.openTime} – {h.closeTime}
                  </strong>
                ) : (
                  <>
                    {(["openTime", "closeTime"] as const).map((k) => (
                      <input
                        key={k}
                        type="time"
                        value={h[k]}
                        disabled={busy}
                        style={{ width: 135 }}
                        aria-label={
                          weekPlan.labels[i] +
                          (k === "openTime" ? " açılış" : " kapanış")
                        }
                        onChange={(e) =>
                          change(
                            weekPlan.edit(current, i, { [k]: e.target.value }),
                          )
                        }
                      />
                    ))}
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        try {
                          change(weekPlan.applyToOpen(current, i));
                        } catch {
                          notify(
                            "Önce geçerli açılış ve kapanış saatlerini girin.",
                          );
                        }
                      }}
                    >
                      Açık günlere uygula
                    </button>
                  </>
                ))}
            </div>
          ))}
          {confirming && (
            <button
              type="button"
              disabled={busy}
              onClick={() => confirm(false)}
            >
              Düzenlemeye dön
            </button>
          )}
          {weekPlan.issue(current) ? (
            <p>{weekPlan.issue(current)}</p>
          ) : (
            <button
              type="button"
              disabled={busy}
              onClick={() => void run(saveWeek)}
            >
              {title}
            </button>
          )}
        </>
      )}
      {notice && <p role="status">{notice}</p>}
    </details>
  );
}
