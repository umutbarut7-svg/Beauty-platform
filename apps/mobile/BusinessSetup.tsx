import { customerImportReview } from "./customer-import-review";
import { AppText as Text, createThemedStyles, useOrzellPalette } from "./ui";
import { useEffect, useRef, useState } from "react";
import { AppState, Pressable, StyleSheet, TextInput, View } from "react-native";
import {
  ApiError,
  bookingBasket,
  businessWeek as weekPlan,
  salonImport as setup,
  portfolio,
  businessManagement as m,
  type MvpApiClient,
} from "@beauty-platform/types";
import { StaffPortraitEditor } from "./StaffPortraitEditor";
import { ServiceShare } from "./ServiceShare";
import { PersonnelSchedule } from "./PersonnelSchedule";
import { ManagementServiceList } from "./ManagementServiceList";
import { ServiceMaterialRecipeEditor } from "./ServiceMaterialRecipeEditor";
import { NavigationPane } from "./WorkspaceNavigation";

const setupSections = [
  { key: "catalog", label: "Hizmetler" },
  { key: "team", label: "Ekip" },
  { key: "location", label: "Konum" },
  { key: "hours", label: "Saatler" },
  { key: "import", label: "Aktarım" },
] as const;
export function BusinessSetup({
  canManageSchedule,
  canManageInventory = false,
  api,
  businessId,
  busy,
  run,
}: {
  canManageSchedule: boolean;
  canManageInventory?: boolean;
  api: MvpApiClient;
  businessId: string;
  busy: boolean;
  run: (action: () => Promise<void>) => Promise<void>;
}) {
  const styles = useStyles();
  const palette = useOrzellPalette();
  const [section, setSection] =
    useState<(typeof setupSections)[number]["key"]>("catalog");
  const [editorOpen, setEditorOpen] = useState(false);
  const [locations, setLocations] = useState<m.Location[]>([]);
  const [categories, setCategories] = useState<m.Category[]>([]);
  const [staff, setStaff] = useState<m.Staff[]>([]);
  const [services, setServices] = useState<m.Service[]>([]);
  const [locationId, setLocationId] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [links, setLinks] = useState("");
  const [consent, setConsent] = useState(false);
  const [staffId, setStaffId] = useState("");
  const [serviceId, setServiceId] = useState("");
  const [locationName, setLocationName] = useState("");
  const [address, setAddress] = useState("");
  const [city, setCity] = useState("");
  const [categoryName, setCategoryName] = useState("");
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [option, setOption] = useState<typeof m.emptyOption | null>(null);
  const [serviceName, setServiceName] = useState("");
  const [photo, changePhoto] = useState<string>();
  const [approval, approve] = useState(false);
  function resetPhoto() {
    changePhoto(undefined);
    approve(false);
  }
  const [serviceDescription, setServiceDescription] = useState("");
  const [price, setPrice] = useState("");
  const [currency, setCurrency] = useState("");
  const [duration, setDuration] = useState("");
  const [message, setMessage] = useState("");
  const [memberEmail, setMemberEmail] = useState("");
  const [team, setTeam] = useState<Awaited<ReturnType<typeof m.loadTeam>>>();
  const [teamRole, setTeamRole] = useState<m.TeamRole>("STAFF");
  const [memberId, setMemberId] = useState("");
  const [nextRole, setNextRole] = useState<m.TeamRole>("STAFF");
  const [revoking, setRevoking] = useState(false);
  const manageableMembers = team ? m.manageableTeamMembers(team) : [];
  const selectedMember = manageableMembers.find((row) => row.id === memberId);
  const [selectedUserId, setSelectedUserId] = useState("");
  const path = `/businesses/${businessId}`;
  const field = (label: string, value: string, change: (x: string) => void) => (
    <TextInput
      placeholderTextColor={palette.muted}
      accessibilityLabel={label}
      placeholder={label}
      value={value}
      onChangeText={change}
      editable={!busy}
      style={styles.input}
      maxLength={300}
    />
  );
  const button = (label: string, action: () => Promise<void>) => (
    <Pressable
      key={label}
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={busy}
      style={styles.button}
      onPress={() => void run(action)}
    >
      <Text style={styles.white}>{label}</Text>
    </Pressable>
  );
  const selectedLocation = locations.find((row) => row.id === locationId);
  const selectedCategory = categories.find((row) => row.id === categoryId);
  const selectedStaff = staff.find((row) => row.id === staffId);
  const selectedService = services.find((row) => row.id === serviceId);

  async function load() {
    const records = await m.load(api, businessId);
    setLocations(records.locations);
    setCategories(records.categories);
    setStaff(records.staff);
    setServices(records.services);
    setMessage("İşletme kayıtları yüklendi.");
  }

  async function refreshTeam() {
    const next = await m.loadTeam(api, businessId);
    setTeam(next);
    if (
      !next.members.some(
        (row) => row.user.id === selectedUserId && row.role === "STAFF",
      )
    )
      setSelectedUserId("");
  }

  function roleChoice(
    label: string,
    selected: m.TeamRole,
    change: (role: m.TeamRole) => void,
  ) {
    return (
      <View accessibilityRole="radiogroup" accessibilityLabel={label}>
        <Text>{label}</Text>
        {m.teamRoles.map((role) => (
          <Pressable
            key={role}
            accessibilityRole="radio"
            accessibilityState={{ checked: role === selected, disabled: busy }}
            disabled={busy}
            style={styles.button}
            onPress={() => change(role)}
          >
            <Text style={styles.white}>
              {m.roleLabels[role]}
              {role === selected ? " ✓" : ""}
            </Text>
          </Pressable>
        ))}
      </View>
    );
  }

  async function updateStaff(record: m.Staff, changes: Partial<m.StaffFields>) {
    await m.patchStaff(api, businessId, record.id, changes);
    await load();
  }

  const byUnit = bookingBasket.perUnit(option?.measure);
  const sizeText = byUnit
    ? option!.measure.trimStart().replace(/^adet(?:$|\s*·\s*)/i, "")
    : (option?.measure ?? "");
  function serviceFields(record?: m.Service): m.ServiceFields {
    const url = photo?.trim();
    if (url && (!approval || portfolio.sample(url)?.kind !== "Fotoğraf"))
      throw new Error(
        "Doğrudan HTTPS fotoğraf bağlantısı ve yayın izni gerekli.",
      );
    return {
      ...(photo === undefined
        ? {}
        : url
          ? { catalogPhotoUrl: url, photoPublicationApproved: true }
          : { catalogPhotoUrl: null }),
      categoryId,
      name: serviceName.trim(),
      description: serviceDescription.trim() || null,
      ...m.serviceOption(serviceName, option),
      price,
      currency,
      durationMinutes: Number(duration),
      isActive: record?.isActive ?? true,
      isBookable: record?.isBookable ?? true,
    };
  }

  return (
    <View style={styles.container}>
      <Text style={styles.heading}>İşletme yönetimi</Text>
      {message && <Text accessibilityRole="alert">{message}</Text>}
      {button("Yönetim kayıtlarını yükle", load)}
      <View accessibilityRole="tablist" style={styles.tabs}>
        {setupSections.map((item) => (
          <Pressable
            key={item.key}
            accessibilityRole="tab"
            accessibilityState={{
              selected: section === item.key,
              disabled: busy,
            }}
            disabled={busy}
            onPress={() => setSection(item.key)}
            style={[styles.tab, section === item.key && styles.selectedTab]}
          >
            <Text style={section === item.key && styles.selectedLabel}>
              {item.label}
            </Text>
          </Pressable>
        ))}
      </View>
      <NavigationPane visible={section === "catalog"}>
        <View style={styles.container}>
          <Text style={styles.heading}>Hizmet, seri ve modeller</Text>
          <ManagementServiceList
            rows={services}
            categories={categories}
            selected={serviceId}
            busy={busy}
            choose={(s) => {
              resetPhoto();
              setEditorOpen(true);
              setServiceId(s.id);
              setServiceName(s.serviceGroup ?? s.name);
              setServiceDescription(s.description ?? "");
              setOption(s.serviceGroup ? m.editOption(s) : null);
              setPrice(s.price);
              setCurrency(s.currency);
              setDuration(String(s.durationMinutes));
              setCategoryId(s.categoryId ?? "");
            }}
          />
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: editorOpen, disabled: busy }}
            disabled={busy}
            onPress={() => setEditorOpen(!editorOpen)}
            style={styles.tab}
          >
            <Text>
              {editorOpen
                ? "Düzenleyiciyi kapat −"
                : selectedService
                  ? "Hizmet düzenleyicisini aç +"
                  : "Kategori veya yeni hizmet ekle +"}
            </Text>
          </Pressable>
          <NavigationPane visible={editorOpen}>
            <View style={styles.container}>
              <Text style={styles.heading}>Kategori ve hizmet</Text>
              {categories.map((c) =>
                button(
                  `${c.name}${c.id === categoryId ? " ✓" : ""}`,
                  async () => {
                    setCategoryId(c.id);
                    setCategoryName(c.name);
                  },
                ),
              )}
              {field("Kategori adı", categoryName, setCategoryName)}
              {button("Kategori ekle", async () => {
                const c = await m.saveCategory(api, businessId, undefined, {
                  name: categoryName.trim(),
                  isActive: true,
                });
                setCategoryId(c.id);
                await load();
              })}
              {selectedCategory &&
                button("Seçilen kategoriyi kaydet", async () => {
                  await m.saveCategory(api, businessId, selectedCategory.id, {
                    name: categoryName.trim(),
                    isActive: selectedCategory.isActive,
                  });
                  await load();
                })}
              <Text style={styles.heading}>
                {selectedService ? "Hizmet düzenle" : "Yeni hizmet"}
              </Text>
              {selectedService &&
                button("Yeni hizmet oluştur", async () => {
                  resetPhoto();
                  setServiceId("");
                  setServiceName("");
                  setServiceDescription("");
                  setOption(null);
                  setPrice("");
                  setDuration("");
                })}
              {selectedService?.serviceGroup &&
                option &&
                button("Bu gruba yeni model ekle", async () => {
                  resetPhoto();
                  setServiceId("");
                  setServiceName(selectedService.serviceGroup!);
                  setServiceDescription("");
                  setOption({
                    ...m.editOption(selectedService),
                    modelName: "",
                  });
                  setCategoryId(selectedService.categoryId ?? "");
                  setPrice("");
                  setDuration("");
                })}
              {field("Hizmet adı", serviceName, setServiceName)}
              <TextInput
                accessibilityLabel="Hizmet açıklaması"
                placeholder="Hizmet açıklaması"
                placeholderTextColor={palette.muted}
                value={serviceDescription}
                onChangeText={setServiceDescription}
                maxLength={2000}
                multiline
                editable={!busy}
                style={[styles.input, styles.serviceDescription]}
              />
              {photo === undefined ? (
                button(
                  selectedService?.catalogPhotoUrl
                    ? "Hizmet fotoğrafını yönet"
                    : "Hizmet fotoğrafı ekle",
                  async () => {
                    changePhoto(selectedService?.catalogPhotoUrl ?? "");
                    approve(false);
                  },
                )
              ) : (
                <>
                  {field("Fotoğraf bağlantısı (HTTPS)", photo, (value) => {
                    changePhoto(value);
                    approve(false);
                  })}
                  {!!photo.trim() && (
                    <Pressable
                      accessibilityRole="checkbox"
                      disabled={busy}
                      accessibilityState={{ checked: approval }}
                      onPress={() => approve(!approval)}
                      style={{ minHeight: 48, justifyContent: "center" }}
                    >
                      <Text>
                        {approval ? "☑" : "☐"} Bu görselin bu hizmet veya model
                        için herkese açık yayınına izin verildiğini
                        doğruluyorum.
                      </Text>
                    </Pressable>
                  )}
                  {!photo.trim() && !!selectedService?.catalogPhotoUrl && (
                    <Text>
                      Hizmeti kaydettiğinde fotoğraf yayından kaldırılacak.
                    </Text>
                  )}
                  {button("Fotoğraf değişikliğinden vazgeç", async () =>
                    resetPhoto(),
                  )}
                </>
              )}
              {button(
                option ? "Tek seçime dön" : "Alt grup ve model ekle",
                async () => setOption(option ? null : m.emptyOption),
              )}
              {option && (
                <>
                  {field(
                    "Alt grup (isteğe bağlı)",
                    option.subgroup,
                    (subgroup) => setOption({ ...option, subgroup }),
                  )}
                  {field("Seri (isteğe bağlı)", option.series, (series) =>
                    setOption({ ...option, series }),
                  )}
                  {field("Model", option.modelName, (modelName) =>
                    setOption({ ...option, modelName }),
                  )}
                  <Pressable
                    accessibilityRole="switch"
                    accessibilityLabel="Adet başına fiyatlandır"
                    disabled={busy}
                    accessibilityState={{ checked: byUnit, disabled: busy }}
                    onPress={() =>
                      setOption({
                        ...option,
                        measure: byUnit
                          ? sizeText
                          : sizeText.trim()
                            ? "adet · " + sizeText.trim()
                            : "adet",
                      })
                    }
                    style={{
                      minHeight: 48,
                      padding: 12,
                      borderWidth: 1,
                      borderColor: byUnit ? palette.lavender : palette.border,
                      backgroundColor: byUnit ? palette.raised : palette.field,
                      borderRadius: 14,
                      flexDirection: "row",
                      alignItems: "center",
                      gap: 8,
                    }}
                  >
                    <Text style={{ flex: 1, fontWeight: "600" }}>
                      Adet başına fiyatlandır
                    </Text>
                    <Text style={{ color: palette.lavender }}>
                      {byUnit ? "Açık ✓" : "Kapalı"}
                    </Text>
                  </Pressable>
                  {field("Ölçü (isteğe bağlı)", sizeText, (measure) =>
                    setOption({
                      ...option,
                      measure: byUnit
                        ? measure.trim()
                          ? "adet · " + measure
                          : "adet"
                        : measure,
                    }),
                  )}
                  {byUnit && (
                    <Text style={{ color: palette.muted, fontSize: 13 }}>
                      Fiyat tek adet içindir. Süre, randevunun tamamı içindir.
                      Stok, gerçek kullanım kaydedildiğinde düşer.
                    </Text>
                  )}
                </>
              )}
              {field(
                byUnit ? "Birim fiyat (adet)" : "Fiyat (ondalık metin)",
                price,
                setPrice,
              )}
              {field("Para birimi", currency, setCurrency)}
              {field("Süre (dakika)", duration, setDuration)}
              {!selectedService &&
                button("Hizmet ekle", async () => {
                  if (
                    !categories.some((category) => category.id === categoryId)
                  ) {
                    setMessage("Hizmet eklemek için bir kategori seçin.");
                    return;
                  }
                  const s = await m.saveService(
                    api,
                    businessId,
                    undefined,
                    serviceFields(),
                  );
                  resetPhoto();
                  setServiceId(s.id);
                  await load();
                })}
              {selectedService && (
                <>
                  {button("Hizmeti kaydet", async () => {
                    await m.saveService(
                      api,
                      businessId,
                      selectedService.id,
                      serviceFields(selectedService),
                    );
                    resetPhoto();
                    await load();
                  })}
                  {button(
                    selectedService.isBookable
                      ? "Hizmeti randevuya kapat"
                      : "Hizmeti randevuya aç",
                    async () => {
                      await api.request(
                        `${path}/services/${selectedService.id}`,
                        "PATCH",
                        {
                          isBookable: !selectedService.isBookable,
                        },
                      );
                      await load();
                    },
                  )}
                </>
              )}
              {selectedService?.isActive && canManageInventory && (
                <ServiceMaterialRecipeEditor
                  key={`${businessId}:${selectedService.id}`}
                  api={api}
                  businessId={businessId}
                  serviceId={selectedService.id}
                  busy={busy}
                  run={run}
                />
              )}
              {selectedStaff &&
                selectedService &&
                (() => {
                  const assigned = selectedStaff.services.some(
                    (item) => item.serviceId === selectedService.id,
                  );
                  return button(
                    assigned
                      ? "Personelin hizmet atamasını kaldır"
                      : "Hizmeti seçilen profesyonele ata",
                    async () => {
                      await m.setStaffService(
                        api,
                        businessId,
                        selectedStaff.id,
                        selectedService.id,
                        !assigned,
                      );
                      await load();
                    },
                  );
                })()}
              {process.env.EXPO_PUBLIC_ORZELL_EVERYWHERE_ENABLED === "true" &&
                process.env.EXPO_PUBLIC_ORZELL_WEB_ORIGIN &&
                serviceId && (
                  <ServiceShare
                    key={`${businessId}:${serviceId}:${staffId}`}
                    api={api}
                    target={{
                      businessId,
                      serviceId,
                      ...(staffId ? { professionalId: staffId } : {}),
                    }}
                    origin={process.env.EXPO_PUBLIC_ORZELL_WEB_ORIGIN}
                    busy={busy}
                    run={run}
                  />
                )}
            </View>
          </NavigationPane>
        </View>
      </NavigationPane>
      <NavigationPane visible={section === "team"}>
        <View style={styles.container}>
          <Text style={styles.heading}>İşletme ekibi</Text>
          {button("İşletme üyelerini yükle", refreshTeam)}
          {team?.members.map((row) => (
            <Text key={row.id}>
              {row.user.email} · {m.roleLabels[row.role]}
            </Text>
          ))}
          {team?.canManage && (
            <>
              {field("Kayıtlı hesap e-postası", memberEmail, setMemberEmail)}
              {roleChoice("Yeni üyenin rolü", teamRole, setTeamRole)}
              {button("Üyelik ver", async () => {
                await m.addTeamMember(api, businessId, memberEmail, teamRole);
                setMemberEmail("");
                setMessage("Üyelik oluşturuldu.");
                await refreshTeam();
              })}
              {manageableMembers.map((row) =>
                button(
                  `Yönet: ${row.user.email}${memberId === row.id ? " ✓" : ""}`,
                  async () => {
                    setMemberId(row.id);
                    setRevoking(false);
                    if (row.role !== "BUSINESS_OWNER") setNextRole(row.role);
                  },
                ),
              )}
              {selectedMember && (
                <>
                  {roleChoice("Güncel işletme rolü", nextRole, setNextRole)}
                  {nextRole !== selectedMember.role &&
                    button("Rolü kaydet", async () => {
                      await m.updateTeamRole(
                        api,
                        businessId,
                        selectedMember.id,
                        nextRole,
                      );
                      setRevoking(false);
                      setMessage("Üyenin işletme rolü güncellendi.");
                      await refreshTeam();
                    })}
                  {revoking ? (
                    <>
                      <Text>
                        {selectedMember.user.email} bu işletmedeki erişimini
                        kaybedecek.
                      </Text>
                      {button("Erişimi kaldırmayı onayla", async () => {
                        await m.revokeTeamMember(
                          api,
                          businessId,
                          selectedMember.id,
                        );
                        setRevoking(false);
                        setMemberId("");
                        setMessage("Üyenin işletme erişimi kaldırıldı.");
                        await refreshTeam();
                      })}
                      {button("Erişim kaldırmaktan vazgeç", async () =>
                        setRevoking(false),
                      )}
                    </>
                  ) : (
                    button("İşletme erişimini kaldır", async () =>
                      setRevoking(true),
                    )
                  )}
                </>
              )}
            </>
          )}
          <Text style={styles.heading}>Profesyonel</Text>
          {team?.members
            .filter((row) => row.role === "STAFF")
            .map((row) =>
              button(
                `Profil hesabı: ${row.user.email}${selectedUserId === row.user.id ? " ✓" : ""}`,
                async () => setSelectedUserId(row.user.id),
              ),
            )}
          {staffId &&
            selectedUserId &&
            button("Seçilen profesyoneli hesaba bağla", async () => {
              await m.linkStaffUser(api, businessId, staffId, selectedUserId);
              setMessage("Profesyonel profili seçilen üyeye bağlandı.");
              await load();
            })}

          {staff.map((p) =>
            button(
              `${p.displayName}${p.id === staffId ? " ✓" : ""}`,
              async () => {
                setStaffId(p.id);
                setLinks(p.portfolioLinks?.join("\n") ?? "");
                setConsent(false);
                setFirstName(p.firstName);
                setLastName(p.lastName);
                setDisplayName(p.displayName);
              },
            ),
          )}
          {field("Ad", firstName, setFirstName)}
          {field("Soyad", lastName, setLastName)}
          {field("Görünen ad", displayName, setDisplayName)}
          {button("Profesyonel ekle", async () => {
            const p = await m.saveStaff(api, businessId, undefined, {
              firstName: firstName.trim(),
              lastName: lastName.trim(),
              displayName: displayName.trim(),
              isActive: true,
              acceptsBookings: true,
              locationIds: locationId ? [locationId] : [],
            });
            setStaffId(p.id);
            setLinks("");
            setConsent(false);
            await load();
          })}
          {selectedStaff && (
            <>
              <StaffPortraitEditor
                key={JSON.stringify([
                  businessId,
                  selectedStaff.id,
                  selectedStaff.publicAvatarUrl,
                ])}
                staff={selectedStaff}
                busy={busy}
                save={(changes) =>
                  run(() => updateStaff(selectedStaff, changes))
                }
              />
              <Text style={styles.heading}>
                {selectedStaff.displayName} · Portföy
              </Text>
              <Text>
                Doğrulanmış işletme profilinde gösterilecek en fazla 6 fotoğraf
                veya sosyal gönderi bağlantısı. Her satıra bir HTTPS bağlantısı
                yaz.
              </Text>
              <TextInput
                style={styles.input}
                multiline
                accessibilityLabel="Portföy bağlantıları"
                editable={!busy}
                autoCapitalize="none"
                autoCorrect={false}
                value={links}
                onChangeText={(text) => {
                  setLinks(text);
                  setConsent(false);
                }}
              />
              {!!links.trim() &&
                button(
                  consent
                    ? "Yayın izni doğrulandı ✓"
                    : "Uzmanın ve görseldeki kişilerin yayın iznini doğruluyorum",
                  async () => setConsent(!consent),
                )}
              {button(
                links.trim() ? "Portföyü kaydet" : "Portföyü kaldır",
                async () => {
                  await updateStaff(
                    selectedStaff,
                    portfolio.publication(links, consent),
                  );
                  setConsent(false);
                },
              )}
              {button("Personel profilini kaydet", () =>
                updateStaff(selectedStaff, {
                  firstName: firstName.trim(),
                  lastName: lastName.trim(),
                  displayName: displayName.trim(),
                }),
              )}
              {button(
                selectedStaff.isActive
                  ? "Personeli pasife al"
                  : "Personeli etkinleştir",
                () =>
                  updateStaff(selectedStaff, {
                    isActive: !selectedStaff.isActive,
                  }),
              )}
              {button(
                selectedStaff.acceptsBookings
                  ? "Personelin randevu kabulünü durdur"
                  : "Personeli randevuya aç",
                () =>
                  updateStaff(selectedStaff, {
                    acceptsBookings: !selectedStaff.acceptsBookings,
                  }),
              )}
              {selectedLocation &&
                (() => {
                  const locationIds = selectedStaff.locations.map(
                    (item) => item.locationId,
                  );
                  const assigned = locationIds.includes(selectedLocation.id);
                  return button(
                    assigned
                      ? "Personelin konum atamasını kaldır"
                      : "Personeli seçilen konuma ata",
                    () =>
                      updateStaff(selectedStaff, {
                        locationIds: assigned
                          ? locationIds.filter(
                              (id) => id !== selectedLocation.id,
                            )
                          : [...locationIds, selectedLocation.id],
                      }),
                  );
                })()}
            </>
          )}
        </View>
      </NavigationPane>
      <NavigationPane visible={section === "location"}>
        <View style={styles.container}>
          <Text style={styles.heading}>Konum</Text>
          {locations.map((l) =>
            button(`${l.name}${l.id === locationId ? " ✓" : ""}`, async () => {
              setLocationId(l.id);
              setLocationName(l.name);
              setAddress(l.address);
              setCity(l.city);
            }),
          )}
          {field("Konum adı", locationName, setLocationName)}
          {field("Adres", address, setAddress)}
          {field("Şehir", city, setCity)}
          {button("Konum ekle", async () => {
            const l = await m.saveLocation(api, businessId, undefined, {
              name: locationName.trim(),
              address: address.trim(),
              city: city.trim(),
              isActive: true,
            });
            setLocationId(l.id);
            await load();
          })}
          {selectedLocation && (
            <>
              {button("Seçilen konumu kaydet", async () => {
                await m.saveLocation(api, businessId, selectedLocation.id, {
                  name: locationName.trim(),
                  address: address.trim(),
                  city: city.trim(),
                  isActive: selectedLocation.isActive,
                });
                await load();
              })}
              {button(
                selectedLocation.isActive
                  ? "Konumu pasife al"
                  : "Konumu etkinleştir",
                async () => {
                  await api.request(
                    `${path}/locations/${selectedLocation.id}`,
                    "PATCH",
                    {
                      isActive: !selectedLocation.isActive,
                    },
                  );
                  await load();
                },
              )}
            </>
          )}
        </View>
      </NavigationPane>
      <NavigationPane visible={section === "hours"}>
        <View style={styles.container}>
          <WeekEditor
            key={businessId}
            api={api}
            businessId={businessId}
            busy={busy}
            run={run}
          />
          {staffId && (
            <PersonnelSchedule
              canManage={canManageSchedule}
              key={staffId}
              api={api}
              businessId={businessId}
              staffId={staffId}
              busy={busy}
              run={run}
            />
          )}
        </View>
      </NavigationPane>
      <NavigationPane visible={section === "import"}>
        <View style={styles.container}>
          <SetupImport
            key={businessId}
            api={api}
            businessId={businessId}
            busy={busy}
            run={run}
            reload={load}
          />
        </View>
      </NavigationPane>
    </View>
  );
}
const useStyles = createThemedStyles((palette) =>
  StyleSheet.create({
    container: { gap: 12 },
    tabs: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
    tab: {
      borderRadius: 14,
      borderWidth: 1,
      borderColor: palette.border,
      backgroundColor: palette.field,
      paddingHorizontal: 11,
      minHeight: 44,
      justifyContent: "center",
    },
    selectedTab: {
      borderColor: palette.lavender,
      backgroundColor: palette.raised,
    },
    selectedLabel: { color: palette.lavender, fontWeight: "600" },
    heading: {
      fontSize: 18,
      fontWeight: "600",
      marginTop: 16,
      color: palette.text,
    },
    modelHint: {
      color: palette.text,
      backgroundColor: palette.raised,
      borderColor: palette.border,
      borderWidth: 1,
      borderRadius: 14,
      padding: 12,
      lineHeight: 21,
    },
    input: {
      borderWidth: 1,
      borderColor: palette.border,
      borderRadius: 10,
      padding: 14,
      backgroundColor: palette.field,
      color: palette.text,
      minHeight: 48,
    },
    serviceDescription: { minHeight: 84, textAlignVertical: "top" },
    button: {
      padding: 12,
      backgroundColor: palette.primary,
      borderRadius: 8,
      marginVertical: 3,
    },
    white: { color: "white" },
  }),
);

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
  const [expanded, expand] = useState<number>();
  const [sheet, choose] = useState<setup.Sheet>("Hizmetler");
  const [input, edit] = useState("");
  const [notice, notify] = useState("");
  const [plan, set] = useState<Awaited<ReturnType<typeof setup.preview>>>();
  const [pendingReceipt, setPendingReceipt] = useState<setup.ImportReceipt>();
  const [history, showHistory] =
    useState<Awaited<ReturnType<typeof setup.readImportHistory>>>();
  const draftVersion = useRef(0);
  const [obscured, obscure] = useState(false);
  const hasPrivateDraft = !!input && !pendingReceipt;
  useEffect(() => {
    if (sheet !== "Müşteriler") return;
    const subscription = AppState.addEventListener("change", (state) => {
      obscure(state !== "active");
      if (state !== "background") return;
      // Never let a late preview repopulate the cleared personal draft.
      // A pending confirmation keeps only its non-contact receipt.
      draftVersion.current++;
      showHistory(undefined);
      edit("");
      set(undefined);
      if (hasPrivateDraft)
        notify(
          "Gizliliğiniz için müşteri satırları temizlendi. Yeniden yapıştırıp önizleyin.",
        );
    });
    return () => subscription.remove();
  }, [sheet, hasPrivateDraft]);
  const reset = (value: string) => {
    draftVersion.current++;
    showHistory(undefined);
    expand(undefined);
    edit(value);
    set(undefined);
    setPendingReceipt(undefined);
    notify("");
  };
  async function recent() {
    showHistory(undefined);
    notify("");
    try {
      const version = draftVersion.current;
      const history = await setup.readImportHistory(api, businessId, sheet);
      if (version === draftVersion.current) showHistory(history);
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) throw error;
      notify(
        error instanceof ApiError && error.status === 403
          ? "Aktarım geçmişi için yetki yok."
          : "Geçmiş okunamadı. Aktarımı tekrarlamadan yeniden kontrol edin.",
      );
    }
  }
  async function action() {
    showHistory(undefined);
    notify("");
    if (!plan) {
      const version = draftVersion.current;
      try {
        const next = await setup.preview(api, businessId, sheet, input);
        if (version !== draftVersion.current) return;
        if (sheet === "Müşteriler") {
          next.labels = customerImportReview(input, next.labels);
        }
        set(next);
        notify(
          next.count
            ? next.count + " satır eklenecek."
            : "Tüm satırlar kayıtlı.",
        );
      } catch (error) {
        if (
          version !== draftVersion.current &&
          !(error instanceof ApiError && error.status === 401)
        )
          return;
        notify(error instanceof Error ? error.message : "Önizleme alınamadı.");
        throw error;
      }
      return;
    }
    if (
      plan.input !== input ||
      plan.sheet !== sheet ||
      plan.businessId !== businessId
    ) {
      reset(input);
      notify("Satırlar değişti. Yeniden önizleyin.");
      return;
    }
    set(undefined);
    if (plan.digest && plan.sheet !== "Vardiyalar") {
      // Only the receipt can be needed after a lost response.
      if (sheet === "Müşteriler") edit("");
      setPendingReceipt({
        businessId: plan.businessId,
        sheet: plan.sheet,
        digest: plan.digest,
        count: plan.count,
      });
      notify(
        "Sonuç kesinleşmedi. Aktarım sonucunu doğrulayın; yeniden onaylamayın.",
      );
    } else {
      notify("Sonuç kesinleşmedi. Tüm vardiyaları yeniden önizleyin.");
    }
    try {
      await setup.apply(api, businessId, plan);
    } catch (error) {
      // Preserve the global session-expiry behavior, but avoid presenting
      // an unrelated payment/stock warning for an ambiguous setup response.
      if (!plan.digest || (error instanceof ApiError && error.status === 401))
        throw error;
      if (error instanceof ApiError && error.status === 403)
        notify("Bu aktarım için yetki doğrulanamadı. Yeniden onaylamayın.");
      return;
    }
    setPendingReceipt(undefined);
    edit("");
    notify(plan.count + " satır aktarıldı.");
    await refreshAfterImport(plan.count);
  }
  async function refreshAfterImport(count: number) {
    try {
      await reload();
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) throw error;
      notify(
        count +
          " satır aktarıldı. Liste yenilenemedi. Aktarımı tekrarlamadan kayıtları kontrol edin.",
      );
    }
  }
  async function verifyReceipt() {
    if (!pendingReceipt) return;
    let confirmed: boolean;
    try {
      confirmed = await setup.reconcile(api, businessId, pendingReceipt);
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) throw error;
      notify(
        error instanceof ApiError && error.status === 403
          ? "Doğrulama için gerekli yetki yok."
          : "Aktarım doğrulanamadı. Yazma isteği tekrarlanmadı; doğrulamayı yeniden deneyin.",
      );
      return;
    }
    setPendingReceipt(undefined);
    if (!confirmed) {
      notify(
        "Başarı doğrulanamadı. Yeniden onaylamadan güncel kayıtları önizleyin.",
      );
      return;
    }
    edit("");
    notify(pendingReceipt.count + " satırın aktarımı doğrulandı.");
    await refreshAfterImport(pendingReceipt.count);
  }
  const title = plan ? "Aktarımı onayla" : "Önizle";
  const hint = setup.guidance(sheet);

  const [shown, toggle] = useState(false);
  const styles = useStyles();
  const p = useOrzellPalette();
  return (
    <View style={styles.container}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: shown }}
        disabled={busy}
        style={styles.button}
        onPress={() => {
          showHistory(undefined);
          if (shown && sheet === "Müşteriler" && !pendingReceipt) reset("");
          toggle(!shown);
        }}
      >
        <Text style={styles.white}>
          Toplu salon aktarımı {shown ? "−" : "+"}
        </Text>
      </Pressable>
      {shown &&
        !(sheet === "Müşteriler" && obscured) &&
        (pendingReceipt ? (
          <View
            style={{
              padding: 14,
              gap: 12,
              borderRadius: 16,
              backgroundColor: p.raised,
              borderWidth: 1,
              borderColor: p.border,
            }}
          >
            <Text accessibilityRole="header" style={styles.heading}>
              Aktarım sonucu
            </Text>
            <Text style={{ color: p.muted }}>
              {pendingReceipt.sheet} · {pendingReceipt.count} yeni satır ·{" "}
              {pendingReceipt.digest?.slice(0, 12)}
            </Text>
            {!!notice && <Text accessibilityRole="alert">{notice}</Text>}
            <Pressable
              accessibilityRole="button"
              disabled={busy}
              style={styles.button}
              onPress={() => void run(verifyReceipt)}
            >
              <Text style={styles.white}>Aktarım sonucunu doğrula</Text>
            </Pressable>
          </View>
        ) : (
          <>
            <Text>{hint}</Text>
            {sheet === "Müşteriler" && !plan && (
              <Text style={{ color: p.muted }}>
                Uygulama arka plana geçtiğinde müşteri satırları temizlenir.
                Aktarım başladıysa sonucu işlem koduyla kontrol edin.
              </Text>
            )}
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
              {setup.sheets.map((x) => (
                <Pressable
                  key={x}
                  disabled={busy}
                  accessibilityRole="button"
                  accessibilityState={{ selected: x === sheet }}
                  onPress={() => {
                    if (x !== sheet) {
                      choose(x);
                      reset("");
                    }
                  }}
                  style={styles.button}
                >
                  <Text style={styles.white}>
                    {sheet === x ? "✓ " : ""}
                    {x}
                  </Text>
                </Pressable>
              ))}
            </View>
            {sheet !== "Vardiyalar" && !plan && !input && (
              <View style={{ gap: 8 }}>
                <Pressable
                  accessibilityRole="button"
                  disabled={busy}
                  accessibilityState={{ disabled: busy, expanded: !!history }}
                  style={{ minHeight: 44, justifyContent: "center" }}
                  onPress={() =>
                    history ? showHistory(undefined) : void run(recent)
                  }
                >
                  <Text style={{ fontWeight: "600", color: p.lavender }}>
                    {history ? "Geçmişi kapat" : "Son aktarımlarımı kontrol et"}
                  </Text>
                </Pressable>
                {history && (
                  <View
                    style={{
                      backgroundColor: p.raised,
                      borderRadius: 16,
                      padding: 14,
                      gap: 10,
                    }}
                  >
                    <Text accessibilityRole="header" style={styles.heading}>
                      {sheet} ·{" "}
                      {history.more ? "Son 5 kayıt" : "Doğrulanan aktarımlar"}
                    </Text>
                    <Text style={{ color: p.muted }}>
                      İşlem kodunu önizlemeyle karşılaştırın. Eşleşme yoksa
                      aktarımı tekrarlamadan önce güncel kayıtları önizleyin.
                    </Text>
                    {!history.items.length && (
                      <Text accessibilityLiveRegion="polite">
                        Bu hesapta doğrulanmış aktarım bulunamadı.
                      </Text>
                    )}
                    {history.items.map((item) => (
                      <View
                        key={item.digest}
                        style={{
                          borderTopWidth: 1,
                          borderColor: p.border,
                          paddingTop: 10,
                          gap: 4,
                        }}
                      >
                        <Text selectable style={{ fontWeight: "600" }}>
                          {item.digest.slice(0, 12)} ·{" "}
                          {new Date(item.createdAt).toLocaleString("tr-TR")}
                        </Text>
                        <Text>
                          {item.count} yeni satır
                          {item.reviewed !== null
                            ? " · " +
                              (item.reviewed - item.count) +
                              " mevcut · " +
                              item.reviewed +
                              " toplam"
                            : ""}
                        </Text>
                      </View>
                    ))}
                  </View>
                )}
              </View>
            )}
            {plan?.digest && plan.count > 0 && (
              <Text selectable style={{ color: p.lavender, fontWeight: "600" }}>
                İşlem kodu · {plan.digest.slice(0, 12)}
                {"\n"}
                {plan.labels.length} toplam · {plan.labels.length - plan.count}{" "}
                mevcut
              </Text>
            )}
            <Text>{setup.formats[sheet]}</Text>
            {sheet === "Hizmetler" && (
              <Text style={styles.modelHint}>{setup.modelHint}</Text>
            )}
            {sheet === "Müşteriler" && plan ? (
              <View style={{ gap: 6 }}>
                <Text style={{ color: p.muted }}>
                  İletişim bilgileri gizlendi. Satırları düzenlersen yeniden
                  önizlemen gerekir.
                </Text>
                <Pressable
                  accessibilityRole="button"
                  disabled={busy}
                  style={{ minHeight: 44, justifyContent: "center" }}
                  onPress={() => reset(input)}
                >
                  <Text style={{ color: p.lavender, fontWeight: "600" }}>
                    Satırları göster ve düzenle
                  </Text>
                </Pressable>
              </View>
            ) : (
              <TextInput
                multiline
                accessibilityLabel={sheet + " aktarım satırları"}
                autoComplete="off"
                importantForAutofill="no"
                autoCapitalize="none"
                spellCheck={false}
                style={[styles.input, { minHeight: 100 }]}
                editable={!busy}
                autoCorrect={false}
                value={input}
                onChangeText={reset}
              />
            )}
            {plan?.groups
              ? plan.groups.map((group, i) => (
                  <View key={i} style={styles.container}>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityState={{ expanded: expanded === i }}
                      style={styles.button}
                      onPress={() => expand(expanded === i ? undefined : i)}
                    >
                      <Text style={styles.white}>
                        {group.title}
                        {expanded === i ? " −" : " +"}
                      </Text>
                    </Pressable>
                    {expanded === i &&
                      group.items.map((item, j) => <Text key={j}>{item}</Text>)}
                  </View>
                ))
              : plan?.labels.map((x, i) => <Text key={i}>{x}</Text>)}
            {!!notice && <Text accessibilityRole="alert">{notice}</Text>}
            {input.trim() !== "" && plan?.count !== 0 && (
              <Pressable
                accessibilityRole="button"
                disabled={busy}
                style={styles.button}
                onPress={() => void run(action)}
              >
                <Text style={styles.white}>{title}</Text>
              </Pressable>
            )}
          </>
        ))}
    </View>
  );
}

