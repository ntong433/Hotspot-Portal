"use client";

import { useState } from "react";
import { recordRfSurveyMeasurement } from "@/actions/rf-coverage";
import { SubmitButton } from "@/components/ui/button";
import { Icon } from "@/components/ui/icons";

export function RfSurveyForm({
  installationId,
  bands,
}: {
  installationId: string;
  bands: Array<{ band: string; ssid: string }>;
}) {
  const [latitude, setLatitude] = useState("");
  const [longitude, setLongitude] = useState("");
  const [accuracy, setAccuracy] = useState("");
  const [message, setMessage] = useState(
    "Location is collected only after explicit consent and is stored as an operational survey point, not a movement history.",
  );

  const capture = () => {
    if (!navigator.geolocation) {
      setMessage("Browser GPS is unavailable. Enter coordinates manually.");
      return;
    }
    setMessage("Waiting for Android/browser location permission…");
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setLatitude(position.coords.latitude.toFixed(7));
        setLongitude(position.coords.longitude.toFixed(7));
        setAccuracy(position.coords.accuracy.toFixed(1));
        setMessage(`GPS captured with ±${Math.round(position.coords.accuracy)} m reported accuracy.`);
      },
      (error) => setMessage(`GPS unavailable: ${error.message}. Enter coordinates manually.`),
      { enableHighAccuracy: true, timeout: 15_000, maximumAge: 0 },
    );
  };

  return (
    <form action={recordRfSurveyMeasurement} className="row g-3">
      <input type="hidden" name="installationId" value={installationId} />
      <input type="hidden" name="source" value="ANDROID_BROWSER" />
      <div className="col-12">
        <button className="btn btn-outline-primary btn-sm" type="button" onClick={capture}>
          <Icon name="crosshair" size={14} />
          <span>Capture phone GPS</span>
        </button>
        <div className="form-text">{message}</div>
      </div>
      <div className="col-md-4">
        <label className="form-label" htmlFor="rf-latitude">
          Latitude
        </label>
        <input
          id="rf-latitude"
          className="form-control"
          name="latitude"
          inputMode="decimal"
          required
          value={latitude}
          onChange={(event) => setLatitude(event.target.value)}
        />
      </div>
      <div className="col-md-4">
        <label className="form-label" htmlFor="rf-longitude">
          Longitude
        </label>
        <input
          id="rf-longitude"
          className="form-control"
          name="longitude"
          inputMode="decimal"
          required
          value={longitude}
          onChange={(event) => setLongitude(event.target.value)}
        />
      </div>
      <div className="col-md-4">
        <label className="form-label" htmlFor="rf-accuracy">
          GPS accuracy (m)
        </label>
        <input
          id="rf-accuracy"
          className="form-control"
          name="locationAccuracyM"
          type="number"
          min="0"
          step="0.1"
          value={accuracy}
          onChange={(event) => setAccuracy(event.target.value)}
        />
      </div>
      <div className="col-md-4">
        <label className="form-label" htmlFor="rf-band">
          SSID / band
        </label>
        <select id="rf-band" className="form-select" name="band" required>
          {bands.map((item) => (
            <option key={item.band} value={item.band}>
              {item.ssid} · {item.band.replace("_", " ")}
            </option>
          ))}
        </select>
      </div>
      <div className="col-md-4">
        <label className="form-label" htmlFor="rf-rssi">
          RSSI (dBm)
        </label>
        <input
          id="rf-rssi"
          className="form-control"
          name="rssiDbm"
          type="number"
          min="-150"
          max="0"
          placeholder="Manual when browser cannot read it"
        />
        <div className="form-text">Web browsers usually cannot read Wi-Fi RSSI.</div>
      </div>
      <div className="col-md-4">
        <label className="form-label" htmlFor="rf-portal-usable">
          Captive portal usable
        </label>
        <select id="rf-portal-usable" className="form-select" name="captivePortalUsable" defaultValue="">
          <option value="">Not tested</option>
          <option value="yes">Yes</option>
          <option value="no">No</option>
        </select>
      </div>
      <div className="col-md-3">
        <label className="form-label" htmlFor="rf-download">
          Download (Mbps)
        </label>
        <input id="rf-download" className="form-control" name="downloadMbps" type="number" min="0" step="0.01" />
      </div>
      <div className="col-md-3">
        <label className="form-label" htmlFor="rf-upload">
          Upload (Mbps)
        </label>
        <input id="rf-upload" className="form-control" name="uploadMbps" type="number" min="0" step="0.01" />
      </div>
      <div className="col-md-3">
        <label className="form-label" htmlFor="rf-latency">
          Latency (ms)
        </label>
        <input id="rf-latency" className="form-control" name="latencyMs" type="number" min="0" step="0.1" />
      </div>
      <div className="col-md-3">
        <label className="form-label" htmlFor="rf-loss">
          Packet loss (%)
        </label>
        <input
          id="rf-loss"
          className="form-control"
          name="packetLossPercent"
          type="number"
          min="0"
          max="100"
          step="0.1"
        />
      </div>
      <div className="col-md-6">
        <label className="form-label" htmlFor="rf-obstacles">
          Obstacles observed
        </label>
        <input
          id="rf-obstacles"
          className="form-control"
          name="obstacleNotes"
          placeholder="Buildings, trees, tanks, terrain…"
        />
      </div>
      <div className="col-md-6">
        <label className="form-label" htmlFor="rf-notes">
          Survey notes
        </label>
        <input id="rf-notes" className="form-control" name="notes" />
      </div>
      <div className="col-12">
        <div className="form-check">
          <input
            className="form-check-input"
            type="checkbox"
            name="locationConsent"
            id="locationConsent"
            required
          />
          <label className="form-check-label" htmlFor="locationConsent">
            I have authorization to share this installation survey location for network planning.
          </label>
        </div>
      </div>
      <div className="col-12">
        <SubmitButton className="btn-primary" pendingLabel="Saving survey point…">
          Save verified survey point
        </SubmitButton>
      </div>
    </form>
  );
}
