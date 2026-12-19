// The signed production candidate binds its API to the customer HTTPS host.
// Never derive public links from an isolated, arbitrary or credential-bearing URL.
export function publicPolicyLinks(apiUrl: string | undefined) {
  if (
    !apiUrl ||
    apiUrl.trim() !== apiUrl ||
    !/^https:\/\/(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)*orzell\.app\/api$/.test(
      apiUrl,
    )
  )
    return [];
  const origin = apiUrl.slice(0, -4);
  return [
    { label: "Gizlilik bildirimi", url: origin + "/privacy" },
    { label: "Kullanım koşulları", url: origin + "/terms" },
    { label: "Hesap ve veri silme", url: origin + "/data-deletion" },
    { label: "Destek", url: origin + "/support" },
  ];
}
