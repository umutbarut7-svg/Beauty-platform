"use client";
import { useState } from "react";
import { productOrders } from "@beauty-platform/types";

export function ProductOrders(props: productOrders.Props) {
  const [state, set] = useState<productOrders.State>({ cart: [] });
  return (
    <section
      aria-label={
        props.mode === "shop" ? "Randevusuz sipariş" : "Ürün siparişleri"
      }
      style={{ display: "grid", gap: 12, minWidth: 0 }}
    >
      {state.message && <p role="status">{state.message}</p>}
      {productOrders
        .cards(props, state, set, () => crypto.randomUUID())
        .map((card) => (
          <div
            key={card.key}
            style={{
              border: "1px solid var(--border)",
              borderRadius: 18,
              background:
                card.key === "checkout" ? "var(--raised)" : "var(--surface)",
              boxShadow: "var(--panel-shadow)",
              padding: 16,
              display: "grid",
              gap: 10,
              overflowWrap: "anywhere",
            }}
          >
            {card.title && (
              <strong
                style={{
                  fontSize: 17,
                  lineHeight: 1.35,
                  color:
                    card.key === "checkout" ? "var(--accent)" : "var(--text)",
                }}
              >
                {card.title}
              </strong>
            )}
            {card.lines.map((line, i) => (
              <span
                key={i}
                style={{
                  color: "var(--muted)",
                  fontSize: 14,
                  lineHeight: 1.45,
                }}
              >
                {line}
              </span>
            ))}
            {card.actions.length > 0 && (
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                {card.actions.map((a, i) => (
                  <button
                    type="button"
                    style={{
                      margin: 0,
                      flex: "1 1 auto",
                      borderRadius: 14,
                      ...(i > 0 ||
                      card.key === "history" ||
                      card.key.startsWith("line") ||
                      (card.key === "catalog" && state.goods)
                        ? {
                            background: "transparent",
                            color: "var(--accent)",
                            border: "1px solid var(--border)",
                          }
                        : {}),
                    }}
                    disabled={props.busy}
                    key={a.label}
                    onClick={a.click}
                  >
                    {a.label}
                  </button>
                ))}
              </div>
            )}
          </div>
        ))}
    </section>
  );
}
