// Signing material exists only in the ephemeral macOS runner.
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const cp = require("node:child_process");
process.umask(0o077);
const team = "CDL78S6U9A";
const pilotBundle = "com.orzell.app";
const acceptance = process.argv.includes("--acceptance218");
const verifyMain = process.argv.includes("--verify-main-profile");
const bundle = acceptance ? "com.orzell.app.acceptance218" : pilotBundle;
const pilotProfile = "ORZELL App Store";
const profileName = acceptance
  ? "ORZELL Acceptance 218 App Store"
  : pilotProfile;
const expectedSpki =
  "4abe470c88f67bcee2eed6f9a0610251ec0f7fdfae8632749b50a9c3b5e24e6a";
const root = path.join(process.env.RUNNER_TEMP, "orzell-signing");
fs.mkdirSync(root, { recursive: true, mode: 0o700 });
const run = (cmd, args, extra = {}) =>
  cp.execFileSync(cmd, args, { stdio: "pipe", ...extra });
const sha = (b) => crypto.createHash("sha256").update(b).digest("hex");
const mask = (value) => console.log("::add-mask::" + value);
async function main() {
  if (process.platform !== "darwin") throw new Error("Signing requires macOS.");
  if (
    verifyMain &&
    (process.argv.length !== 3 ||
      process.env.ORZELL_MAIN_PROFILE_VERIFY_ENABLED !== "true" ||
      process.env.GITHUB_REPOSITORY !== "umutbarut7-svg/Beauty-platform" ||
      process.env.GITHUB_EVENT_NAME !== "workflow_dispatch" ||
      process.env.GITHUB_REF !== "refs/heads/main" ||
      process.env.GITHUB_WORKFLOW_REF !==
        "umutbarut7-svg/Beauty-platform/.github/workflows/orzell-main-profile-verify.yml@refs/heads/main")
  )
    throw new Error(
      "Main profile verification requires the protected workflow.",
    );
  const build2 = process.env.ORZELL_REQUIRED_ACCEPTANCE_BUILD === "2";
  const acceptanceRef = build2
    ? "refs/heads/work/acceptance-218-build2"
    : "refs/heads/work/acceptance-218-ios";
  if (
    (build2 && !acceptance) ||
    (acceptance &&
      (process.env.GITHUB_REPOSITORY !== "umutbarut7-svg/Beauty-platform" ||
        process.env.GITHUB_REF !== acceptanceRef)) ||
    (build2 &&
      (process.env.GITHUB_EVENT_NAME !== "workflow_dispatch" ||
        process.env.GITHUB_ACTOR !== "umutbarut7-svg" ||
        process.env.GITHUB_RUN_ATTEMPT !== "1"))
  )
    throw new Error("Acceptance signing requires the isolated workflow.");
  const appleKey = crypto.createPrivateKey(process.env.ASC_PRIVATE_KEY.trim());
  if (
    appleKey.asymmetricKeyType !== "ec" ||
    appleKey.asymmetricKeyDetails?.namedCurve !== "prime256v1"
  )
    throw new Error("Invalid API key.");
  const keyId = process.env.ASC_KEY_ID.trim(),
    issuer = process.env.ASC_ISSUER_ID.trim();
  const enc = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const now = Math.floor(Date.now() / 1000);
  const unsigned =
    enc({ alg: "ES256", kid: keyId, typ: "JWT" }) +
    "." +
    enc({
      iss: issuer,
      iat: now - 5,
      exp: now + 600,
      aud: "appstoreconnect-v1",
    });
  const token =
    unsigned +
    "." +
    crypto
      .sign("sha256", Buffer.from(unsigned), {
        key: appleKey,
        dsaEncoding: "ieee-p1363",
      })
      .toString("base64url");
  mask(token);
  async function apple(p, data) {
    if (verifyMain && data !== undefined)
      throw new Error("Main profile verification is read-only.");
    const r = await fetch("https://api.appstoreconnect.apple.com/v1/" + p, {
      method: data === undefined ? "GET" : "POST",
      headers: {
        Authorization: "Bearer " + token,
        "Content-Type": "application/json",
      },
      body: data === undefined ? undefined : JSON.stringify({ data }),
      redirect: "error",
      signal: AbortSignal.timeout(30000),
    });
    if (!r.ok) {
      const body = await r.json().catch(() => null);
      const code = body?.errors?.[0]?.code;
      const safeCode =
        typeof code === "string" && /^[A-Z][A-Z0-9_.-]{0,79}$/.test(code)
          ? code
          : "UNKNOWN";
      throw new Error(
        "Apple read failed: HTTP " + r.status + " (" + safeCode + ")",
      );
    }
    return r.status === 204 ? undefined : r.json();
  }
  const query = (endpoint, params) =>
    endpoint + "?" + new URLSearchParams(params);
  async function acceptanceTarget() {
    const apps = await apple(
      query("apps", {
        "filter[bundleId]": bundle,
        "fields[apps]": "name,bundleId,sku",
      }),
    );
    const app = apps.data[0];
    if (
      apps.links?.next ||
      apps.data.length !== 1 ||
      app.attributes.bundleId !== bundle ||
      app.attributes.sku !== "ORZELL-ACC-218" ||
      app.attributes.name !== "ORZELL Acceptance 218"
    )
      throw new Error("Acceptance App Store Connect record does not match.");
    const appId = encodeURIComponent(app.id);
    const groups = await apple(
      query("apps/" + appId + "/betaGroups", {
        "fields[betaGroups]": "name,isInternalGroup,hasAccessToAllBuilds",
        limit: "200",
      }),
    );
    const group = groups.data[0];
    if (
      groups.links?.next ||
      groups.data.length !== 1 ||
      group.attributes.name !== "ORZELL Kabul" ||
      group.attributes.isInternalGroup !== true ||
      group.attributes.hasAccessToAllBuilds !== false
    )
      throw new Error(
        "Acceptance group must be the only group, internal and manual.",
      );
    const groupId = encodeURIComponent(group.id);
    const testers = await apple(
      query("betaGroups/" + groupId + "/betaTesters", { limit: "2" }),
    );
    if (testers.links?.next || testers.data.length !== 1)
      throw new Error("Acceptance group must have one tester.");
    console.log(
      "Verified separate acceptance app, SKU and manual internal group with one tester.",
    );
    return { appId, groupId };
  }
  if (
    acceptance &&
    (process.argv.includes("--check-target") ||
      process.argv.includes("--reserve-build") ||
      process.argv.includes("--distribute-processed"))
  ) {
    const { appId, groupId } = await acceptanceTarget();
    if (process.argv.includes("--check-target")) return;
    const version = process.env.ORZELL_ACCEPTANCE_BUILD;
    const listBuilds = () =>
      apple(
        query("builds", {
          "filter[app]": appId,
          "filter[preReleaseVersion.version]": "1.0.0",
          "fields[builds]": "version,processingState,buildAudienceType",
          ...(version ? { "filter[version]": version } : {}),
          limit: "200",
        }),
      );
    if (process.argv.includes("--reserve-build")) {
      const builds = await listBuilds();
      const versions = builds.data.map((build) => build.attributes.version);
      const number = Math.max(0, ...versions.map(Number)) + 1;
      if (
        builds.links?.next ||
        versions.some((value) => !/^[0-9]+$/.test(value)) ||
        !Number.isSafeInteger(number)
      )
        throw new Error("Unexpected acceptance build inventory.");
      if (process.env.ORZELL_REQUIRED_ACCEPTANCE_BUILD === "2" && number !== 2)
        throw new Error(
          "Build 2 is unavailable; stop without choosing another build.",
        );
      fs.appendFileSync(
        process.env.GITHUB_ENV,
        "ORZELL_ACCEPTANCE_BUILD=" + number + "\n",
      );
      console.log("Selected acceptance build " + number + ".");
      return;
    }
    if (!/^[0-9]+$/.test(version ?? ""))
      throw new Error("Missing acceptance build number.");
    if (process.env.ORZELL_REQUIRED_ACCEPTANCE_BUILD === "2" && version !== "2")
      throw new Error("Only Build 2 may be assigned to the acceptance group.");
    for (let attempt = 0; attempt < 10; attempt++) {
      const builds = await listBuilds();
      if (builds.links?.next || builds.data.length > 1)
        throw new Error("Unexpected acceptance build inventory.");
      const build = builds.data[0];
      const state = build?.attributes.processingState;
      if (state === "FAILED" || state === "INVALID")
        throw new Error("Apple could not process the acceptance build.");
      if (state === "VALID") {
        if (
          build.attributes.version !== version ||
          build.attributes.buildAudienceType !== "INTERNAL_ONLY"
        )
          throw new Error("Acceptance build is not internal only.");
        const beta = await apple(
          "builds/" + encodeURIComponent(build.id) + "/buildBetaDetail",
        );
        const status = beta.data.attributes.internalBuildState;
        if (status === "MISSING_EXPORT_COMPLIANCE") {
          console.log("ACCEPTANCE_EXPORT_COMPLIANCE_REQUIRED build=" + version);
          return;
        }
        if (["READY_FOR_BETA_TESTING", "IN_BETA_TESTING"].includes(status)) {
          const current = await acceptanceTarget();
          if (current.appId !== appId || current.groupId !== groupId)
            throw new Error("Acceptance group changed before distribution.");
          await apple("betaGroups/" + groupId + "/relationships/builds", [
            { type: "builds", id: build.id },
          ]);
          const groupBuilds = await apple(
            query("betaGroups/" + groupId + "/builds", { limit: "200" }),
          );
          if (!groupBuilds.data.some((item) => item.id === build.id))
            throw new Error(
              "Acceptance build distribution could not be confirmed.",
            );
          console.log("ACCEPTANCE_TESTFLIGHT_READY build=" + version);
          return;
        }
      }
      if (attempt < 9)
        await new Promise((resolve) => setTimeout(resolve, 30000));
    }
    console.log("ACCEPTANCE_TESTFLIGHT_PROCESSING_PENDING build=" + version);
    return;
  }
  console.log("Checking active Apple profile and certificate.");
  const profiles = await apple(
    "profiles?filter[name]=ORZELL%20App%20Store&include=bundleId,certificates&limit=20",
  );
  const candidates = profiles.data.filter(
    (p) =>
      p.attributes.name === pilotProfile &&
      p.attributes.profileType === "IOS_APP_STORE" &&
      p.attributes.profileState === "ACTIVE" &&
      Date.parse(p.attributes.expirationDate) > Date.now(),
  );
  if (candidates.length !== 1)
    throw new Error("Expected one active App Store profile.");
  let profile = candidates[0];
  const bundleRef = profiles.included.find(
    (i) =>
      i.type === "bundleIds" && i.id === profile.relationships.bundleId.data.id,
  );
  if (bundleRef?.attributes.identifier !== pilotBundle)
    throw new Error("Bundle mismatch.");
  const certRefs = new Set(
    profile.relationships.certificates.data.map((c) => c.id),
  );
  const certificates = profiles.included.filter(
    (i) =>
      i.type === "certificates" &&
      certRefs.has(i.id) &&
      Date.parse(i.attributes.expirationDate) > Date.now(),
  );
  const matched = certificates.filter((c) => {
    const x = new crypto.X509Certificate(
      Buffer.from(c.attributes.certificateContent, "base64"),
    );
    return (
      x.subject.split("\n").includes("OU=" + team) &&
      sha(x.publicKey.export({ format: "der", type: "spki" })) === expectedSpki
    );
  });
  if (matched.length !== 1)
    throw new Error("Profile certificate must match original CSR.");
  if (acceptance) {
    const ids = await apple(
      query("bundleIds", { "filter[identifier]": bundle }),
    );
    const target = ids.data[0];
    if (
      ids.links?.next ||
      ids.data.length !== 1 ||
      target.attributes.identifier !== bundle
    )
      throw new Error("Acceptance bundle ID could not be verified.");
    const capabilitiesPath =
      "bundleIds/" + encodeURIComponent(target.id) + "/bundleIdCapabilities";
    const hasAssociatedDomains = async () => {
      const capabilities = await apple(capabilitiesPath);
      if (capabilities.links?.next)
        throw new Error("Acceptance capabilities inventory is incomplete.");
      return capabilities.data.some(
        (capability) =>
          capability.attributes.capabilityType === "ASSOCIATED_DOMAINS",
      );
    };
    let associatedDomains = await hasAssociatedDomains();
    if (
      !associatedDomains &&
      process.env.ORZELL_REQUIRED_ACCEPTANCE_BUILD !== "2" &&
      process.argv.includes("--check-service-link-profile")
    ) {
      await apple("bundleIdCapabilities", {
        type: "bundleIdCapabilities",
        attributes: { capabilityType: "ASSOCIATED_DOMAINS" },
        relationships: {
          bundleId: { data: { type: "bundleIds", id: target.id } },
        },
      });
      associatedDomains = await hasAssociatedDomains();
    }
    if (!associatedDomains)
      throw new Error(
        "Associated Domains must be enabled on the acceptance App ID.",
      );
    const profiles = await apple(
      query("profiles", {
        "filter[name]": profileName,
        "filter[profileState]": "ACTIVE",
        "filter[profileType]": "IOS_APP_STORE",
        limit: "20",
      }),
    );
    if (profiles.links?.next || profiles.data.length > 1)
      throw new Error("Unexpected acceptance profile inventory.");
    profile = profiles.data[0];
    if (!profile) {
      if (
        process.env.ORZELL_REQUIRED_ACCEPTANCE_BUILD === "2" ||
        !process.argv.includes("--check-service-link-profile")
      )
        throw new Error("Acceptance profile must be verified before signing.");
      profile = (
        await apple("profiles", {
          type: "profiles",
          attributes: { name: profileName, profileType: "IOS_APP_STORE" },
          relationships: {
            bundleId: { data: { type: "bundleIds", id: target.id } },
            certificates: {
              data: [{ type: "certificates", id: matched[0].id }],
            },
          },
        })
      ).data;
    }
  }
  const certDer = Buffer.from(
    matched[0].attributes.certificateContent,
    "base64",
  );
  const cert = new crypto.X509Certificate(certDer);
  const profilePath = path.join(root, "distribution.mobileprovision");
  fs.writeFileSync(
    profilePath,
    Buffer.from(profile.attributes.profileContent, "base64"),
    { mode: 0o600 },
  );
  const plist = run("security", ["cms", "-D", "-i", profilePath]);
  const validation = String.raw`import sys,plistlib,datetime,json
p=plistlib.loads(sys.stdin.buffer.read())
name, team, bundle = sys.argv[1:]
assert p["Name"]==name
assert p["TeamIdentifier"]==["CDL78S6U9A"]
assert p["Entitlements"]["application-identifier"]==team+"."+bundle
assert p["Entitlements"].get("get-task-allow") is False
assert not p.get("ProvisionedDevices") and not p.get("ProvisionsAllDevices")
assert p["ExpirationDate"]>datetime.datetime.now(datetime.timezone.utc).replace(tzinfo=None)
print(json.dumps({"hasAssociatedDomains":bool(p["Entitlements"].get("com.apple.developer.associated-domains")),"uuid":p["UUID"],"certificates":[__import__("base64").b64encode(c).decode() for c in p["DeveloperCertificates"]]}))
`;
  const decoded = JSON.parse(
    run("python3", ["-c", validation, profileName, team, bundle], {
      input: plist,
    }).toString(),
  );
  if (
    !decoded.certificates.some((c) => Buffer.from(c, "base64").equals(certDer))
  )
    throw new Error("Embedded profile certificate mismatch.");
  if (!/^[A-Fa-f0-9-]{36}$/.test(decoded.uuid))
    throw new Error("Invalid profile UUID.");

  if (process.argv.includes("--check-service-link-profile")) {
    if (!decoded.hasAssociatedDomains) {
      console.error(
        "::error::The selected App Store profile lacks the Associated Domains entitlement.",
      );
      throw new Error("Associated Domains profile required.");
    }
    console.log("Active distribution profile includes Associated Domains.");
    return;
  }

  // Recover only the explicitly approved encrypted backup, pinned by artifact ID and digest.
  console.log("Retrieving the pinned encrypted signing backup.");
  const artifactUrl =
    "https://api.github.com/repos/umutbarut7-svg/Beauty-platform/actions/artifacts/12567174637/zip";
  const response = await fetch(artifactUrl, {
    headers: {
      Authorization: "Bearer " + process.env.GH_TOKEN,
      Accept: "application/vnd.github+json",
    },
    redirect: "manual",
    signal: AbortSignal.timeout(30000),
  });
  if (response.status !== 302)
    throw new Error(
      "Encrypted backup download redirect unavailable: " + response.status,
    );
  const location = response.headers.get("location");
  const target = new URL(location);
  if (
    target.protocol !== "https:" ||
    !(
      target.hostname.endsWith(".blob.core.windows.net") ||
      target.hostname.endsWith(".githubusercontent.com") ||
      target.hostname.endsWith(".github.com")
    )
  )
    throw new Error("Unexpected artifact host.");
  const download = await fetch(location, {
    redirect: "error",
    signal: AbortSignal.timeout(30000),
  });
  if (!download.ok) throw new Error("Encrypted backup download failed.");
  const zip = Buffer.from(await download.arrayBuffer());
  if (
    sha(zip) !==
    "0420312f2e3af69438f6a7f3a6e80598608f13150600d3b26e4815ef32fa393d"
  )
    throw new Error("Encrypted backup digest mismatch.");
  const zipPath = path.join(root, "backup.zip");
  fs.writeFileSync(zipPath, zip);
  const manifest = JSON.parse(
    run("unzip", [
      "-p",
      zipPath,
      "ORZELL-distribution-key.encrypted.json",
    ]).toString(),
  );
  if (
    manifest.version !== 1 ||
    manifest.bundleId !== pilotBundle ||
    manifest.teamId !== team ||
    manifest.publicKeySha256 !== expectedSpki ||
    manifest.info !== "ORZELL distribution key backup v1" ||
    manifest.aad !== pilotBundle + "|" + team + "|v1"
  )
    throw new Error("Backup metadata mismatch.");
  console.log("Encrypted backup digest verified; recovering the matching key.");
  const material = appleKey.export({ format: "der", type: "pkcs8" });
  const aes = Buffer.from(
    crypto.hkdfSync(
      "sha256",
      material,
      Buffer.from(manifest.salt, "base64"),
      manifest.info,
      32,
    ),
  );
  const decipher = crypto.createDecipheriv(
    "aes-256-gcm",
    aes,
    Buffer.from(manifest.iv, "base64"),
  );
  decipher.setAAD(Buffer.from(manifest.aad));
  decipher.setAuthTag(Buffer.from(manifest.tag, "base64"));
  const privatePem = Buffer.concat([
    decipher.update(Buffer.from(manifest.ciphertext, "base64")),
    decipher.final(),
  ]);
  const distributionKey = crypto.createPrivateKey(privatePem);
  if (
    sha(
      crypto
        .createPublicKey(distributionKey)
        .export({ format: "der", type: "spki" }),
    ) !== expectedSpki ||
    !cert.checkPrivateKey(distributionKey)
  )
    throw new Error("Recovered key does not match certificate.");
  if (verifyMain || process.argv.includes("--verify-existing-signing")) {
    try {
      if (
        !verifyMain &&
        (!acceptance ||
          process.env.ORZELL_REQUIRED_ACCEPTANCE_BUILD !== "2" ||
          !decoded.hasAssociatedDomains)
      )
        throw new Error("Build 2 acceptance signing profile required.");
      const challenge = crypto.randomBytes(32);
      const signature = crypto.sign("sha256", challenge, distributionKey);
      if (!crypto.verify("sha256", challenge, cert.publicKey, signature))
        throw new Error("Distribution key challenge failed.");
      console.log(
        verifyMain
          ? "PASS: existing certificate, private key and com.orzell.app profile match."
          : "PASS: existing certificate, private key and acceptance profile match.",
      );
      return;
    } finally {
      privatePem.fill(0);
      aes.fill(0);
      material.fill(0);
    }
  }
  const keyPath = path.join(root, "distribution.key"),
    certPath = path.join(root, "distribution.cer"),
    p12 = path.join(root, "distribution.p12");
  fs.writeFileSync(keyPath, privatePem, { mode: 0o600 });
  fs.writeFileSync(certPath, certDer);
  const pass = crypto.randomBytes(32).toString("hex"),
    keychainPass = crypto.randomBytes(32).toString("hex");
  mask(pass);
  mask(keychainPass);
  const keychain = path.join(root, "signing.keychain-db");
  run(
    "openssl",
    [
      "pkcs12",
      "-export",
      "-inkey",
      keyPath,
      "-in",
      certPath,
      "-out",
      p12,
      "-passout",
      "env:ORZELL_P12_PASSWORD",
    ],
    { env: { ...process.env, ORZELL_P12_PASSWORD: pass } },
  );
  console.log("Preparing ephemeral signing keychain.");
  const oldList =
    run("security", ["list-keychains", "-d", "user"])
      .toString()
      .match(/"([^"]+)"/g)
      ?.map((s) => s.slice(1, -1)) ?? [];
  fs.writeFileSync(
    path.join(root, "old-keychains.json"),
    JSON.stringify(oldList),
  );
  run("security", ["create-keychain", "-p", keychainPass, keychain]);
  run("security", ["set-keychain-settings", "-lut", "7200", keychain]);
  run("security", ["unlock-keychain", "-p", keychainPass, keychain]);
  run("security", [
    "import",
    p12,
    "-P",
    pass,
    "-A",
    "-t",
    "cert",
    "-f",
    "pkcs12",
    "-k",
    keychain,
  ]);
  run("security", [
    "set-key-partition-list",
    "-S",
    "apple-tool:,apple:,codesign:",
    "-s",
    "-k",
    keychainPass,
    keychain,
  ]);
  run("security", ["list-keychains", "-d", "user", "-s", keychain, ...oldList]);
  const identities = run("security", [
    "find-identity",
    "-v",
    "-p",
    "codesigning",
    keychain,
  ]).toString();
  const certSha1 = crypto
    .createHash("sha1")
    .update(certDer)
    .digest("hex")
    .toUpperCase();
  if (!identities.includes(certSha1))
    throw new Error("Distribution identity is not valid in signing keychain.");
  const destDir = path.join(
    process.env.HOME,
    "Library/Developer/Xcode/UserData/Provisioning Profiles",
  );
  fs.mkdirSync(destDir, { recursive: true });
  const installed = path.join(destDir, decoded.uuid + ".mobileprovision");
  fs.copyFileSync(profilePath, installed);
  fs.writeFileSync(path.join(root, "installed-profile.txt"), installed);
  const exportOptions = {
    method: "app-store-connect",
    destination: "export",
    teamID: team,
    signingStyle: "manual",
    signingCertificate: certSha1,
    provisioningProfiles: { [bundle]: profile.attributes.name },
    manageAppVersionAndBuildNumber: false,
    uploadSymbols: true,
  };
  run(
    "python3",
    [
      "-c",
      "import sys,json,plistlib; plistlib.dump(json.loads(sys.stdin.read()),open(sys.argv[1],'wb'))",
      path.join(root, "ExportOptions.plist"),
    ],
    { input: JSON.stringify(exportOptions) },
  );
  fs.appendFileSync(
    process.env.GITHUB_ENV,
    "ORZELL_PROFILE_NAME=" +
      profileName +
      "\nORZELL_CERT_SHA1=" +
      certSha1 +
      "\nORZELL_KEYCHAIN=" +
      keychain +
      "\n",
  );
  fs.appendFileSync(
    process.env.GITHUB_STEP_SUMMARY,
    "## Signing verified\n\nOriginal encrypted key recovered on temporary runner; public key matches certificate and App Store profile. Bundle and team entitlements verified. No private material published.\n",
  );
  console.log(
    "Distribution identity imported; profile and original signing key verified.",
  );
  for (const name of [
    "distribution.key",
    "distribution.p12",
    "distribution.cer",
    "backup.zip",
  ])
    fs.rmSync(path.join(root, name), { force: true });
  privatePem.fill(0);
  aes.fill(0);
  material.fill(0);
}
main().catch((error) => {
  const known = [
    "Expected one active App Store profile.",
    "Bundle mismatch.",
    "Profile certificate must match original CSR.",
    "Embedded profile certificate mismatch.",
    "Invalid profile UUID.",
    "Associated Domains profile required.",
    "Acceptance signing requires the isolated workflow.",
    "Acceptance App Store Connect record does not match.",
    "Acceptance group must be the only group, internal and manual.",
    "Acceptance group must have one tester.",
    "Unexpected acceptance build inventory.",
    "Missing acceptance build number.",
    "Apple could not process the acceptance build.",
    "Acceptance build is not internal only.",
    "Acceptance group changed before distribution.",
    "Acceptance build distribution could not be confirmed.",
    "Acceptance bundle ID could not be verified.",
    "Acceptance capabilities inventory is incomplete.",
    "Associated Domains must be enabled on the acceptance App ID.",
    "Unexpected acceptance profile inventory.",
    "Acceptance profile must be verified before signing.",
  ];
  if (
    known.includes(error.message) ||
    /^Apple read failed: HTTP [1-5][0-9]{2} \([A-Z][A-Z0-9_.-]{0,79}\)$/.test(
      error.message,
    )
  )
    console.error("::error::" + error.message);
  console.error(
    "::error::Signing preparation failed. Private material was not logged.",
  );
  process.exitCode = 1;
});
