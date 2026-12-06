"use client";

import { useMemo, useState, type ChangeEvent } from "react";
import { saveCaptivePortalTemplate } from "@/actions/captive-portal";
import { SubmitButton } from "@/components/ui/button";
import { Icon } from "@/components/ui/icons";
import type { PortalConfig, PortalPackage } from "@/lib/captive-portal/templates";

export function CaptivePortalEditor({
  deviceId,
  templateId,
  initial,
  plans,
}: {
  deviceId: string;
  templateId?: string;
  initial: PortalConfig;
  plans: PortalPackage[];
}) {
  const [config, setConfig] = useState(initial);
  const [viewport, setViewport] = useState<"desktop" | "mobile">("desktop");
  const preview = useMemo(() => previewHtml(config, plans), [config, plans]);
  const field = (key: keyof PortalConfig) => (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setConfig((current) => ({ ...current, [key]: event.target.value }));
  const image = (key: "logoDataUrl" | "backgroundDataUrl") => async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const optimized = await optimizePortalImage(file, key === "logoDataUrl");
    if (optimized && typeof DataTransfer !== "undefined") {
      const transfer = new DataTransfer();
      transfer.items.add(
        new File([optimized], key === "logoDataUrl" ? "portal-logo.jpg" : "portal-background.jpg", {
          type: "image/jpeg",
        }),
      );
      event.target.files = transfer.files;
    }
    const reader = new FileReader();
    reader.onload = () => setConfig((current) => ({ ...current, [key]: String(reader.result ?? "") }));
    reader.readAsDataURL(optimized ?? file);
  };

  return (
    <div className="row g-4">
      <div className="col-xl-5">
        <form action={saveCaptivePortalTemplate} className="jt-card jt-card--primary">
          <div className="jt-card-header">
            <h2 className="jt-card-title">Template editor</h2>
          </div>
          <div className="jt-card-body d-grid gap-3">
            <input type="hidden" name="deviceId" value={deviceId} />
            {templateId && <input type="hidden" name="templateId" value={templateId} />}
            <div>
              <label className="form-label" htmlFor="cp-templateName">
                Template name
              </label>
              <input
                id="cp-templateName"
                className="form-control"
                name="templateName"
                value={config.templateName}
                onChange={field("templateName")}
                required
              />
            </div>
            <div>
              <label className="form-label" htmlFor="cp-ispName">
                ISP name
              </label>
              <input
                id="cp-ispName"
                className="form-control"
                name="ispName"
                value={config.ispName}
                onChange={field("ispName")}
                required
              />
            </div>
            <div className="row g-3">
              <div className="col-6">
                <label className="form-label" htmlFor="cp-primaryColor">
                  Primary color
                </label>
                <input
                  id="cp-primaryColor"
                  className="form-control form-control-color w-100"
                  type="color"
                  name="primaryColor"
                  value={config.primaryColor}
                  onChange={field("primaryColor")}
                />
              </div>
              <div className="col-6">
                <label className="form-label" htmlFor="cp-secondaryColor">
                  Secondary color
                </label>
                <input
                  id="cp-secondaryColor"
                  className="form-control form-control-color w-100"
                  type="color"
                  name="secondaryColor"
                  value={config.secondaryColor}
                  onChange={field("secondaryColor")}
                />
              </div>
            </div>
            <div>
              <label className="form-label" htmlFor="cp-welcomeHeading">
                Welcome heading
              </label>
              <input
                id="cp-welcomeHeading"
                className="form-control"
                name="welcomeHeading"
                value={config.welcomeHeading}
                onChange={field("welcomeHeading")}
                required
              />
            </div>
            <div>
              <label className="form-label" htmlFor="cp-welcomeText">
                Welcome text
              </label>
              <textarea
                id="cp-welcomeText"
                className="form-control"
                name="welcomeText"
                rows={3}
                value={config.welcomeText}
                onChange={field("welcomeText")}
              />
            </div>
            <div className="row g-3">
              <div className="col-md-6">
                <label className="form-label" htmlFor="cp-supportPhone">
                  Support phone
                </label>
                <input
                  id="cp-supportPhone"
                  className="form-control"
                  name="supportPhone"
                  value={config.supportPhone}
                  onChange={field("supportPhone")}
                />
              </div>
              <div className="col-md-6">
                <label className="form-label" htmlFor="cp-supportEmail">
                  Support email
                </label>
                <input
                  id="cp-supportEmail"
                  className="form-control"
                  type="email"
                  name="supportEmail"
                  value={config.supportEmail}
                  onChange={field("supportEmail")}
                />
              </div>
            </div>
            <div className="row g-3">
              <div className="col-md-6">
                <label className="form-label" htmlFor="cp-termsUrl">
                  Terms URL
                </label>
                <input
                  id="cp-termsUrl"
                  className="form-control"
                  type="url"
                  name="termsUrl"
                  value={config.termsUrl}
                  onChange={field("termsUrl")}
                />
              </div>
              <div className="col-md-6">
                <label className="form-label" htmlFor="cp-privacyUrl">
                  Privacy URL
                </label>
                <input
                  id="cp-privacyUrl"
                  className="form-control"
                  type="url"
                  name="privacyUrl"
                  value={config.privacyUrl}
                  onChange={field("privacyUrl")}
                />
              </div>
            </div>
            <div>
              <label className="form-label" htmlFor="cp-logo">
                Logo image
              </label>
              <input
                id="cp-logo"
                className="form-control"
                type="file"
                name="logo"
                accept="image/png,image/jpeg,image/webp,image/gif"
                onChange={image("logoDataUrl")}
              />
              <div className="form-text">
                Automatically optimized for RouterOS-safe portal files (original upload up to 1 MB).
              </div>
            </div>
            <div>
              <label className="form-label" htmlFor="cp-background">
                Background image
              </label>
              <input
                id="cp-background"
                className="form-control"
                type="file"
                name="background"
                accept="image/png,image/jpeg,image/webp,image/gif"
                onChange={image("backgroundDataUrl")}
              />
              <div className="form-text">
                Automatically optimized for RouterOS-safe portal files (original upload up to 2 MB).
              </div>
            </div>
            <div className="form-check form-switch">
              <input
                className="form-check-input"
                type="checkbox"
                name="trialEnabled"
                id="trialEnabled"
                checked={config.trialEnabled}
                onChange={(event) => setConfig((current) => ({ ...current, trialEnabled: event.target.checked }))}
              />
              <label className="form-check-label" htmlFor="trialEnabled">
                Show free-trial link
              </label>
            </div>
          </div>
          <div className="card-footer d-flex gap-2">
            <SubmitButton className="btn-primary" pendingLabel="Saving draft…">
              <Icon name="save" size={15} />
              <span>Save versioned draft</span>
            </SubmitButton>
          </div>
        </form>
      </div>

      <div className="col-xl-7">
        <div className="jt-card jt-card--info">
          <div className="jt-card-header">
            <h2 className="jt-card-title">Live preview</h2>
            <div className="btn-group btn-group-sm" role="group" aria-label="Preview viewport">
              <button
                type="button"
                className={`btn btn-outline-secondary ${viewport === "desktop" ? "active" : ""}`}
                onClick={() => setViewport("desktop")}
              >
                <Icon name="monitor" size={14} />
                <span>Desktop</span>
              </button>
              <button
                type="button"
                className={`btn btn-outline-secondary ${viewport === "mobile" ? "active" : ""}`}
                onClick={() => setViewport("mobile")}
              >
                <Icon name="phone" size={14} />
                <span>Mobile</span>
              </button>
            </div>
          </div>
          <div className="jt-card-body bg-body-tertiary d-flex justify-content-center">
            <iframe
              title="Captive portal preview"
              sandbox=""
              srcDoc={preview}
              style={{
                width: viewport === "mobile" ? 390 : "100%",
                height: 700,
                border: "1px solid var(--border-subtle)",
                borderRadius: "var(--radius-md)",
                background: "white",
              }}
            />
          </div>
          <div className="card-footer small text-secondary">
            The preview uses inert sample values. The exported RouterOS files retain native variables such as{" "}
            <code>$(username)</code>, <code>$(error)</code> and <code>$(link-login-only)</code>.
          </div>
        </div>
      </div>
    </div>
  );
}

