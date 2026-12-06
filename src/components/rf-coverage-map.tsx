"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type * as Leaflet from "leaflet";
import "leaflet/dist/leaflet.css";
import { saveRfInstallationGeometry } from "@/actions/rf-coverage";
import { Icon } from "@/components/ui/icons";
import { calculateBearing, calculateDistanceMeters, generateCoveragePolygon, normalizeBearing, signalClass } from "@/lib/rf-coverage";

export type RfBandView = {
  id: string;
  band: string;
  interfaceName: string;
  ssid: string;
  antennaGainDbi: number;
  beamwidthDeg: number;
  strongRangeM: number;
  marginalRangeM: number;
  activeForPlanning: boolean;
  manufacturerPattern: unknown;
  live: { running: boolean; disabled: boolean; frequency?: string; channelWidth?: string; country?: string; txPower?: number; rxBps?: number; txBps?: number; clients: number; state: "CURRENT" | "STALE" | "UNAVAILABLE" };
};

export type RfInstallationView = {
  id: string;
  name: string;
  deviceId: string;
  deviceName: string;
  latitude: number;
  longitude: number;
  bearingDeg: number;
  downtiltDeg: number;
  heightM: number | null;
  locationAccuracyM: number | null;
  locationSource: string;
  positionConfirmed: boolean;
  modelConfidence: string;
  bands: RfBandView[];
};

type Landmark = { id: string; name: string; latitude: number; longitude: number; verified: boolean };
type Survey = { id: string; latitude: number; longitude: number; band: string; rssiDbm: number | null; downloadMbps: number | null; measuredAt: string };
type Obstruction = { id: string; name: string; latitude: number; longitude: number; verified: boolean; type: string };
type Draft = Pick<RfInstallationView, "latitude" | "longitude" | "bearingDeg" | "downtiltDeg" | "heightM" | "locationAccuracyM" | "locationSource" | "positionConfirmed">;

