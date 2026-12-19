"use client";

import { createContext, useContext, useState, type ReactNode } from "react";
import {
  appointmentMessaging,
  type MvpApiClient,
} from "@beauty-platform/types";
import { AppointmentConversation } from "./customer/AppointmentConversation";
import { ExpertReviewPanel } from "./customer/ExpertReviewPanel";

const BusinessMessagingEnabled = createContext(false);
export function useBusinessMessagingEnabled() {
  return useContext(BusinessMessagingEnabled);
}

export function BusinessMessagingProvider({
  enabled,
  children,
}: {
  enabled: boolean;
  children: ReactNode;
}) {
  return (
    <BusinessMessagingEnabled.Provider value={enabled}>
      {children}
    </BusinessMessagingEnabled.Provider>
  );
}

export function BusinessConversations({
  api,
  businessId,
  actorId,
  busy,
  run,
}: {
  api: MvpApiClient;
  businessId: string;
  actorId: string;
  busy: boolean;
  run: (action: () => Promise<void>) => Promise<void>;
}) {
  const enabled = useContext(BusinessMessagingEnabled);
  const [items, setItems] = useState<appointmentMessaging.Conversation[]>();
  const [selected, setSelected] = useState<string | null>(null);
  if (!enabled) return null;

  async function refresh() {
    const threads = await appointmentMessaging
      .conversationClient(api, businessId)
      .list();
    const appointments = threads.filter((thread) => thread.appointmentId);
    setItems(appointments);
    setSelected((id) =>
      appointments.some((item) => item.id === id) ? id : null,
    );
  }

  return (
    <section aria-label="İşletme randevu mesajları">
      <h3>Randevu mesajları</h3>
      <button type="button" disabled={busy} onClick={() => void run(refresh)}>
        Konuşmaları yenile
      </button>
      {items?.length === 0 && <p>Randevu konuşması yok.</p>}
      {items?.map((item) => {
        const label = appointmentMessaging.conversationLabel(item);
        return (
          <article key={item.id}>
            <p>
              {label}
              {item.unreadCount ? ` · ${item.unreadCount} okunmamış` : ""}
            </p>
            {selected === item.id ? (
              <>
                <AppointmentConversation
                  api={api}
                  actorId={actorId}
                  businessId={businessId}
                  conversationId={item.id}
                  canSend={appointmentMessaging.canSendInConversation(item)}
                  expertConsultation={
                    item.appointment?.requestsExpertConsultation === true
                  }
                  busy={busy}
                  run={run}
                  onRead={(count) =>
                    setItems((current) =>
                      current?.map((entry) =>
                        entry.id === item.id
                          ? {
                              ...entry,
                              unreadCount: Math.max(
                                0,
                                (entry.unreadCount ?? 0) - count,
                              ),
                            }
                          : entry,
                      ),
                    )
                  }
                />
                {item.appointmentId &&
                  appointmentMessaging.canSendInConversation(item) && (
                    <ExpertReviewPanel
                      key={JSON.stringify([
                        actorId,
                        businessId,
                        item.appointmentId,
                      ])}
                      api={api}
                      mode="expert"
                      businessId={businessId}
                      appointmentId={item.appointmentId}
                      busy={busy}
                      run={run}
                    />
                  )}
              </>
            ) : (
              <button
                type="button"
                disabled={busy}
                onClick={() => setSelected(item.id)}
              >
                Konuşmayı seç
              </button>
            )}
          </article>
        );
      })}
    </section>
  );
}
