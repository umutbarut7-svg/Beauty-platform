import { lookup } from "node:dns/promises";
import { request } from "node:https";
import { isIP } from "node:net";
import { checkServerIdentity } from "node:tls";
import { validateWebhookAddresses } from "./webhook-egress-guard.js";

// Bound caller wait even if the OS resolver stalls. DNS lookup itself may
// still finish later; its result cannot initiate a connection after timeout.
export async function resolveWebhookAddresses(
  hostname: string,
  timeoutMs = 3000,
  resolve: (name: string) => Promise<{ address: string; family: number }[]> = (
    name,
  ) => lookup(name, { all: true }),
) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const addresses = await Promise.race([
      resolve(hostname),
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(
          () => reject(new Error("Webhook DNS timeout")),
          timeoutMs,
        );
      }),
    ]);
    if (!validateWebhookAddresses(addresses.map((row) => row.address)))
      throw new Error("Unsafe webhook network target");
    return addresses;
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

export async function sendWebhook(
  target: string,
  body: string,
  timestamp: string,
  signature: string,
): Promise<number> {
  const url = new URL(target);
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.hash ||
    (url.port && url.port !== "443")
  ) {
    throw new Error("Unsafe webhook target");
  }
  if (Buffer.byteLength(body) > 256 * 1024)
    throw new Error("Webhook payload too large");
  const hostname = url.hostname;
  const addresses = await resolveWebhookAddresses(hostname);
  const address = addresses[0]?.address;
  if (!address) throw new Error("Webhook target unavailable");
  return new Promise<number>((resolve, reject) => {
    const req = request(
      {
        protocol: "https:",
        hostname: address,
        port: 443,
        path: url.pathname + url.search,
        method: "POST",
        agent: false,
        rejectUnauthorized: true,
        servername: isIP(hostname) ? undefined : hostname,
        checkServerIdentity: (_host, cert) =>
          checkServerIdentity(hostname, cert),
        headers: {
          Host: url.host,
          "Content-Type": "application/json",
          "Content-Length": Buffer.byteLength(body),
          "X-Webhook-Timestamp": timestamp,
          "X-Webhook-Signature": signature,
        },
      },
      (res) => {
        const status = res.statusCode ?? 0;
        // Never follow redirects or retain an untrusted response body.
        res.destroy();
        resolve(status);
      },
    );
    const timer = setTimeout(
      () => req.destroy(new Error("Webhook timeout")),
      10000,
    );
    req.once("close", () => clearTimeout(timer));
    req.once("error", reject);
    req.end(body);
  });
}
