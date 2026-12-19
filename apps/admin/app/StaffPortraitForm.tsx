"use client";

import { useState } from "react";
import {
  portfolio,
  type businessManagement as m,
} from "@beauty-platform/types";

export function StaffPortraitForm({
  staff,
  busy,
  save,
}: {
  staff: m.Staff;
  busy: boolean;
  save: (changes: Partial<m.StaffFields>) => Promise<void>;
}) {
  const [url, setUrl] = useState(staff.publicAvatarUrl ?? "");
  const [approved, setApproved] = useState(false);
  const valid = portfolio.sample(url.trim())?.kind === "Fotoğraf";
  return (
    <details>
      <summary>
        {staff.displayName} · Profil fotoğrafı (
        {staff.publicAvatarUrl ? "Yayın izni kayıtlı" : "Yayın izni yok"})
      </summary>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (!busy && valid && approved)
            void save(portfolio.portraitPublication(url, approved));
        }}
      >
        <p>
          Yalnız doğrulanmış işletmenin vitrininde gösterilir. Portföyden ayrı
          izin gerekir.
        </p>
        <label>
          Herkese açık HTTPS profil fotoğrafı
          <input
            type="url"
            maxLength={300}
            disabled={busy}
            value={url}
            onChange={(event) => {
              setUrl(event.target.value);
              setApproved(false);
            }}
          />
        </label>
        <label>
          <input
            type="checkbox"
            checked={approved}
            disabled={busy}
            onChange={(event) => setApproved(event.target.checked)}
          />
          Uzmanın bu fotoğraf için herkese açık yayın iznini doğruladım.
        </label>
        <button disabled={busy || !valid || !approved}>
          Profil fotoğrafını yayımla
        </button>
        {staff.publicAvatarUrl && (
          <button
            type="button"
            disabled={busy}
            onClick={() => void save(portfolio.portraitPublication("", false))}
          >
            Profil fotoğrafı yayın iznini kaldır
          </button>
        )}
      </form>
    </details>
  );
}