function WeekEditor({
  api,
  businessId,
  busy,
  run,
}: {
  api: MvpApiClient;
  businessId: string;
  busy: boolean;
  run: (action: () => Promise<void>) => Promise<void>;
}) {
  const styles = useStyles(),
    p = useOrzellPalette();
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
    <View style={{ gap: 10 }}>
      <Text style={styles.heading}>İşletme saatleri</Text>
      <Pressable
        accessibilityRole="button"
        style={styles.button}
        disabled={busy}
        onPress={() => void run(loadWeek)}
      >
        <Text style={styles.white}>
          {current
            ? "Kayıtlı haftayı yeniden yükle"
            : "İşletme saatlerini yükle"}
        </Text>
      </Pressable>
      {current && (
        <>
          <Text style={{ color: p.muted }}>
            Genel çalışma saatleri. Uzman vardiyaları ve mevcut randevular
            değişmez.
          </Text>
          {current.hours.map((h, i) => (
            <View
              key={h.dayOfWeek}
              style={{
                padding: 10,
                backgroundColor: h.isOpen ? p.raised : p.field,
                borderRadius: 14,
                gap: 6,
              }}
            >
              <Pressable
                accessibilityRole="switch"
                accessibilityState={{
                  checked: h.isOpen,
                  disabled: busy || confirming,
                }}
                accessibilityLabel={weekPlan.labels[i]}
                disabled={busy || confirming}
                style={{
                  minHeight: 44,
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "space-between",
                  flexWrap: "wrap",
                }}
                onPress={() =>
                  change(weekPlan.edit(current, i, { isOpen: !h.isOpen }))
                }
              >
                <Text style={{ fontWeight: "600" }}>{weekPlan.labels[i]}</Text>
                <Text style={{ color: p.lavender }}>
                  {!h.isOpen
                    ? "Kapalı"
                    : confirming
                      ? h.openTime + " – " + h.closeTime
                      : "Açık ✓"}
                </Text>
              </Pressable>
              {h.isOpen && !confirming && (
                <>
                  <View style={{ flexDirection: "row", gap: 8 }}>
                    {(["openTime", "closeTime"] as const).map((k) => (
                      <TextInput
                        key={k}
                        style={[styles.input, { flex: 1, minHeight: 44 }]}
                        value={h[k]}
                        placeholder={k === "openTime" ? "Açılış" : "Kapanış"}
                        placeholderTextColor={p.muted}
                        accessibilityLabel={
                          weekPlan.labels[i] +
                          (k === "openTime" ? " açılış" : " kapanış")
                        }
                        editable={!busy}
                        maxLength={5}
                        onChangeText={(value) =>
                          change(weekPlan.edit(current, i, { [k]: value }))
                        }
                      />
                    ))}
                  </View>
                  <Pressable
                    disabled={busy}
                    accessibilityRole="button"
                    style={{ minHeight: 44, justifyContent: "center" }}
                    onPress={() => {
                      try {
                        change(weekPlan.applyToOpen(current, i));
                      } catch {
                        notify("Geçerli saat girin. Örnek 09:00 ve 20:00.");
                      }
                    }}
                  >
                    <Text style={{ color: p.lavender }}>
                      Açık günlere uygula
                    </Text>
                  </Pressable>
                </>
              )}
            </View>
          ))}
          {confirming && (
            <Pressable
              style={styles.button}
              accessibilityRole="button"
              disabled={busy}
              onPress={() => confirm(false)}
            >
              <Text style={styles.white}>Düzenlemeye dön</Text>
            </Pressable>
          )}
          {weekPlan.issue(current) ? (
            <Text>{weekPlan.issue(current)}</Text>
          ) : (
            <Pressable
              style={styles.button}
              accessibilityRole="button"
              disabled={busy}
              onPress={() => void run(saveWeek)}
            >
              <Text style={styles.white}>{title}</Text>
            </Pressable>
          )}
        </>
      )}
      {!!notice && <Text accessibilityRole="alert">{notice}</Text>}
    </View>
  );
}
