"use client";

import { categoryOptions } from "./discovery-catalog";
import { storefront } from "@beauty-platform/types";
import { useEffect, useRef, useState } from "react";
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
  const [query, setQuery] = useState("");
  const [attempt, retry] = useState(0);
  const [error, setError] = useState(false);
  const pending = useRef<Promise<
    discoveryCategories.DiscoveryCategory[]
  > | null>(null);
  const category = categories?.find(({ id }) => id === categoryId);

  useEffect(() => {
    let active = true;
    pending.current ??= api
      .request<unknown>("/categories/discovery")
      .then(discoveryCategories.parseDiscoveryCategories);
    void pending.current.then(
      (data) => {
        if (active) setCategories(data);
      },
      () => {
        if (active) setError(true);
      },
    );
    return () => {
      active = false;
    };
  }, [api, attempt]);

  if (!categories)
    return error ? (
      <div role="status">
        Kategoriler alınamadı. Adla arama yapabilirsiniz.{" "}
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            pending.current = null;
            setError(false);
            retry(attempt + 1);
          }}
        >
          Yeniden dene
        </button>
      </div>
    ) : (
      <p role="status">Kategoriler yükleniyor…</p>
    );

  if (!categories.length)
    return <p role="status">Gösterilecek kategori yok.</p>;

  const options = category ? categoryOptions(category, query) : [];
  return (
    <div className="discovery-sectors">
      <div className="sector-grid" role="group" aria-label="Sektör">
        {categories.map(({ id, name }) => {
          const pos = storefront.sectorPosition(name);
          return (
            <button
              key={id}
              type="button"
              disabled={busy}
              aria-pressed={categoryId === id}
              onClick={() => {
                setCategoryId(categoryId === id ? "" : id);
                setQuery("");
                onChange(null);
              }}
            >
              {pos !== null && (
                <span
                  aria-hidden
                  style={{ backgroundPosition: pos * 50 + "% center" }}
                />
              )}
              {name}
            </button>
          );
        })}
      </div>
      {category && (
        <div className="sector-options">
          <label>
            {category.name} içinde ara
            <input
              type="search"
              placeholder="Alt kategori veya hizmet"
              maxLength={120}
              disabled={busy}
              value={query}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  if (options.length === 1) onChange(options[0]!);
                }
              }}
              onChange={(event) => {
                setQuery(event.target.value);
                if (selected) onChange(null);
              }}
            />
          </label>
          {options.length ? (
            <div role="group" aria-label="Kategori veya hizmet türü">
              {options.map((option) => {
                const active =
                  selected?.field === option.field && selected.id === option.id;
                return (
                  <button
                    type="button"
                    disabled={busy}
                    key={option.field + ":" + option.id}
                    aria-pressed={active}
                    onClick={() => onChange(active ? null : option)}
                  >
                    {active ? "✓ " : ""}
                    {option.label}
                  </button>
                );
              })}
            </div>
          ) : (
            <p role="status">Eşleşen kategori veya hizmet bulunamadı.</p>
          )}
        </div>
      )}
    </div>
  );
}
