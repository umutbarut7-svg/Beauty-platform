/* global module, process, URL */
function validateProductionApi(env, endpoint) {
  const host = env.ORZELL_IOS_APPROVED_PRODUCTION_HOST;
  const dns = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)*orzell\.app$/;
  if (
    !dns.test(host) ||
    env.ORZELL_IOS_ACCEPTANCE_LAN_IP !== undefined ||
    endpoint !== "https://" + host + "/api" ||
    endpoint !== env.ORZELL_IOS_APPROVED_API_URL
  )
    throw new Error(
      "Signed iOS production API must match the approved ORZELL web host and /api path.",
    );
}

function validateIosCandidate(config, env, label) {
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
        label + " " + field + " does not match the approved target.",
      );
  }

  const endpoint = env.EXPO_PUBLIC_API_URL;
  if (env.ORZELL_IOS_APPROVED_PRODUCTION_HOST !== undefined) {
    validateProductionApi(env, endpoint);
    return endpoint;
  }
  let url;
  try {
    url = new URL(endpoint);
  } catch {
    throw new Error(label + " requires an explicit isolated HTTPS API.");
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
      label + " API must match the approved isolated HTTPS address.",
    );
  return endpoint;
}

// Expo merges the checked-in app.json before invoking this build-time config.
module.exports = ({ config }) => {
  const signedCandidate = process.env.ORZELL_SIGNED_IOS_CANDIDATE === "true";
  const unsignedCandidate =
    process.env.ORZELL_UNSIGNED_IOS_CANDIDATE === "true";
  if (signedCandidate && unsignedCandidate)
    throw new Error("Signed and unsigned iOS candidate modes are exclusive.");
  if (
    process.env.ORZELL_IOS_APPROVED_PRODUCTION_HOST !== undefined &&
    !signedCandidate
  )
    throw new Error(
      "Production API binding requires signed iOS candidate checks.",
    );
  if (signedCandidate || unsignedCandidate) {
    const label = signedCandidate
      ? "Signed iOS candidate"
      : "Unsigned iOS candidate";
    const endpoint = validateIosCandidate(config, process.env, label);
    const sourceSha = process.env.ORZELL_IOS_APPROVED_SOURCE_SHA;
    if (!/^[0-9a-f]{40}$/.test(sourceSha))
      throw new Error(label + " requires the full approved source SHA.");
    config = {
      ...config,
      ios: {
        ...config.ios,
        infoPlist: {
          ...config.ios?.infoPlist,
          ...(signedCandidate
            ? {
                ORZELLApprovedSourceSHA: sourceSha,
                ORZELLApprovedAPIURL: endpoint,
              }
            : {
                ORZELLUnsignedCandidateSourceSHA: sourceSha,
                ORZELLUnsignedCandidateAPIURL: endpoint,
              }),
        },
      },
    };
  }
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
  if (
    (signedCandidate || unsignedCandidate) &&
    origin.origin !== process.env.ORZELL_IOS_APPROVED_WEB_ORIGIN
  )
    throw new Error(
      "Native service links must match the approved HTTPS origin.",
    );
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
