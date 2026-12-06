import { createHash } from "node:crypto";
import { z } from "zod";
import { createHotspotPortalContextSignature } from "@/lib/hotspot-context";

export const portalConfigSchema = z.object({
  ispName: z.string().trim().min(2).max(120),
  templateName: z.string().trim().min(2).max(120),
  primaryColor: z.string().regex(/^#[0-9a-f]{6}$/i),
  secondaryColor: z.string().regex(/^#[0-9a-f]{6}$/i),
  welcomeHeading: z.string().trim().min(2).max(160),
  welcomeText: z.string().trim().max(500),
  supportPhone: z.string().trim().max(80),
  supportEmail: z.string().trim().email().or(z.literal("")),
  termsUrl: z.string().url().or(z.literal("")),
  privacyUrl: z.string().url().or(z.literal("")),
  trialEnabled: z.boolean(),
  logoDataUrl: z.string().max(1_500_000).optional().default(""),
  backgroundDataUrl: z.string().max(3_000_000).optional().default(""),
});

export type PortalConfig = z.infer<typeof portalConfigSchema>;
export type PortalPackage = {
  id: string;
  name: string;
  priceKobo: number;
  durationValue?: number;
  durationUnit?: string;
  validityDays?: number;
  downloadKbps?: number;
  uploadKbps?: number;
  dataBytes?: number;
  simultaneousDevices?: number;
};
export type RouterOsPortalFiles = Record<"login.html" | "status.html" | "logout.html" | "alogin.html" | "error.html" | "api.json", string>;

export const defaultPortalConfig: PortalConfig = {
  ispName: "JayTech Internet",
  templateName: "Bonny Pilot Portal",
  primaryColor: "#0d6efd",
  secondaryColor: "#102a43",
  welcomeHeading: "Welcome to JayTech Internet",
  welcomeText: "Connect securely, choose a package and get online.",
  supportPhone: "+2348012345678",
  supportEmail: "support@jaytech.local",
  termsUrl: "",
  privacyUrl: "",
  trialEnabled: true,
  logoDataUrl: "",
  backgroundDataUrl: "",
};

export function generateRouterOsPortalFiles(config: PortalConfig, publicOrigin: string, plans: PortalPackage[] = [], runtime?: { routerId: string }): RouterOsPortalFiles {
  const c = portalConfigSchema.parse(config);
  const origin = new URL(publicOrigin).origin;
  const packagePurchasePath = "/packages?source=trial";
  const packagePurchaseUrl = runtime ? hotspotContextUrl(origin, runtime.routerId, packagePurchasePath) : `${origin}${packagePurchasePath}`;
  const brand = escapeHtml(c.ispName);
  const support = [c.supportPhone, c.supportEmail].filter(Boolean).map(escapeHtml).join(" · ");
  const styles = `:root{--primary:${c.primaryColor};--secondary:${c.secondaryColor}}*{box-sizing:border-box}body{margin:0;min-height:100vh;font-family:Arial,sans-serif;background:linear-gradient(135deg,var(--secondary),#06121f);color:#132238;display:grid;place-items:center;padding:18px${c.backgroundDataUrl ? `;background-image:linear-gradient(rgba(6,18,31,.76),rgba(6,18,31,.88)),url('${escapeCssUrl(c.backgroundDataUrl)}');background-size:cover;background-position:center` : ""}}.card{width:min(680px,100%);background:#fff;border-radius:18px;padding:28px;box-shadow:0 24px 70px rgba(0,0,0,.28)}.login{max-width:440px;margin:0 auto}.logo{max-width:150px;max-height:70px;margin:0 auto 14px;display:block}h1{font-size:1.55rem;margin:0 0 8px;text-align:center;color:var(--secondary)}p{line-height:1.5}.muted{color:#60758a;text-align:center}.error{background:#fff0f0;color:#a21b1b;border:1px solid #ffd0d0;padding:10px;border-radius:8px;margin:12px 0}label{font-weight:700;font-size:.9rem;display:block;margin:13px 0 6px}input{width:100%;padding:12px;border:1px solid #cbd5df;border-radius:9px}.btn{display:block;width:100%;padding:12px;border:0;border-radius:9px;text-align:center;text-decoration:none;font-weight:700;margin-top:14px}.primary{background:var(--primary);color:#fff}.outline{border:1px solid var(--primary);color:var(--primary);background:#fff}.packages{margin-top:22px}.packages h2{text-align:center;font-size:1.15rem;color:var(--secondary)}.package-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:12px}.package{border:1px solid #dce5ec;border-radius:12px;padding:15px;background:#f8fbfd;text-align:center}.package-name{font-weight:700;color:var(--secondary)}.package-price{font-size:1.25rem;font-weight:800;margin-top:8px}.package-features{color:#425b70;font-size:.78rem;list-style:disc;margin:10px 0 0;padding-left:20px;text-align:left}.package-features li{margin:4px 0}.package .btn{margin-top:10px}.empty-packages{text-align:center;color:#60758a;background:#f4f8fb;border-radius:10px;padding:13px}.links{text-align:center;font-size:.82rem;margin-top:16px}.links a{color:var(--primary);margin:0 5px}.support{text-align:center;font-size:.82rem;color:#60758a;margin-top:18px}`;
  const logo = c.logoDataUrl ? `<img class="logo" src="${escapeAttribute(c.logoDataUrl)}" alt="${brand} logo">` : `<h1>${brand}</h1>`;
  const links = `${c.termsUrl ? `<a href="${escapeAttribute(c.termsUrl)}">Terms</a>` : ""}${c.privacyUrl ? `<a href="${escapeAttribute(c.privacyUrl)}">Privacy</a>` : ""}`;
  const shell = (title: string, content: string) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(title)} · ${brand}</title><style>${styles}</style></head><body><main class="card">${logo}${content}${links ? `<div class="links">${links}</div>` : ""}<div class="support">${support}</div></main></body></html>`;
  const staticPackages = plans.length
    ? plans.map((plan) => { const next = `/checkout/${encodeURIComponent(plan.id)}`; const href = runtime ? hotspotContextUrl(origin, runtime.routerId, next) : `${origin}${next}`; const features = portalPackageFeatures(plan); return `<div class="package"><div class="package-name">${escapeHtml(plan.name)}</div><div class="package-price">${formatNaira(plan.priceKobo)}</div>${features.length ? `<ul class="package-features">${features.map((feature) => `<li>${escapeHtml(feature)}</li>`).join("")}</ul>` : ""}<a class="btn primary" href="${escapeAttribute(href)}">Buy now</a></div>`; }).join("")
    : `<div class="empty-packages">No packages are currently available.</div>`;
  const packageMarkup = `<div class="packages"><h2>Available Packages</h2><div id="package-grid" class="package-grid">${staticPackages}</div></div>`;
  // RouterOS serves these files statically. Once this version is deployed, the
  // public feed refreshes the cards in place so publishing, repricing or
  // unpublishing a plan does not require another router template deployment.
  // The generated cards above remain available as an offline fallback.
  const livePackageScript = runtime ? livePortalPackageScript(origin, runtime.routerId) : "";
  const chapHelper = `$(if chap-id)<form name="sendin" action="$(link-login-only)" method="post"><input type="hidden" name="username"><input type="hidden" name="password"><input type="hidden" name="dst" value="$(link-orig)"><input type="hidden" name="popup" value="true"></form><script src="md5.js"></script><script>function doLogin(){document.sendin.username.value=document.login.username.value;document.sendin.password.value=hexMD5('$(chap-id)'+document.login.password.value+'$(chap-challenge)');document.sendin.submit();return false}</script>$(endif)`;
  const encodedTrialDestination = encodeRouterOsDestination(packagePurchaseUrl);
  const accountUrl = runtime ? hotspotContextUrl(origin, runtime.routerId, "/account") : `${origin}/account`;
  const login = shell(c.welcomeHeading, `<div class="login"><h1>${escapeHtml(c.welcomeHeading)}</h1><p class="muted">${escapeHtml(c.welcomeText)}</p>$(if error)<div class="error">$(error)</div>$(endif)${chapHelper}<form name="login" action="$(link-login-only)" method="post" $(if chap-id)onsubmit="return doLogin()"$(endif)><input type="hidden" name="dst" value="$(link-orig)"><input type="hidden" name="popup" value="true"><label for="username">Username</label><input id="username" name="username" value="$(username)" autocomplete="username" required><label for="password">Password</label><input id="password" name="password" type="password" autocomplete="current-password" required><button class="btn primary" type="submit">Connect</button></form>${c.trialEnabled ? `$(if trial == 'yes')<a class="btn outline" href="$(link-login-only)?dst=${encodedTrialDestination}&username=T-$(mac-esc)">Start Free Trial</a>$(endif)` : ""}</div>${packageMarkup}${livePackageScript}`);
  const status = shell("Connection status", `<h1>You are connected</h1><p class="muted">Signed in as <strong>$(username)</strong></p><div class="packages"><p>IP address: $(ip)</p><p>Session: $(uptime)</p>$(if session-time-left)<p>Time remaining: <strong>$(session-time-left)</strong></p>$(endif)<p>Downloaded: $(bytes-out-nice)</p><p>Uploaded: $(bytes-in-nice)</p>$(if remain-bytes-total)<p>Remaining: $(remain-bytes-total-nice)</p>$(endif)</div><a class="btn primary" href="${escapeAttribute(accountUrl)}">Use or view a purchased voucher</a><a class="btn outline" href="$(link-logout)">Disconnect</a>`);
  const logout = shell("Signed out", `<h1>You are signed out</h1><p class="muted">Your HotSpot session has ended.</p><a class="btn primary" href="$(link-login)">Sign in again</a><a class="btn outline" href="${origin}/account">Manage subscription</a>`);
  const alogin = `<!doctype html><html><head><meta http-equiv="refresh" content="1; url=$(link-redirect)"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Connected</title></head><body><p>Login successful. <a href="$(link-redirect)">Continue</a></p></body></html>`;
  const error = shell("Login error", `<h1>Unable to connect</h1><div class="error">$(error)</div><a class="btn primary" href="$(link-login)">Return to login</a>`);
  return {
    "login.html": login,
    "status.html": status,
    "logout.html": logout,
    "alogin.html": alogin,
    "error.html": error,
    "api.json": `{\n  "captive": $(if logged-in == 'yes')false$(else)true$(endif),\n  "user-portal-url": "$(link-login-only)",\n  "venue-info-url": "${origin}/",\n  "can-extend-session": true\n}`,
  };
}

export function validateRouterOsPortalFiles(files: RouterOsPortalFiles) {
  const requirements: Record<keyof RouterOsPortalFiles, string[]> = {
    "login.html": ["$(link-login-only)", "$(username)", "$(error)", "$(chap-id)", "$(chap-challenge)", "md5.js", "hexMD5"],
    "status.html": ["$(username)", "$(uptime)", "$(link-logout)"],
    "logout.html": ["$(link-login)"],
    "alogin.html": ["$(link-redirect)"],
    "error.html": ["$(error)", "$(link-login)"],
    "api.json": ["\"captive\"", "$(if logged-in == 'yes')", "\"user-portal-url\"", "$(link-login-only)"],
  };
  const missing = Object.entries(requirements).flatMap(([file, variables]) => variables.filter((variable) => !files[file as keyof RouterOsPortalFiles].includes(variable)).map((variable) => `${file}: ${variable}`));
  return { valid: missing.length === 0, missing, files: Object.keys(files), checkedAt: new Date().toISOString() };
}

export function portalFilesChecksum(files: RouterOsPortalFiles) {
  return createHash("sha256").update(JSON.stringify(files)).digest("hex");
}

function escapeHtml(value: string) { return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;"); }
function escapeAttribute(value: string) { return escapeHtml(value); }
function escapeCssUrl(value: string) { return value.replaceAll("'", "%27").replaceAll("\n", ""); }
function formatNaira(priceKobo: number) { return `₦${(Math.max(0, priceKobo) / 100).toLocaleString("en-NG", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`; }
function portalPackageFeatures(plan: PortalPackage) {
  const features: string[] = [];
  const duration = formatPlanDuration(plan);
  if (duration) features.push(`Validity: ${duration}`);
  if (plan.downloadKbps && plan.uploadKbps) features.push(`Speed: ${formatMbps(plan.downloadKbps)} Mbps download / ${formatMbps(plan.uploadKbps)} Mbps upload`);
  if (plan.dataBytes) features.push(`Data: ${formatDataBytes(plan.dataBytes)}`);
  if (plan.simultaneousDevices) features.push(`Devices: ${plan.simultaneousDevices}`);
  return features;
}
function formatPlanDuration(plan: PortalPackage) {
  if (plan.durationValue && plan.durationUnit) {
    const unit = plan.durationUnit.toLowerCase();
    return `${plan.durationValue} ${plan.durationValue === 1 ? unit.replace(/s$/, "") : unit}`;
  }
  return plan.validityDays ? `${plan.validityDays} ${plan.validityDays === 1 ? "day" : "days"}` : "";
}
function formatMbps(kbps: number) { return Number((kbps / 1000).toFixed(2)).toString(); }
function formatDataBytes(bytes: number) { const gb = bytes / 1024 ** 3; return `${Number(gb.toFixed(gb >= 10 ? 0 : 1))} GB`; }
function hotspotContextUrl(origin: string, routerId: string, next: string) {
  const sig = createHotspotPortalContextSignature(routerId);
  return `${origin}/hotspot/context?routerId=${encodeURIComponent(routerId)}&mac=$(mac-esc)&ip=$(ip)&next=${encodeURIComponent(next)}&sig=${sig}`;
}
function encodeRouterOsDestination(value: string) { return encodeURIComponent(value).replaceAll("%24(mac-esc)", "$(mac-esc)").replaceAll("%24(ip)", "$(ip)"); }

function livePortalPackageScript(origin: string, routerId: string) {
  const endpoint = `${origin}/api/public/hotspot-plans?routerId=${encodeURIComponent(routerId)}`;
  const checkoutBase = `${origin}/hotspot/context?routerId=${encodeURIComponent(routerId)}&mac=$(mac-esc)&ip=$(ip)&next=`;
  const sig = createHotspotPortalContextSignature(routerId);
  return `<script>(function(){var endpoint=${safeScriptString(endpoint)},checkoutBase=${safeScriptString(checkoutBase)},sig=${safeScriptString(sig)},grid=document.getElementById("package-grid");if(!grid||!window.fetch)return;function money(kobo){return "₦"+(Math.max(0,Number(kobo)||0)/100).toLocaleString("en-NG",{maximumFractionDigits:2})}function mbps(kbps){return Number((Number(kbps)/1000).toFixed(2))+" Mbps"}function dataSize(bytes){var gb=Number(bytes)/1073741824;return Number(gb.toFixed(gb>=10?0:1))+" GB"}function duration(plan){if(plan.durationValue&&plan.durationUnit){var unit=String(plan.durationUnit).toLowerCase();if(Number(plan.durationValue)===1)unit=unit.replace(/s$/,"");return plan.durationValue+" "+unit}return plan.validityDays?plan.validityDays+" "+(Number(plan.validityDays)===1?"day":"days"):""}function add(parent,tag,className,text){var item=document.createElement(tag);if(className)item.className=className;if(text!==undefined)item.textContent=text;parent.appendChild(item);return item}function render(plans){var fragment=document.createDocumentFragment();if(!plans.length){add(fragment,"div","empty-packages","No packages are currently available.");grid.replaceChildren(fragment);return}plans.forEach(function(plan){var card=add(fragment,"div","package"),features=[];add(card,"div","package-name",String(plan.name||"Internet package"));add(card,"div","package-price",money(plan.priceKobo));var validity=duration(plan);if(validity)features.push("Validity: "+validity);if(plan.downloadKbps&&plan.uploadKbps)features.push("Speed: "+mbps(plan.downloadKbps)+" download / "+mbps(plan.uploadKbps)+" upload");if(plan.dataBytes)features.push("Data: "+dataSize(plan.dataBytes));if(plan.simultaneousDevices)features.push("Devices: "+plan.simultaneousDevices);if(features.length){var list=add(card,"ul","package-features");features.forEach(function(feature){add(list,"li","",feature)})}var link=add(card,"a","btn primary","Buy now");link.href=checkoutBase+encodeURIComponent("/checkout/"+plan.id)+"&sig="+sig});grid.replaceChildren(fragment)}function refresh(){fetch(endpoint,{cache:"no-store",credentials:"omit"}).then(function(response){if(!response.ok)throw new Error("Package feed unavailable");return response.json()}).then(function(payload){if(payload&&Array.isArray(payload.plans))render(payload.plans)}).catch(function(){})}refresh();window.setInterval(refresh,30000)})();</script>`;
}

function safeScriptString(value: string) { return JSON.stringify(value).replaceAll("<", "\\u003c"); }
