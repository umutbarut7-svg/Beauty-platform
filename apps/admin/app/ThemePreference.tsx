"use client";

import { useEffect, useState } from "react";

const key = "orzell-appearance";
type Preference = "system" | "light" | "dark";

function isPreference(value: string | null): value is Preference {
  return value === "system" || value === "light" || value === "dark";
}

function applyPreference(preference: Preference) {
  if (preference === "system") {
    delete document.documentElement.dataset.theme;
  } else {
    document.documentElement.dataset.theme = preference;
  }
}

export function ThemePreference() {
  const [preference, setPreference] = useState<Preference>("system");

  useEffect(() => {
    try {
      const saved = localStorage.getItem(key);
      if (isPreference(saved)) {
        applyPreference(saved);
        setPreference(saved);
      }
    } catch {
      // The operating system appearance is available when storage is blocked.
    }
  }, []);

  return (
    <label className="theme-preference">
      <span>Görünüm</span>
      <select
        value={preference}
        onChange={({ currentTarget }) => {
          const value = currentTarget.value;
          if (!isPreference(value)) return;
          applyPreference(value);
          setPreference(value);
          try {
            localStorage.setItem(key, value);
          } catch {
            // This tab still uses the selected appearance.
          }
        }}
      >
        <option value="system">Sistem</option>
        <option value="light">Açık</option>
        <option value="dark">Koyu</option>
      </select>
    </label>
  );
}
