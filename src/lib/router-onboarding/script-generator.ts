import { createHash } from "node:crypto";

export const ROUTEROS_MINIMUM_SUPPORTED = "7.18";
export const ROUTEROS_SECURITY_BASELINE = "7.24.3";
export const ROUTEROS_ADVISORY_REVIEWED_AT = "2026-10-21";

export type PreflightIssue = { severity: "BLOCKER" | "WARNING" | "INFO"; code: string; message: string };

export type RouterOnboardingScriptInput = {
  onboardingId: string;
  tenantSlug: string;
  routerName: string;
  model?: string;
  routerOsVersion: string;
  managementAddress: string;
  authorizedSourceCidr: string;
  discoveryUsername: string;
  discoveryPassword: string;
  provisioningUsername: string;
  provisioningPassword: string;
};

export type RouterOnboardingScriptResult = {
  script: string;
  checksum: string;
  blocked: boolean;
  issues: PreflightIssue[];
  preview: Array<{ area: string; action: string; risk: "LOW" | "MEDIUM"; detail: string }>;
  recoveryInstructions: string;
};

export function generateRouterOnboardingScript(input: RouterOnboardingScriptInput): RouterOnboardingScriptResult {
  validateSafeValue(input.tenantSlug, "tenant slug", /^[a-z0-9-]{2,64}$/);
  validateSafeValue(input.discoveryUsername, "discovery username", /^[a-zA-Z0-9_.-]{3,64}$/);
  validateSafeValue(input.provisioningUsername, "provisioning username", /^[a-zA-Z0-9_.-]{3,64}$/);
  validateSafeValue(input.managementAddress, "management address", /^[a-zA-Z0-9.:-]{2,255}$/);
  validateSafeValue(input.authorizedSourceCidr, "authorized source CIDR", /^[0-9a-fA-F.:/]{3,64}$/);
  validateSafeValue(input.discoveryPassword, "discovery password", /^[a-zA-Z0-9_-]{24,128}$/);
  validateSafeValue(input.provisioningPassword, "provisioning password", /^[a-zA-Z0-9_-]{24,128}$/);

  const issues = firmwarePreflight(input.routerOsVersion);
  if (input.model && input.model !== "L22UGS-5HaxD2HaxD-15S") {
    issues.push({ severity: "WARNING", code: "UNVALIDATED_MODEL", message: `The script is vendor-compatible, but hardware model ${input.model} has not been validated in the Bonny pilot.` });
  }
  const blocked = issues.some((issue) => issue.severity === "BLOCKER");
  const suffix = createHash("sha256").update(input.onboardingId).digest("hex").slice(0, 10);
  const discoveryGroup = `jaytech-discovery-${suffix}`;
  const provisioningGroup = `jaytech-provision-${suffix}`;
  const certificateAuthority = `jaytech-ca-${suffix}`;
  const serverCertificate = `jaytech-rest-${suffix}`;
  const subjectAltName = input.managementAddress.includes(":") || /^\d+\.\d+\.\d+\.\d+$/.test(input.managementAddress)
    ? `IP:${input.managementAddress}`
    : `DNS:${input.managementAddress}`;
  const marker = `jaytech:onboarding=${input.onboardingId};tenant=${input.tenantSlug}`;

  const script = [
    "# JayTech ISP Manager - reviewed RouterOS onboarding bootstrap",
    `# ${marker}`,
    `# Security baseline ${ROUTEROS_SECURITY_BASELINE}; advisory review ${ROUTEROS_ADVISORY_REVIEWED_AT}`,
    ":do {",
    `  :local discoveryGroup \"${discoveryGroup}\";`,
    `  :local provisioningGroup \"${provisioningGroup}\";`,
    `  :local discoveryUser \"${input.discoveryUsername}\";`,
    `  :local provisioningUser \"${input.provisioningUsername}\";`,
    `  :local allowedSource \"${input.authorizedSourceCidr}\";`,
    `  :local marker \"${marker}\";`,
    "",
    "  # Idempotent least-privilege groups. WinBox users and policies are not modified.",
    `  :if ([:len [/user group find where name=$discoveryGroup]] = 0) do={ /user group add name=$discoveryGroup policy=read,api,rest-api comment=$marker } else={ /user group set [find where name=$discoveryGroup] policy=read,api,rest-api comment=$marker };`,
    `  :if ([:len [/user group find where name=$provisioningGroup]] = 0) do={ /user group add name=$provisioningGroup policy=read,write,policy,test,sensitive,api,rest-api comment=$marker } else={ /user group set [find where name=$provisioningGroup] policy=read,write,policy,test,sensitive,api,rest-api comment=$marker };`,
    `  :if ([:len [/user find where name=$discoveryUser]] = 0) do={ /user add name=$discoveryUser group=$discoveryGroup password=\"${input.discoveryPassword}\" address=$allowedSource comment=$marker } else={ /user set [find where name=$discoveryUser] group=$discoveryGroup password=\"${input.discoveryPassword}\" address=$allowedSource comment=$marker disabled=no };`,
    `  :if ([:len [/user find where name=$provisioningUser]] = 0) do={ /user add name=$provisioningUser group=$provisioningGroup password=\"${input.provisioningPassword}\" address=$allowedSource comment=$marker } else={ /user set [find where name=$provisioningUser] group=$provisioningGroup password=\"${input.provisioningPassword}\" address=$allowedSource comment=$marker disabled=no };`,
    "",
    "  # Dedicated private CA and HTTPS server certificate. Import the exported CA into the connector trust store.",
    `  :if ([:len [/certificate find where name=\"${certificateAuthority}\"]] = 0) do={ /certificate add name=\"${certificateAuthority}\" common-name=\"JayTech ${input.tenantSlug} Router CA\" key-usage=key-cert-sign,crl-sign days-valid=3650; /certificate sign \"${certificateAuthority}\" name=\"${certificateAuthority}\"; :delay 3s; /certificate set [find where name=\"${certificateAuthority}\"] trusted=yes };`,
    `  :if ([:len [/certificate find where name=\"${serverCertificate}\"]] = 0) do={ /certificate add name=\"${serverCertificate}\" common-name=\"${input.managementAddress}\" subject-alt-name=\"${subjectAltName}\" key-usage=tls-server days-valid=825; /certificate sign \"${serverCertificate}\" ca=\"${certificateAuthority}\" name=\"${serverCertificate}\"; :delay 3s };`,
    `  /certificate export-certificate [find where name=\"${certificateAuthority}\"] type=pem file-name=\"${certificateAuthority}\";`,
    "",
    "  # REST is HTTPS-only and source-restricted. WAN, bridge, radio, DHCP, NAT, HotSpot and WinBox are untouched.",
    "  /ip service set [find where name=www] disabled=yes;",
    `  /ip service set [find where name=www-ssl] disabled=no certificate=\"${serverCertificate}\" available-from=$allowedSource tls-version=only-1.2;`,
    `  :log info \"JayTech onboarding bootstrap complete: ${input.onboardingId}\";`,
    `} on-error={ :log error (\"JayTech onboarding failed: \" . $message); :error $message }`,
    "",
  ].join("\n");

  const preview: RouterOnboardingScriptResult["preview"] = [
    { area: "RouterOS users", action: "Create or reconcile two unique service accounts", risk: "LOW", detail: "Discovery receives read, api and rest-api. Provisioning receives only the additional write and test policies required by approved jobs." },
    { area: "TLS certificates", action: "Create a dedicated private CA and server certificate when absent", risk: "LOW", detail: `The server certificate SAN is ${subjectAltName}. Its public CA certificate is exported for the connector trust store.` },
    { area: "IP services", action: "Disable plaintext WebFig/REST and source-restrict www-ssl", risk: "MEDIUM", detail: `HTTPS REST is limited to ${input.authorizedSourceCidr}; existing WinBox access is not changed.` },
    { area: "Network configuration", action: "No initial changes", risk: "LOW", detail: "Bridges, Ethernet, Wi-Fi, DHCP, WAN, NAT, firewall, HotSpot and PPPoE configuration are intentionally preserved." },
  ];

  return {
    script,
    checksum: createHash("sha256").update(script).digest("hex"),
    blocked,
    issues,
    preview,
    recoveryInstructions: "If the connector cannot verify HTTPS, keep WinBox open, confirm the management address still responds, verify www-ssl is restricted to the connector CIDR, export the generated CA certificate again, and import that CA into JayTech. To undo bootstrap access, disable the two JayTech service users and www-ssl; do not remove the certificate until connectivity evidence is captured.",
  };
}