export function RfCoverageMap({ installations, selectedInstallationId, landmarks, surveys, obstructions, satelliteLayer }: { installations: RfInstallationView[]; selectedInstallationId: string; landmarks: Landmark[]; surveys: Survey[]; obstructions: Obstruction[]; satelliteLayer?: { url: string; attribution: string } }) {
  const selected = installations.find((item) => item.id === selectedInstallationId) ?? installations[0];
  const savedDraft = selected ? geometryOf(selected) : null;
  const [draft, setDraft] = useState<Draft | null>(() => savedDraft);
  const [undoDraft, setUndoDraft] = useState<Draft | null>(null);
  const [planningMode, setPlanningMode] = useState(true);
  const [show24, setShow24] = useState(true);
  const [show5, setShow5] = useState(true);
  const [showStrong, setShowStrong] = useState(true);
  const [showMarginal, setShowMarginal] = useState(true);
  const [showSurvey, setShowSurvey] = useState(true);
  const [showInstalled, setShowInstalled] = useState(true);
  const [selectedLandmarkId, setSelectedLandmarkId] = useState(landmarks[0]?.id ?? "");
  const [locationMessage, setLocationMessage] = useState("");
  const [measureMode, setMeasureMode] = useState(false);
  const [measurement, setMeasurement] = useState("");
  const mapNode = useRef<HTMLDivElement>(null);
  const map = useRef<Leaflet.Map | null>(null);
  const layerGroup = useRef<Leaflet.LayerGroup | null>(null);
  const leaflet = useRef<typeof import("leaflet") | null>(null);
  const measureStart = useRef<{ latitude: number; longitude: number } | null>(null);
  const measureEnabled = useRef(false);
  const updateDraft = useCallback((next: Draft) => {
    setDraft((current) => {
      if (current) setUndoDraft(current);
      return next;
    });
  }, []);

  useEffect(() => { measureEnabled.current = measureMode; if (!measureMode) measureStart.current = null; }, [measureMode]);

  useEffect(() => {
    let cancelled = false;
    void import("leaflet").then((L) => {
      if (cancelled || !mapNode.current || map.current || !selected) return;
      leaflet.current = L;
      const instance = L.map(mapNode.current, { zoomControl: true }).setView([selected.latitude, selected.longitude], 16);
      const street = L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 20, attribution: "&copy; OpenStreetMap contributors" }).addTo(instance);
      if (satelliteLayer) {
        const satellite = L.tileLayer(satelliteLayer.url, { maxZoom: 20, attribution: satelliteLayer.attribution });
        L.control.layers({ "OpenStreetMap streets": street, "Licensed satellite imagery": satellite }, undefined, { collapsed: true }).addTo(instance);
      }
      L.control.scale({ imperial: false }).addTo(instance);
      layerGroup.current = L.layerGroup().addTo(instance);
      instance.on("click", (event: Leaflet.LeafletMouseEvent) => {
        if (!measureEnabled.current) return;
        const coordinate = { latitude: event.latlng.lat, longitude: event.latlng.lng };
        if (!measureStart.current) {
          measureStart.current = coordinate;
          setMeasurement("Select the second point");
        } else {
          setMeasurement(`${calculateDistanceMeters(measureStart.current, coordinate).toFixed(1)} metres`);
          measureStart.current = null;
        }
      });
      map.current = instance;
    });
    return () => { cancelled = true; map.current?.remove(); map.current = null; layerGroup.current = null; };
  }, [satelliteLayer, selected]);

  useEffect(() => {
    const L = leaflet.current;
    const group = layerGroup.current;
    if (!L || !group || !draft || !selected) return;
    group.clearLayers();

    for (const installation of installations) {
      const geometry = installation.id === selected.id ? draft : geometryOf(installation);
      const isSelected = installation.id === selected.id;
      for (const band of installation.bands) {
        const visible = band.band === "2.4_GHZ" ? show24 : show5;
        if (!visible || !band.activeForPlanning) continue;
        const transmitting = band.live.running && !band.live.disabled && band.live.state === "CURRENT";
        const color = band.band === "2.4_GHZ" ? "#0d6efd" : "#9b2cdb";
        if (isSelected && showInstalled && geometryDiffers(draft, geometryOf(installation))) {
          L.geoJSON(generateCoveragePolygon({ ...geometryOf(installation), rangeM: band.strongRangeM, beamwidthDeg: band.beamwidthDeg, manufacturerPattern: band.manufacturerPattern }), { style: { color: "#212529", fillOpacity: 0, opacity: .75, dashArray: "3 5", weight: 2 } }).bindTooltip(`${band.ssid} saved/installed geometry`).addTo(group);
        }
        if (showMarginal) L.geoJSON(generateCoveragePolygon({ ...geometry, rangeM: band.marginalRangeM, beamwidthDeg: Math.min(360, band.beamwidthDeg + 40), manufacturerPattern: band.manufacturerPattern }), { style: { color, fillColor: color, fillOpacity: transmitting ? 0.10 : 0.035, opacity: transmitting ? 0.55 : 0.35, dashArray: transmitting ? undefined : "6 7", weight: 1.5 } }).bindTooltip(`${band.ssid} marginal prediction${transmitting ? "" : " · radio not broadcasting"}`).addTo(group);
        if (showStrong) L.geoJSON(generateCoveragePolygon({ ...geometry, rangeM: band.strongRangeM, beamwidthDeg: band.beamwidthDeg, manufacturerPattern: band.manufacturerPattern }), { style: { color, fillColor: color, fillOpacity: transmitting ? 0.23 : 0.06, opacity: transmitting ? 0.85 : 0.4, dashArray: transmitting ? undefined : "6 7", weight: 2 } }).bindTooltip(`${band.ssid} strong prediction${transmitting ? "" : " · radio not broadcasting"}`).addTo(group);
      }
      const marker = L.marker([geometry.latitude, geometry.longitude], { draggable: isSelected && planningMode, icon: L.divIcon({ className: "rf-antenna-marker", html: `<span title="${escapeHtml(installation.name)}"><svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="10" r="2"/><path d="M12 12v9"/><path d="M8.5 13.5a5 5 0 0 1 0-7"/><path d="M15.5 6.5a5 5 0 0 1 0 7"/></svg></span>`, iconSize: [34, 34], iconAnchor: [17, 17] }) }).bindTooltip(`${installation.name} · ${normalizeBearing(geometry.bearingDeg).toFixed(1)}°`);
      if (isSelected) marker.on("dragend", () => { const position = marker.getLatLng(); updateDraft({ ...draft, latitude: position.lat, longitude: position.lng, locationSource: "MANUAL", positionConfirmed: false }); });
      marker.addTo(group);
    }

    for (const landmark of landmarks) {
      const marker = L.circleMarker([landmark.latitude, landmark.longitude], { radius: 7, color: landmark.verified ? "#198754" : "#6c757d", fillOpacity: .85 }).bindTooltip(`${landmark.name}${landmark.verified ? " · verified" : " · unverified"}`);
      marker.on("click", () => setSelectedLandmarkId(landmark.id));
      marker.addTo(group);
    }
    for (const item of obstructions) L.circleMarker([item.latitude, item.longitude], { radius: 8, color: "#dc3545", fillColor: "#dc3545", fillOpacity: item.verified ? .75 : .3, dashArray: item.verified ? undefined : "3 4" }).bindTooltip(`${item.name} · ${item.type}${item.verified ? "" : " · unverified"}`).addTo(group);
    if (showSurvey) for (const survey of surveys) {
      const classification = signalClass(survey.rssiDbm);
      const color = classification === "STRONG" ? "#198754" : classification === "MARGINAL" ? "#ffc107" : classification === "WEAK" ? "#dc3545" : "#6c757d";
      L.circleMarker([survey.latitude, survey.longitude], { radius: 9, color, fillColor: color, fillOpacity: .75, weight: 2 }).bindTooltip(`${survey.band.replace("_", " ")} · ${survey.rssiDbm == null ? "RSSI not supplied" : `${survey.rssiDbm} dBm`}${survey.downloadMbps == null ? "" : ` · ${survey.downloadMbps} Mbps`}`).addTo(group);
    }
  }, [draft, installations, landmarks, obstructions, planningMode, selected, show24, show5, showInstalled, showMarginal, showStrong, showSurvey, surveys, updateDraft]);

  if (!selected || !draft) return <div className="alert alert-info">Create an antenna installation to begin geographic RF planning.</div>;
  const target = landmarks.find((item) => item.id === selectedLandmarkId);
  const aimAtLandmark = () => { if (target) updateDraft({ ...draft, bearingDeg: calculateBearing(draft, target) }); };
  const captureGps = () => {
    if (!navigator.geolocation) { setLocationMessage("This browser does not provide geolocation. Enter coordinates manually."); return; }
    setLocationMessage("Waiting for installer GPS permission…");
    navigator.geolocation.getCurrentPosition((position) => {
      updateDraft({ ...draft, latitude: position.coords.latitude, longitude: position.coords.longitude, locationAccuracyM: position.coords.accuracy, locationSource: "INSTALLER_GPS", positionConfirmed: false });
      setLocationMessage(`GPS captured with ±${Math.round(position.coords.accuracy)} m reported accuracy. Confirm before saving.`);
      map.current?.setView([position.coords.latitude, position.coords.longitude], Math.max(map.current.getZoom(), 17));
    }, (error) => setLocationMessage(`GPS unavailable: ${error.message}. Enter coordinates manually.`), { enableHighAccuracy: true, timeout: 15_000, maximumAge: 0 });
  };
  const captureCompass = async () => {
    const orientation = DeviceOrientationEvent as typeof DeviceOrientationEvent & { requestPermission?: () => Promise<string> };
    try {
      if (orientation.requestPermission && await orientation.requestPermission() !== "granted") { setLocationMessage("Compass permission was not granted. Enter bearing manually."); return; }
      const handler = (event: DeviceOrientationEvent) => {
        const webkitHeading = (event as DeviceOrientationEvent & { webkitCompassHeading?: number }).webkitCompassHeading;
        const heading = webkitHeading ?? (event.alpha == null ? null : normalizeBearing(360 - event.alpha));
        if (heading == null) { setLocationMessage("This browser did not expose a compass heading. Enter bearing manually."); return; }
        updateDraft({ ...draft, bearingDeg: heading, positionConfirmed: false });
        setLocationMessage(`Compass reading ${heading.toFixed(1)}° captured. Confirm physical alignment before saving.`);
        window.removeEventListener("deviceorientation", handler);
      };
      window.addEventListener("deviceorientation", handler, { once: true });
    } catch (error) { setLocationMessage(`Compass unavailable: ${error instanceof Error ? error.message : String(error)}`); }
  };

  return <div className="row g-3">
    <div className="col-xl-9"><div className="rf-map-shell"><div ref={mapNode} className="rf-map" aria-label="Interactive RF coverage planning map" /><div className="rf-map-legend"><strong>Predictive model</strong><span><i style={{ background: "#0d6efd" }} />2.4 GHz</span><span><i style={{ background: "#9b2cdb" }} />5 GHz</span><span><i style={{ background: "#198754" }} />Survey strong</span><span><i style={{ background: "#dc3545" }} />Survey weak</span><small>Dashed coverage = radio disabled, stopped, stale or unavailable.</small></div></div></div>
    <div className="col-xl-3"><div className="border rounded-3 p-3 h-100 bg-body"><h3 className="h6">Planning controls</h3>
      <div className="form-check form-switch mb-2"><input className="form-check-input" id="planningMode" type="checkbox" checked={planningMode} onChange={(event) => setPlanningMode(event.target.checked)} /><label className="form-check-label" htmlFor="planningMode">Drag-to-reposition</label></div>
      <div className="d-flex flex-wrap gap-2 mb-3"><Toggle checked={show24} onChange={setShow24} label="2.4 GHz" /><Toggle checked={show5} onChange={setShow5} label="5 GHz" /><Toggle checked={showStrong} onChange={setShowStrong} label="Strong" /><Toggle checked={showMarginal} onChange={setShowMarginal} label="Marginal" /><Toggle checked={showSurvey} onChange={setShowSurvey} label="Survey" /><Toggle checked={showInstalled} onChange={setShowInstalled} label="Saved/installed" /></div>
      <label className="form-label">Bearing: {draft.bearingDeg.toFixed(1)}°</label><input className="form-range" type="range" min="0" max="359" step="1" value={draft.bearingDeg} onChange={(event) => updateDraft({ ...draft, bearingDeg: Number(event.target.value), positionConfirmed: false })} />
      <label className="form-label">Aim at landmark</label><div className="input-group mb-3"><select className="form-select" value={selectedLandmarkId} onChange={(event) => setSelectedLandmarkId(event.target.value)}>{landmarks.map((item) => <option key={item.id} value={item.id}>{item.name}{item.verified ? "" : " (unverified)"}</option>)}</select><button className="btn btn-outline-primary" type="button" onClick={aimAtLandmark} disabled={!target}>Aim</button></div>
      {target && <p className="small text-secondary">{calculateDistanceMeters(draft, target).toFixed(0)} m · bearing {calculateBearing(draft, target).toFixed(1)}°</p>}
      <div className="d-grid gap-2 mb-3"><button type="button" className="btn btn-outline-primary btn-sm" onClick={captureGps}><Icon name="crosshair" size={14} /><span>Capture installer GPS</span></button><button type="button" className="btn btn-outline-primary btn-sm" onClick={captureCompass}><Icon name="compass" size={14} /><span>Capture compass</span></button><button type="button" className={`btn btn-sm ${measureMode ? "btn-primary" : "btn-outline-secondary"}`} onClick={() => { setMeasureMode(!measureMode); setMeasurement(""); }}><Icon name="ruler" size={14} /><span>Measure distance</span></button></div>
      {measurement && <div className="alert alert-info py-2 small">{measurement}</div>}{locationMessage && <div className="alert alert-secondary py-2 small">{locationMessage}</div>}
      <div className="d-flex gap-2 mb-3"><button type="button" className="btn btn-outline-secondary btn-sm" disabled={!undoDraft} onClick={() => { if (undoDraft) { const current = draft; setDraft(undoDraft); setUndoDraft(current); } }}>Undo</button><button type="button" className="btn btn-outline-secondary btn-sm" onClick={() => { setUndoDraft(draft); setDraft(savedDraft); }}>Reset saved</button></div>
      <form action={saveRfInstallationGeometry} className="row g-2"><input type="hidden" name="installationId" value={selected.id} /><input type="hidden" name="latitude" value={draft.latitude} /><input type="hidden" name="longitude" value={draft.longitude} /><input type="hidden" name="bearingDeg" value={draft.bearingDeg} /><input type="hidden" name="locationSource" value={draft.locationSource} /><input type="hidden" name="locationAccuracyM" value={draft.locationAccuracyM ?? ""} />
        <div className="col-6"><label className="form-label small">Height (m)</label><input className="form-control form-control-sm" type="number" min="0" max="500" step="0.1" name="heightM" value={draft.heightM ?? ""} onChange={(event) => setDraft({ ...draft, heightM: event.target.value ? Number(event.target.value) : null })} /></div><div className="col-6"><label className="form-label small">Downtilt (°)</label><input className="form-control form-control-sm" type="number" min="-30" max="30" step="0.1" name="downtiltDeg" value={draft.downtiltDeg} onChange={(event) => setDraft({ ...draft, downtiltDeg: Number(event.target.value) })} /></div>
        <div className="col-12"><label className="form-label small">Change reason</label><input className="form-control form-control-sm" name="changeReason" defaultValue="Installer planning adjustment" /></div><div className="col-12 form-check ms-2"><input className="form-check-input" type="checkbox" name="positionConfirmed" id="positionConfirmed" checked={draft.positionConfirmed} onChange={(event) => setDraft({ ...draft, positionConfirmed: event.target.checked })} /><label className="form-check-label small" htmlFor="positionConfirmed">Installer confirms physical position/orientation</label></div><div className="col-12"><button className="btn btn-success w-100" type="submit">Save planning geometry</button></div>
      </form><p className="small text-secondary mt-3 mb-0">Saving changes only the JayTech planning database. It never changes RouterOS radio configuration.</p>
    </div></div>
  </div>;
}

function geometryOf(value: RfInstallationView): Draft { return { latitude: value.latitude, longitude: value.longitude, bearingDeg: value.bearingDeg, downtiltDeg: value.downtiltDeg, heightM: value.heightM, locationAccuracyM: value.locationAccuracyM, locationSource: value.locationSource, positionConfirmed: value.positionConfirmed }; }
function geometryDiffers(left: Draft, right: Draft) { return Math.abs(left.latitude - right.latitude) > 0.0000001 || Math.abs(left.longitude - right.longitude) > 0.0000001 || Math.abs(normalizeBearing(left.bearingDeg) - normalizeBearing(right.bearingDeg)) > 0.01 || left.downtiltDeg !== right.downtiltDeg || left.heightM !== right.heightM; }
function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (value: boolean) => void; label: string }) { return <label className="btn btn-sm btn-outline-secondary"><input className="form-check-input me-1" type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} />{label}</label>; }
function escapeHtml(value: string) { return value.replace(/[&<>'"]/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;" })[character]!); }
