import { BadRequestException } from "@nestjs/common";
import type { UpdateCatalogServiceDto } from "./catalog.dto.js";
// Use a complete option on every edit. Older readers, receipts and shared links
// must identify the exact model even if they only display the service name.
export function optionName(
  input: UpdateCatalogServiceDto,
  existing?: Pick<UpdateCatalogServiceDto, "serviceGroup" | "name">,
) {
  const keys = [
    "serviceGroup",
    "subgroup",
    "series",
    "modelName",
    "measure",
  ] as const;
  if (!keys.some((k) => input[k] !== undefined)) {
    if (
      existing?.serviceGroup &&
      input.name !== undefined &&
      input.name !== existing.name
    )
      throw new BadRequestException("Modeli tüm seçenekleriyle düzenleyin.");
    return {};
  }
  if (existing?.serviceGroup && !keys.every((k) => input[k] !== undefined))
    throw new BadRequestException("Eksik model bilgisi.");
  const values = keys.map((k) => input[k]).filter(Boolean);
  if (!values.length) {
    if (!input.name?.trim())
      throw new BadRequestException("Hizmet adı gerekli.");
    return {};
  }
  if (!input.serviceGroup || !input.modelName)
    throw new BadRequestException("Hizmet ve model gerekli.");
  const name = values.join(" · ");
  if (name.length > 120)
    throw new BadRequestException(
      "Modelin tam adı en fazla 120 karakter olabilir.",
    );
  return { name };
}