export function firmwarePreflight(version: string): PreflightIssue[] {
  const parsed = parseVersion(version);
  if (!parsed) return [{ severity: "BLOCKER", code: "VERSION_UNKNOWN", message: "Enter the exact RouterOS version before generating a script." }];
  if (compareVersions(parsed, parseVersion(ROUTEROS_MINIMUM_SUPPORTED)!) < 0) return [{ severity: "BLOCKER", code: "VERSION_UNSUPPORTED", message: `RouterOS ${version} is below the adapter minimum ${ROUTEROS_MINIMUM_SUPPORTED}.` }];
  if (compareVersions(parsed, parseVersion(ROUTEROS_SECURITY_BASELINE)!) < 0) return [{ severity: "BLOCKER", code: "SECURITY_UPDATE_REQUIRED", message: `RouterOS ${version} is below the reviewed security baseline ${ROUTEROS_SECURITY_BASELINE}. Upgrade before enabling HTTPS REST.` }];
  return [{ severity: "INFO", code: "VERSION_ACCEPTED", message: `RouterOS ${version} meets the ${ROUTEROS_SECURITY_BASELINE} security baseline reviewed ${ROUTEROS_ADVISORY_REVIEWED_AT}.` }];
}

function parseVersion(value: string) {
  const match = value.trim().match(/^(\d+)\.(\d+)(?:\.(\d+))?/);
  return match ? [Number(match[1]), Number(match[2]), Number(match[3] ?? 0)] as const : null;
}

function compareVersions(left: readonly number[], right: readonly number[]) {
  for (let index = 0; index < Math.max(left.length, right.length); index += 1) {
    const difference = (left[index] ?? 0) - (right[index] ?? 0);
    if (difference) return difference;
  }
  return 0;
}

function validateSafeValue(value: string, label: string, pattern: RegExp) {
  if (!pattern.test(value)) throw new Error(`Invalid ${label}`);
}
