import { useState } from "react";
import { Button, View } from "react-native";
import { businessConnections, type MvpApiClient } from "@beauty-platform/types";
import { AppText as Text } from "./ui";

export function BusinessConnections({
  api,
  businessId,
  busy,
  run,
  onOpen,
}: {
  api: MvpApiClient;
  businessId: string;
  busy: boolean;
  run: (action: () => Promise<void>) => Promise<void>;
  onOpen: (
    destination: "finance" | "assistant" | "growth" | "bookings" | "b2b",
  ) => void;
}) {
  const [connections, setConnections] =
    useState<
      Awaited<ReturnType<typeof businessConnections.readBusinessConnections>>
    >();
  return (
    <View style={{ gap: 12 }}>
      <Text accessibilityRole="header">ORZELL ONE bağlantıları</Text>
      <Button
        title={
          connections ? "Bağlantı listesini yenile" : "Bağlantıları göster"
        }
        disabled={busy}
        onPress={() =>
          void run(async () => {
            setConnections(
              await businessConnections.readBusinessConnections(
                api,
                businessId,
              ),
            );
          })
        }
      />
      {connections && (
        <>
          {connections.workflows.map((workflow) => (
            <View key={workflow.id}>
              <Button
                title={workflow.label}
                disabled={busy}
                onPress={() => onOpen(workflow.destination)}
              />
              <Text>{workflow.description}</Text>
            </View>
          ))}
          <Text accessibilityRole="header">
            Sağlayıcı onayı gerektiren bağlantılar
          </Text>
          {connections.external.map(({ id, label }) => (
            <Text key={id}>{label}</Text>
          ))}
        </>
      )}
    </View>
  );
}
