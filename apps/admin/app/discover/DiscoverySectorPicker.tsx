"use client";

import { storefront } from "@beauty-platform/types";
import { useState } from "react";
import { discoveryCategories, type MvpApiClient } from "@beauty-platform/types";

export function DiscoverySectorPicker({
  api,
  busy,
  selected,
  onChange,
}: {
  api: Pick<MvpApiClient, "request">;
  busy: boolean;
  selected: discoveryCategories.DiscoveryCategoryFilter | null;
  onChange: (value: discoveryCategories.DiscoveryCategoryFilter | null) => void;
}) {
  const [categories, setCategories] =
    useState<discoveryCategories.DiscoveryCategory[]>();
  const [categoryId, setCategoryId] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const category = categories?.find(({ id }) => id === categoryId);
  const filters: discoveryCategories.DiscoveryCategoryFilter[] = [
    ...(category?.subcategories.map(({ id, name }) => ({
      id,
      label: name,
      field: "subcategoryId" as const,
    })) ?? []),
    ...(category?.serviceTypes.map(({ id, name, subcategoryId }) => {
      const parent = category.subcategories.find(
        (item) => item.id === subcategoryId,
      );
      return {
        id,
        label: parent ? name + " · " + parent.name : name,
        field: "serviceTypeId" as const,
      };
    }) ?? []),
  ];

  async function load() {
    setLoading(true);
    setError(false);
    try {
      setCategories(
        discoveryCategories.parseDiscoveryCategories(
          await api.request<unknown>("/categories/discovery"),
        ),
      );
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }

  if (!categories)
    return (
      <div>
        <button
          disabled={busy || loading}
          type="button"
          onClick={() => void load()}
        >
          {loading ? "Kategoriler yükleniyor…" : "Kategorilere göz at"}
        </button>
        {error && (
          <p role="status">Kategoriler alınamadı. Tekrar deneyebilirsiniz.</p>
        )}
      </div>
    );

  if (!categories.length)
    return <p role="status">Gösterilecek kategori yok.</p>;

  return (
    <div className="discovery-criteria">
      <div
        style={{
          display: "flex",
          gap: 10,
          flexWrap: "wrap",
          gridColumn: "1 / -1",
        }}
      >
        {categories.map(({ id, name }) => {
          const pos = storefront.sectorPosition(name);
          return (
            <button
              key={id}
              type="button"
              disabled={busy}
              aria-pressed={categoryId === id}
              onClick={() => {
                setCategoryId(id);
                onChange(null);
              }}
              style={{
                flex: "1 1 90px",
                padding: 6,
                borderRadius: 16,
                border:
                  categoryId === id
                    ? "2px solid var(--accent)"
                    : "1px solid var(--border)",
              }}
            >
              {pos !== null && (
                <span
                  aria-hidden
                  style={{
                    display: "block",
                    height: 92,
                    borderRadius: 12,
                    marginBottom: 6,
                    backgroundImage: "url(/sectors.jpg)",
                    backgroundPosition: pos * 50 + "% center",
                    backgroundSize: "300% auto",
                    backgroundRepeat: "no-repeat",
                  }}
                />
              )}
              {name}
            </button>
          );
        })}
      </div>
      <label>
        Sektör
        <select
          disabled={busy}
          value={categoryId}
          onChange={({ currentTarget }) => {
            setCategoryId(currentTarget.value);
            onChange(null);
          }}
        >
          <option value="">Sektör seçin</option>
          {categories.map(({ id, name }) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
      </label>
      {category && (
        <label>
          Kategori veya hizmet türü
          <select
            disabled={busy || filters.length === 0}
            value={selected ? selected.field + ":" + selected.id : ""}
            onChange={({ currentTarget }) =>
              onChange(
                filters.find(
                  ({ field, id }) => field + ":" + id === currentTarget.value,
                ) ?? null,
              )
            }
          >
            <option value="">
              {filters.length ? "Kategori seçin" : "Kategori bulunamadı"}
            </option>
            {filters.map(({ id, label, field }) => (
              <option key={field + ":" + id} value={field + ":" + id}>
                {label}
              </option>
            ))}
          </select>
        </label>
      )}
    </div>
  );
}
