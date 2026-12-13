/* global module, process, URL */
function validateSignedIosCandidate(config, env) {
  const fields = [
    [
      "bundle identifier",
      config.ios?.bundleIdentifier,
      env.ORZELL_IOS_APPROVED_BUNDLE_ID,
    ],
    ["Apple team", config.ios?.appleTeamId, env.ORZELL_IOS_APPROVED_TEAM_ID],
    ["version", config.version, env.ORZELL_IOS_APPROVED_VERSION],
    [
      "build number",
      config.ios?.buildNumber,
      env.ORZELL_IOS_APPROVED_BUILD_NUMBER,
    ],
  ];
  for (const [field, resolved, approved] of fields) {
    if (!approved || resolved !== approved)
      throw new Error(
        "Signed iOS candidate " +
          field +
          " does not match the approved target.",
      );
  }

  const endpoint = env.EXPO_PUBLIC_API_URL;
  let url;
  try {
    url = new URL(endpoint);
  } catch {
    throw new Error(
      "Signed iOS candidate requires an explicit isolated HTTPS API.",
    );
  }
  const hostname = url.hostname.replace(/\.$/, "");
  const isIpv4 = /^(?:\d+\.){3}\d+$/.test(hostname);
  const isApprovedLanIp =
    isIpv4 &&
    /^(?:10\.|172\.(?:1[6-9]|2\d|3[01])\.|192\.168\.)/.test(hostname) &&
    hostname === env.ORZELL_IOS_ACCEPTANCE_LAN_IP &&
    endpoint === "https://" + hostname + ":8443";
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    endpoint !== env.ORZELL_IOS_APPROVED_API_URL ||
    !hostname.includes(".") ||
    (isIpv4 && !isApprovedLanIp) ||
    /\.(?:localhost|local|test|invalid|example)$/.test(hostname) ||
    hostname === "orzell.app" ||
    hostname === "www.orzell.app"
  )
    throw new Error(
      "Signed iOS candidate API must match the approved isolated HTTPS address.",
    );
}

// Expo merges the checked-in app.json before invoking this build-time config.
module.exports = ({ config }) => {
  if (process.env.ORZELL_SIGNED_IOS_CANDIDATE === "true")
    validateSignedIosCandidate(config, process.env);
  if (process.env.EXPO_PUBLIC_ORZELL_NATIVE_SERVICE_LINKS_ENABLED !== "true")
    return config;
  if (process.env.EXPO_PUBLIC_ORZELL_EVERYWHERE_ENABLED !== "true")
    throw new Error("Native service links require ORZELL Everywhere.");
  const origin = new URL(process.env.EXPO_PUBLIC_ORZELL_WEB_ORIGIN);
  if (
    origin.protocol !== "https:" ||
    origin.href !== origin.origin + "/" ||
    origin.port
  )
    throw new Error("Native service links require a bare HTTPS domain.");
  return {
    ...config,
    ios: {
      ...config.ios,
      associatedDomains: [
        ...(config.ios?.associatedDomains ?? []),
        "applinks:" + origin.hostname,
      ],
    },
    android: {
      ...config.android,
      intentFilters: [
        ...(config.android?.intentFilters ?? []),
        {
          action: "VIEW",
          autoVerify: true,
          category: ["BROWSABLE", "DEFAULT"],
          data: [
            {
              scheme: "https",
              host: origin.hostname,
              path: "/discover/service",
            },
          ],
        },
      ],
    },
  };
};