async function optimizePortalImage(file: File, logo: boolean): Promise<Blob | null> {
  if (typeof window === "undefined" || typeof Image === "undefined" || typeof document === "undefined") return null;
  const source = URL.createObjectURL(file);
  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const element = new Image();
      element.onload = () => resolve(element);
      element.onerror = () => reject(new Error("Unable to read image"));
      element.src = source;
    });
    const maxWidth = logo ? 320 : 960;
    const maxHeight = logo ? 160 : 540;
    const maxBytes = logo ? 24 * 1024 : 40 * 1024;
    let scale = Math.min(1, maxWidth / image.naturalWidth, maxHeight / image.naturalHeight);
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
      const context = canvas.getContext("2d");
      if (!context) return null;
      if (logo) {
        context.fillStyle = "#ffffff";
        context.fillRect(0, 0, canvas.width, canvas.height);
      }
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      for (const quality of [0.72, 0.55, 0.4]) {
        const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
        if (blob && blob.size <= maxBytes) return blob;
      }
      scale *= 0.72;
    }
    return null;
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(source);
  }
}

function previewHtml(config: PortalConfig, plans: PortalPackage[]) {
  const safe = (value: string) =>
    value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
  const packages = plans.length
    ? `<div class="packages"><h2>Available Packages</h2><div class="package-grid">${plans
        .map(
          (plan) =>
            `<div class="package"><strong>${safe(plan.name)}</strong><div class="price">₦${(
              plan.priceKobo / 100
            ).toLocaleString("en-NG", { maximumFractionDigits: 2 })}</div><ul class="features">${previewPackageFeatures(
              plan,
            )
              .map((feature) => `<li>${safe(feature)}</li>`)
              .join("")}</ul><span class="btn primary">Buy now</span></div>`,
        )
        .join("")}</div></div>`
    : `<div class="packages"><h2>Available Packages</h2><p class="muted">No packages are currently available.</p></div>`;
  return `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;padding:20px;font-family:Arial;background:linear-gradient(rgba(6,18,31,.78),rgba(6,18,31,.9))${
    config.backgroundDataUrl ? `,url('${config.backgroundDataUrl.replaceAll("'", "%27")}') center/cover` : ""
  };color:#172b3a}.card{width:min(660px,100%);background:#fff;padding:28px;border-radius:10px;box-shadow:0 12px 32px #0004}.login{max-width:430px;margin:auto}.logo{max-width:150px;max-height:70px;display:block;margin:0 auto 14px}h1{text-align:center;color:${config.secondaryColor};font-size:25px}h2{text-align:center;color:${config.secondaryColor};font-size:18px}.muted,.support{text-align:center;color:#64788b}label{display:block;font-weight:bold;margin:12px 0 5px}input{width:100%;padding:12px;border:1px solid #ccd6df;border-radius:6px}.btn{display:block;text-align:center;width:100%;padding:12px;margin-top:13px;border-radius:6px;text-decoration:none;font-weight:bold}.primary{background:${config.primaryColor};color:white}.outline{border:1px solid ${config.primaryColor};color:${config.primaryColor}}.packages{margin-top:20px}.package-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:12px}.package{background:#f3f7fa;padding:14px;border-radius:6px;text-align:center;border:1px solid #dce5ec}.price{font-size:20px;font-weight:bold;margin-top:8px}.features{color:#526779;font-size:12px;list-style:disc;margin:10px 0 0;padding-left:18px;text-align:left}.features li{margin:4px 0}.package .btn{margin-top:9px}.support{font-size:12px;margin-top:18px}</style></head><body><main class="card">${
    config.logoDataUrl ? `<img class="logo" src="${config.logoDataUrl}" alt="logo">` : `<h1>${safe(config.ispName)}</h1>`
  }<div class="login"><h1>${safe(config.welcomeHeading)}</h1><p class="muted">${safe(
    config.welcomeText,
  )}</p><form><label>Username</label><input value="firstname-lastname" readonly><label>Password</label><input value="••••••••" readonly><span class="btn primary">Connect</span></form>${
    config.trialEnabled ? `<span class="btn outline">Start Free Trial</span>` : ""
  }</div>${packages}<div class="support">${safe(config.supportPhone)} · ${safe(config.supportEmail)}</div></main></body></html>`;
}

function previewPackageFeatures(plan: PortalPackage) {
  const unit = plan.durationUnit?.toLowerCase();
  const duration =
    plan.durationValue && unit
      ? `${plan.durationValue} ${plan.durationValue === 1 ? unit.replace(/s$/, "") : unit}`
      : plan.validityDays
        ? `${plan.validityDays} ${plan.validityDays === 1 ? "day" : "days"}`
        : "";
  const features: string[] = [];
  if (duration) features.push(`Validity: ${duration}`);
  if (plan.downloadKbps && plan.uploadKbps) {
    features.push(
      `Speed: ${Number((plan.downloadKbps / 1000).toFixed(2))}/${Number((plan.uploadKbps / 1000).toFixed(2))} Mbps down/up`,
    );
  }
  if (plan.dataBytes) {
    features.push(`Data: ${Number((plan.dataBytes / 1024 ** 3).toFixed(plan.dataBytes / 1024 ** 3 >= 10 ? 0 : 1))} GB`);
  }
  if (plan.simultaneousDevices) features.push(`Devices: ${plan.simultaneousDevices}`);
  return features;
}
