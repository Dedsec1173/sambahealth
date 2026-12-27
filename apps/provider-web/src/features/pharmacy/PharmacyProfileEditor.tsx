import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { api, type PharmacyProfile, type PharmacyStockItem, type StockStatus } from "../../shared/api";
import { formatDateTime } from "../../shared/format";
import { Card, ErrorBanner, Spinner, StatusPill } from "../../shared/ui";

type StockRow = { name: string; status: StockStatus; price: string };

function toRows(stock: PharmacyStockItem[]): StockRow[] {
  return stock.map((item) => ({
    name: item.name,
    status: item.status,
    price: item.price == null ? "" : String(item.price),
  }));
}

/**
 * Where the pharmacy is and what it has: patients renewing a prescription see
 * pharmacies near them sorted by distance, with this stock status.
 */
export function PharmacyProfileEditor() {
  const { t } = useTranslation();
  const [profile, setProfile] = useState<PharmacyProfile | null>(null);
  const [name, setName] = useState("");
  const [lat, setLat] = useState("");
  const [lng, setLng] = useState("");
  const [rows, setRows] = useState<StockRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [locating, setLocating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await api.pharmacyProfile();
      setProfile(data.profile);
      setName(data.name);
      setLat(data.profile.lat == null ? "" : String(data.profile.lat));
      setLng(data.profile.lng == null ? "" : String(data.profile.lng));
      setRows(toRows(data.profile.stock || []));
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("pharmacyDesk.loadError"));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void load();
  }, [load]);

  const fr = t("labWs.useMyLocation").includes("position");

  function fillMyLocation() {
    if (!navigator.geolocation) {
      setError(t("labWs.noGeolocation"));
      return;
    }
    setLocating(true);
    setError(null);
    navigator.geolocation.getCurrentPosition(
      async (position) => {
        const la = position.coords.latitude.toFixed(5);
        const lo = position.coords.longitude.toFixed(5);
        setLat(la);
        setLng(lo);
        try {
          const res = await fetch(
            `https://nominatim.openstreetmap.org/reverse?lat=${la}&lon=${lo}&format=json&accept-language=${fr ? "fr" : "en"}`,
            { headers: { "User-Agent": "SambaHealth/1.0" } },
          );
          if (res.ok) {
            const data = await res.json();
            const addr = data.address || {};
            const road = addr.road || addr.pedestrian || addr.neighbourhood || "";
            const number = addr.house_number || "";
            const city = addr.city || addr.town || addr.village || addr.county || "";
            const fullAddress = [number, road].filter(Boolean).join(" ");
            if (profile) {
              setProfile((c) => c ? { ...c, address: fullAddress || c.address, city: city || c.city } : c);
            }
            setMessage(fr ? "Position et adresse mises à jour." : "Location and address updated.");
          }
        } catch {
          // Reverse geocode failed — coordinates are still set
        }
        setLocating(false);
      },
      () => {
        setError(t("labWs.noGeolocation"));
        setLocating(false);
      },
      { enableHighAccuracy: true, timeout: 10_000 },
    );
  }

  async function save(publish: boolean | null) {
    if (!profile) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const data = await api.savePharmacyProfile({
        ...(lat.trim() || lng.trim() ? { lat: Number(lat), lng: Number(lng) } : {}),
        address: profile.address,
        city: profile.city,
        phone: profile.phone,
        hours: profile.hours,
        onDuty: profile.onDuty,
        delivery: profile.delivery,
        stock: rows
          .filter((row) => row.name.trim().length >= 2)
          .map((row) => ({
            name: row.name.trim(),
            status: row.status,
            price: row.price.trim() === "" ? null : Number(row.price),
          })),
        published: publish == null ? profile.published : publish,
      });
      setProfile(data.profile);
      setRows(toRows(data.profile.stock || []));
      setMessage(data.profile.published ? t("pharmacyDesk.savedPublished") : t("pharmacyDesk.saved"));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("pharmacyDesk.saveError"));
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <Spinner label={t("common.loading")} />;
  if (!profile) return error ? <ErrorBanner message={error} onRetry={() => void load()} /> : null;

  const setField = (patch: Partial<PharmacyProfile>) =>
    setProfile((current) => (current ? { ...current, ...patch } : current));
  const setRow = (index: number, patch: Partial<StockRow>) =>
    setRows((current) => current.map((row, i) => (i === index ? { ...row, ...patch } : row)));

  return (
    <div className="stack">
      {error ? <ErrorBanner message={error} /> : null}
      <Card
        kicker={t("pharmacyDesk.profileKicker")}
        title={name}
        actions={
          <StatusPill
            status={profile.published ? "active" : "pending"}
            label={profile.published ? t("labWs.published") : t("labWs.notPublished")}
          />
        }
      >
        <div className="linkForm">
          <label className="span2">
            {t("labWs.address")}
            <input className="field" value={profile.address} onChange={(e) => setField({ address: e.target.value })} />
          </label>
          <label>
            {t("labWs.city")}
            <input className="field" value={profile.city} onChange={(e) => setField({ city: e.target.value })} />
          </label>
          <label>
            {t("labWs.phone")}
            <input className="field" value={profile.phone} onChange={(e) => setField({ phone: e.target.value })} />
          </label>
          <label>
            {t("labWs.lat")}
            <input className="field" inputMode="decimal" value={lat} onChange={(e) => setLat(e.target.value)} />
          </label>
          <label>
            {t("labWs.lng")}
            <input className="field" inputMode="decimal" value={lng} onChange={(e) => setLng(e.target.value)} />
          </label>
          <div className="span2 scheduleActions">
            <button className="btnLocation" type="button" onClick={fillMyLocation} disabled={locating}>
              {locating ? "⏳" : "📍"} {locating ? (fr ? "Localisation…" : "Locating…") : t("labWs.useMyLocation")}
            </button>
          </div>
          <label className="span2">
            {t("pharmacyDesk.hours")}
            <input
              className="field"
              value={profile.hours}
              placeholder="Mon–Sat 08:00–20:00"
              onChange={(e) => setField({ hours: e.target.value })}
            />
          </label>
          <label className="checkboxRow">
            <input type="checkbox" checked={profile.onDuty} onChange={(e) => setField({ onDuty: e.target.checked })} />{" "}
            {t("pharmacyDesk.onDuty")}
          </label>
          <label className="checkboxRow">
            <input
              type="checkbox"
              checked={profile.delivery}
              onChange={(e) => setField({ delivery: e.target.checked })}
            />{" "}
            {t("pharmacyDesk.delivery")}
          </label>
        </div>
      </Card>

      <Card
        kicker={t("pharmacyDesk.stockKicker")}
        title={t("pharmacyDesk.stockTitle", { count: rows.length })}
        actions={
          profile.stockUpdatedAt ? (
            <span className="muted">{t("pharmacyDesk.stockUpdated", { when: formatDateTime(profile.stockUpdatedAt) })}</span>
          ) : null
        }
      >
        <p className="muted">{t("pharmacyDesk.stockHint")}</p>
        <table className="table">
          <thead>
            <tr>
              <th>{t("pharmacyDesk.medicine")}</th>
              <th>{t("pharmacyDesk.availability")}</th>
              <th>{t("labWs.price")}</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.map((row, index) => (
              <tr key={index}>
                <td>
                  <input
                    className="field"
                    value={row.name}
                    placeholder="Amlodipine 5 mg"
                    onChange={(e) => setRow(index, { name: e.target.value })}
                  />
                </td>
                <td>
                  <select
                    className="field"
                    value={row.status}
                    onChange={(e) => setRow(index, { status: e.target.value as StockStatus })}
                  >
                    <option value="in_stock">{t("pharmacyDesk.stock.in_stock")}</option>
                    <option value="low">{t("pharmacyDesk.stock.low")}</option>
                    <option value="out">{t("pharmacyDesk.stock.out")}</option>
                  </select>
                </td>
                <td>
                  <input
                    className="field"
                    inputMode="numeric"
                    value={row.price}
                    onChange={(e) => setRow(index, { price: e.target.value.replace(/[^\d]/g, "") })}
                  />
                </td>
                <td>
                  <button
                    className="btn btnGhost btnSmall"
                    type="button"
                    onClick={() => setRows((current) => current.filter((_, i) => i !== index))}
                  >
                    {t("common.remove")}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <button
          className="btn btnGhost btnSmall"
          type="button"
          onClick={() => setRows((current) => [...current, { name: "", status: "in_stock", price: "" }])}
        >
          {t("pharmacyDesk.addMedicine")}
        </button>
      </Card>

      <div className="scheduleActions">
        <button className="btn btnSecondary" type="button" disabled={busy} onClick={() => void save(null)}>
          {busy ? t("doctor.saving") : t("labWs.save")}
        </button>
        {profile.published ? (
          <button className="btn btnGhost" type="button" disabled={busy} onClick={() => void save(false)}>
            {t("labWs.unpublish")}
          </button>
        ) : (
          <button className="btn btnPrimary" type="button" disabled={busy} onClick={() => void save(true)}>
            {t("labWs.publish")}
          </button>
        )}
      </div>
      {message ? (
        <p className="chip chipInfo" role="status">
          {message}
        </p>
      ) : null}
      <p className="muted">{t("pharmacyDesk.publishHint")}</p>
    </div>
  );
}
