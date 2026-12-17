import { useState } from "react";
import { Pressable, TextInput, View } from "react-native";
import {
  portfolio,
  type businessManagement as m,
} from "@beauty-platform/types";
import { AppText as Text, useOrzellPalette } from "./ui";
import { PublishedPortrait } from "./PublishedPortrait";

export function StaffPortraitEditor({
  staff,
  busy,
  save,
}: {
  staff: m.Staff;
  busy: boolean;
  save: (changes: Partial<m.StaffFields>) => Promise<void>;
}) {
  const p = useOrzellPalette();
  const [open, setOpen] = useState(false);
  const [url, setUrl] = useState(staff.publicAvatarUrl ?? "");
  const [approved, setApproved] = useState(false);
  const valid = portfolio.sample(url.trim())?.kind === "Fotoğraf";
  const buttonStyle = {
    minHeight: 44,
    justifyContent: "center" as const,
    padding: 8,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: p.border,
    backgroundColor: p.field,
  };
  return (
    <View style={{ gap: 8 }}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open, disabled: busy }}
        disabled={busy}
        onPress={() => {
          setOpen(!open);
          setApproved(false);
        }}
        style={[buttonStyle, { flexDirection: "row", alignItems: "center" }]}
      >
        <PublishedPortrait
          name={staff.displayName}
          url={staff.publicAvatarUrl}
        />
        <View style={{ flex: 1 }}>
          <Text style={{ fontWeight: "600" }}>Profil fotoğrafı</Text>
          <Text style={{ fontSize: 12, color: p.muted }}>
            {staff.publicAvatarUrl ? "Yayın izni kayıtlı" : "Yayın izni yok"}
          </Text>
        </View>
        <Text>{open ? "−" : "+"}</Text>
      </Pressable>
      {open && (
        <>
          <Text style={{ fontSize: 13, color: p.muted }}>
            Yalnız doğrulanmış işletmenin açık vitrininde gösterilir. Portföyden
            ayrı izin gerektirir.
          </Text>
          <TextInput
            style={{ ...buttonStyle, color: p.text }}
            accessibilityLabel="Herkese açık profil fotoğrafı HTTPS bağlantısı"
            placeholder="HTTPS fotoğraf bağlantısı"
            placeholderTextColor={p.muted}
            autoCapitalize="none"
            autoCorrect={false}
            maxLength={300}
            editable={!busy}
            value={url}
            onChangeText={(value) => {
              setUrl(value);
              setApproved(false);
            }}
          />
          <Pressable
            accessibilityRole="checkbox"
            accessibilityState={{ checked: approved, disabled: busy }}
            disabled={busy}
            style={buttonStyle}
            onPress={() => setApproved(!approved)}
          >
            <Text>
              {approved ? "✓ " : ""}Uzmanın bu profil fotoğrafı için herkese
              açık yayın iznini doğruladım.
            </Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ disabled: busy || !approved || !valid }}
            disabled={busy || !approved || !valid}
            style={[buttonStyle, { opacity: approved && valid ? 1 : 0.55 }]}
            onPress={() =>
              void save(portfolio.portraitPublication(url, approved))
            }
          >
            <Text style={{ color: p.lavender, fontWeight: "600" }}>
              Profil fotoğrafını yayımla
            </Text>
          </Pressable>
          {!!staff.publicAvatarUrl && (
            <Pressable
              accessibilityRole="button"
              disabled={busy}
              style={buttonStyle}
              onPress={() =>
                void save(portfolio.portraitPublication("", false))
              }
            >
              <Text>Profil fotoğrafı yayın iznini kaldır</Text>
            </Pressable>
          )}
        </>
      )}
    </View>
  );
}
