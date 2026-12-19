import { describe, expect, it } from "vitest";
import { validate } from "class-validator";
import { UpdateCatalogServiceDto } from "./catalog.dto.js";
import { optionName } from "./service-options.js";

const option = {
  serviceGroup: "Mikro kaynak",
  subgroup: null,
  series: "Gold",
  modelName: "Ombre",
  measure: "50 cm",
};
describe("Catalog service options", () => {
  it("keeps a single service intact and gives each model a full public name", () => {
    expect(optionName({ name: "Balyaj" })).toEqual({});
    expect(optionName(option)).toEqual({
      name: "Mikro kaynak · Gold · Ombre · 50 cm",
    });
    expect(optionName({ price: "175.00" }, option)).toEqual({});
  });
  it("rejects incomplete edits and allows explicit conversion to single service", () => {
    expect(() => optionName({ series: "Gold" })).toThrow();
    expect(() => optionName({ measure: "60 cm" }, option)).toThrow();
    expect(() => optionName({ name: "Cut" }, option)).toThrow();
    expect(
      optionName(
        {
          name: "Balyaj",
          serviceGroup: null,
          subgroup: null,
          series: null,
          modelName: null,
          measure: null,
        },
        option,
      ),
    ).toEqual({});
  });
  it("validates inherited option limits", async () => {
    const errors = await validate(
      Object.assign(new UpdateCatalogServiceDto(), {
        series: " ",
        measure: "x".repeat(61),
        modelName: "x\ny",
      }),
    );
    expect(errors.map((e) => e.property).sort()).toEqual([
      "measure",
      "modelName",
      "series",
    ]);
  });
});
