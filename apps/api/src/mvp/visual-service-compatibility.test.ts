import { describe, expect, it } from "vitest";
import {
  compatibleVisualService,
  visualCatalogFilter,
  resolveVisualServiceKind,
} from "./visual-service-compatibility.js";

describe("conservative hair-only consultation compatibility", () => {
  it.each([
    ["saç kesimi", "günlük kullanımı kolay saç", "kadın saç kesimi", "CUT"],
    ["SAÇ KESİMİ", "uzunluğu koru", "Saç Kesimi", "CUT"],
    ["haircut", "easy to maintain", "hair cut", "CUT"],
    ["mikro kaynak", "saç uzatma", "saç kaynağı", "EXTENSIONS"],
    ["saç boyama", "açık renk", "renklendirme", "COLOR"],
    ["saç bakımı", "parlaklık", "keratin bakımı", "CARE"],
    ["fön", "özel gün", "saç şekillendirme", "STYLING"],
    ["saç kesimi", "kaynak", "saç kesimi", null],
    ["saç kesimi", "kolay saç", "kaynak", null],
    ["yeni görünüm", "uzun saç", "saç kesimi", null],
    ["saç kesimi", "uzunluğu koru", "salon danışmanlığı", null],
    ["kesim ve boya", "kolay saç", "kesim ve boya", null],
    ["kesim istemiyorum", "uzun saç", "kesim", null],
    ["no haircut", "long hair", "haircut", null],
    ["sakal kesimi", "kısa", "saç kesimi", null],
    ["kirpik kaynak", "uzun", "kaynak", null],
    ["fonksiyonel egzersiz", "esneklik", "fön", null],
  ])(
    "resolves only explicit, consistent operations: %s / %s",
    (intent, target, query, expected) => {
      expect(resolveVisualServiceKind(intent!, target!, query!)).toBe(expected);
    },
  );

  const services = [
    ["CUT", "saç kesimi", "kadın saç kesimi"],
    ["COLOR", "saç boyama", "saç renklendirme"],
    ["EXTENSIONS", "saç uzatma", "mikro kaynak"],
    ["CARE", "saç bakımı", "keratin bakımı"],
    ["STYLING", "fön", "saç şekillendirme"],
  ] as const;

  it.each(services)(
    "matches only compatible catalog titles for %s",
    (kind, intent, title) => {
      const planned = resolveVisualServiceKind(intent, "", title);
      expect(planned).toBe(kind);
      if (!planned) throw new Error("Expected an explicit consultation kind");
      for (const [candidateKind, , candidateTitle] of services) {
        expect(compatibleVisualService(planned, candidateTitle)).toBe(
          candidateKind === kind,
        );
      }
    },
  );

  it("rejects an unrelated or unclassified catalog title", () => {
    expect(compatibleVisualService("CUT", "Kaynak")).toBe(false);
    expect(compatibleVisualService("CUT", "Saç kesimi")).toBe(true);
    expect(compatibleVisualService("CUT", "Kesim ve boya")).toBe(false);
    expect(compatibleVisualService("CUT", "Sakal kesimi")).toBe(false);
    expect(compatibleVisualService("CUT", "Premium salon paketi")).toBe(false);
    expect(compatibleVisualService("CARE", "Cilt bakımı")).toBe(false);
    expect(compatibleVisualService("EXTENSIONS", "Kirpik kaynak")).toBe(false);
  });
});

describe("pilot service variants in visual matching", () => {
  it.each([
    [
      "Mikro kaynak",
      "Gold",
      "saç kaynağı",
      "Gold mikro kaynak",
      "Mikro kaynak Silver",
    ],
    ["V-Light kaynak", "", "kaynak", "V Light kaynak", "Hayalet kaynak"],
    ["Kaynak söküm", "", "kaynak", "Kaynak sökme", "Kaynak yenileme"],
    ["Bant kaynak", "", "saç uzatma", "Bant kaynak", "Bant kaynak söküm"],
    ["Dip boya", "", "renklendirme", "Dip boyası", "Dip açma boyama"],
    ["Facelight", "", "saç boyama", "Face light", "Babylight"],
    ["Fön", "", "şekillendirme", "Fön", "Topuz"],
  ])(
    "requires the requested technique for %s",
    (intent, target, query, right, wrong) => {
      const accepts = visualCatalogFilter(intent, target, query);
      expect(accepts?.(right)).toBe(true);
      expect(accepts?.(wrong)).toBe(false);
    },
  );
  it("does not substitute conflicting techniques, areas or series", () => {
    expect(
      visualCatalogFilter("Mikro kaynak", "Silver", "Bant kaynak"),
    ).toBeNull();
    expect(
      visualCatalogFilter("Mikro kaynak", "Silver", "Gold mikro kaynak"),
    ).toBeNull();
    expect(
      visualCatalogFilter("Ombre ve sombre", "", "renklendirme"),
    ).toBeNull();
    expect(visualCatalogFilter("Fön hariç", "", "fön")).toBeNull();
    const accepts = visualCatalogFilter("Saç bakımı", "", "bakım");
    expect(accepts?.("Yüz bakımı")).toBe(false);
    expect(accepts?.("Ayak bakımı")).toBe(false);
  });
});
