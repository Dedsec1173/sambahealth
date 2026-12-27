import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import type { Patient } from "../../data/demo";
import { patient as demoPatient } from "../../data/demo";
import {
  api,
  type LabBookingStatus,
  type LabCatalogExam,
  type LabExamOffer,
  type LabProfile,
  type LabQueueBooking,
} from "../../shared/api";
import { useAuth } from "../../shared/auth";
import { ApprovalBanner } from "../../shared/ApprovalBanner";
import { formatDateTime } from "../../shared/format";
import { Card, EmptyState, ErrorBanner, Spinner, StatusPill } from "../../shared/ui";
import { ScanCode } from "../scan/ScanCode";

type LabTab = "queue" | "profile" | "code";

const PDF_MAX_BYTES = 3 * 1024 * 1024;

function fcfa(amount: number | null | undefined) {
  if (amount == null) return "";
  return `${amount.toLocaleString("fr-FR")} FCFA`;
}

function pillStatus(status: LabBookingStatus) {
  if (status === "completed" || status === "confirmed" || status === "sample_received") return "approved";
  if (status === "declined" || status === "cancelled") return "cancelled";
  return "pending";
}

/** Read a picked file as a data: URL (for the PDF report). */
function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(reader.error || new Error("Could not read the file."));
    reader.readAsDataURL(file);
  });
}

async function openReport(reportId: string) {
  const blob = await api.downloadLabReport(reportId);
  const url = URL.createObjectURL(blob);
  window.open(url, "_blank", "noopener");
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/**
 * Laboratory workspace: the third account type next to doctors and pharmacies.
 *  - Queue: sample-collection requests from patients (confirm, decline, mark
 *    the sample received, post results with values and/or a PDF).
 *  - Profile: location pin, opening hours and the exam catalog with prices
 *    that patients search by distance.
 *  - Share code: the original consent-code result upload.
 */
export function LabHome() {
  const { t } = useTranslation();
  const [tab, setTab] = useState<LabTab>("queue");
  const tabs: { id: LabTab; label: string }[] = [
    { id: "queue", label: t("labWs.tabQueue") },
    { id: "profile", label: t("labWs.tabProfile") },
    { id: "code", label: t("labWs.tabCode") },
  ];
  return (
    <div className="grid">
      <div>
        <p className="kicker">{t("labWs.kicker")}</p>
        <h1 className="pageTitle">{t("labWs.title")}</h1>
        <p className="muted">{t("labWs.intro")}</p>
        <ApprovalBanner />
      </div>
      <div className="tabBar" role="tablist" aria-label={t("labWs.title")}>
        {tabs.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={tab === item.id}
            className={`tabButton${tab === item.id ? " isActive" : ""}`}
            onClick={() => setTab(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>
      {tab === "queue" ? <LabQueue /> : tab === "profile" ? <LabProfileEditor /> : <LabShareCodeUpload />}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Queue
// ---------------------------------------------------------------------------

type ResultRow = { name: string; value: string; unit: string; range: string; flag: string };

function LabQueue() {
  const { t, i18n } = useTranslation();
  const fr = i18n.language?.startsWith("fr");
  const [status, setStatus] = useState("active");
  const [bookings, setBookings] = useState<LabQueueBooking[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [resultFor, setResultFor] = useState<string | null>(null);
  const [declineFor, setDeclineFor] = useState<string | null>(null);
  const [confirmFor, setConfirmFor] = useState<string | null>(null);
  const [declineReason, setDeclineReason] = useState("");
  const [message, setMessage] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const data = await api.labQueue(status);
      setBookings(data.bookings || []);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : t("labWs.loadError"));
    } finally {
      setLoading(false);
    }
  }, [status, t]);

  useEffect(() => {
    void load();
  }, [load]);

  async function act(booking: LabQueueBooking, action: "confirm" | "decline" | "sample", body: Record<string, unknown> = {}) {
    setBusyId(booking.id);
    setActionError(null);
    setMessage(null);
    try {
      await api.labBookingAction(booking.id, action, body);
      setMessage(t(`labWs.done.${action}`, { name: booking.patientName }));
      setDeclineFor(null);
      setConfirmFor(null);
      setDeclineReason("");
      await load();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : t("labWs.actionError"));
    } finally {
      setBusyId(null);
    }
  }

  const examName = (exam: LabQueueBooking["exams"][number]) => (fr ? exam.nameFr || exam.name : exam.name);

  return (
    <Card
      kicker={t("labWs.queueKicker")}
      title={t("labWs.queueTitle")}
      actions={
        <>
          <select className="field" value={status} onChange={(e) => setStatus(e.target.value)} aria-label={t("labWs.filter")}>
            <option value="active">{t("labWs.filterActive")}</option>
            <option value="completed">{t("labWs.status.completed")}</option>
            <option value="declined">{t("labWs.status.declined")}</option>
            <option value="cancelled">{t("labWs.status.cancelled")}</option>
            <option value="">{t("labWs.filterAll")}</option>
          </select>
          <button className="btn btnGhost btnSmall" type="button" onClick={() => void load()}>
            {t("doctor.refresh")}
          </button>
        </>
      }
    >
      {loadError ? <ErrorBanner message={loadError} onRetry={() => void load()} /> : null}
      {actionError ? <ErrorBanner message={actionError} /> : null}
      {message ? <p className="chip chipInfo">{message}</p> : null}
      {loading ? <Spinner label={t("common.loading")} /> : null}
      {!loading && !loadError && bookings.length === 0 ? (
        <EmptyState title={t("labWs.emptyQueue")} hint={t("labWs.emptyQueueHint")} />
      ) : null}
      <ul className="refillList">
        {bookings.map((booking) => (
          <li key={booking.id} className="refillItem">
            <div className="refillBody">
              <strong>
                {booking.patientName}
                {booking.patientSambaId ? <span className="muted"> · {booking.patientSambaId}</span> : null}
              </strong>
              <span>{booking.exams.map(examName).join(", ")}</span>
              <span className="muted">
                {formatDateTime(booking.when)}
                {booking.totalPrice ? ` · ${fcfa(booking.totalPrice)}` : ""}
                {booking.prescriberName ? ` · ${t("labWs.prescribedBy", { name: booking.prescriberName })}` : ""}
              </span>
              {booking.exams.some((exam) => exam.fasting) ? (
                <span className="chip">{t("labWs.fasting")}</span>
              ) : null}
              {booking.note ? <p className="muted">“{booking.note}”</p> : null}
              <StatusPill status={pillStatus(booking.status)} label={t(`labWs.status.${booking.status}`)} />
              {declineFor === booking.id ? (
                <div className="linkForm" style={{ marginTop: 8 }}>
                  <label className="span2">
                    {t("labWs.declineReason")}
                    <input
                      className="field"
                      value={declineReason}
                      maxLength={200}
                      onChange={(e) => setDeclineReason(e.target.value)}
                    />
                  </label>
                  <button
                    className="btn btnPrimary btnSmall"
                    type="button"
                    disabled={busyId === booking.id}
                    onClick={() => void act(booking, "decline", { reason: declineReason })}
                  >
                    {t("labWs.declineConfirm")}
                  </button>
                  <button className="btn btnGhost btnSmall" type="button" onClick={() => setDeclineFor(null)}>
                    {t("common.cancel")}
                  </button>
                </div>
              ) : null}
              {resultFor === booking.id ? (
                <ResultForm
                  booking={booking}
                  examName={examName}
                  onCancel={() => setResultFor(null)}
                  onDone={async () => {
                    setResultFor(null);
                    setMessage(t("labWs.done.result", { name: booking.patientName }));
                    await load();
                  }}
                />
              ) : null}
            </div>
            <div className="scheduleActions">
              {booking.status === "requested" && confirmFor !== booking.id ? (
                <button
                  className="btn btnPrimary btnSmall"
                  type="button"
                  disabled={busyId === booking.id}
                  onClick={() => setConfirmFor(booking.id)}
                >
                  {t("labWs.confirm")}
                </button>
              ) : null}
              {booking.status === "requested" && confirmFor === booking.id ? (
                <>
                  <button
                    className="btn btnPrimary btnSmall"
                    type="button"
                    disabled={busyId === booking.id}
                    onClick={() => void act(booking, "confirm")}
                  >
                    {t("common.confirmYes")}
                  </button>
                  <button
                    className="btn btnGhost btnSmall"
                    type="button"
                    disabled={busyId === booking.id}
                    onClick={() => setConfirmFor(null)}
                  >
                    {t("common.cancel")}
                  </button>
                </>
              ) : null}
              {booking.status === "requested" || booking.status === "confirmed" ? (
                <button
                  className="btn btnSecondary btnSmall"
                  type="button"
                  disabled={busyId === booking.id}
                  onClick={() => void act(booking, "sample")}
                >
                  {t("labWs.sampleReceived")}
                </button>
              ) : null}
              {booking.status === "confirmed" || booking.status === "sample_received" ? (
                <button
                  className="btn btnPrimary btnSmall"
                  type="button"
                  disabled={busyId === booking.id}
                  onClick={() => setResultFor(booking.id)}
                >
                  {t("labWs.enterResults")}
                </button>
              ) : null}
              {booking.status === "requested" || booking.status === "confirmed" ? (
                <button
                  className="btn btnGhost btnSmall"
                  type="button"
                  disabled={busyId === booking.id}
                  onClick={() => setDeclineFor(booking.id)}
                >
                  {t("labWs.decline")}
                </button>
              ) : null}
              {booking.reportId ? (
                <button
                  className="btn btnGhost btnSmall"
                  type="button"
                  onClick={() => void openReport(booking.reportId!).catch((err) => setActionError(String(err?.message || err)))}
                >
                  {t("labWs.viewReport")}
                </button>
              ) : null}
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function ResultForm({
  booking,
  examName,
  onCancel,
  onDone,
}: {
  booking: LabQueueBooking;
  examName: (exam: LabQueueBooking["exams"][number]) => string;
  onCancel: () => void;
  onDone: () => Promise<void>;
}) {
  const { t } = useTranslation();
  const [summary, setSummary] = useState("");
  const [rows, setRows] = useState<ResultRow[]>(() =>
    booking.exams.map((exam) => ({ name: examName(exam), value: "", unit: "", range: "", flag: "" })),
  );
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function update(index: number, patch: Partial<ResultRow>) {
    setRows((current) => current.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    const values = rows.filter((row) => row.name.trim() && row.value.trim());
    if (!summary.trim() && !values.length && !file) {
      setError(t("labWs.resultRequired"));
      return;
    }
    if (file && file.size > PDF_MAX_BYTES) {
      setError(t("labWs.pdfTooLarge"));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const attachment = file ? { name: file.name, dataUrl: await readAsDataUrl(file) } : undefined;
      await api.labBookingAction(booking.id, "result", {
        summary: summary.trim() || (file && !values.length ? t("labWs.pdfOnlySummary") : ""),
        values,
        ...(attachment ? { attachment } : {}),
      });
      await onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("labWs.actionError"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="stack" style={{ marginTop: 10 }} onSubmit={submit}>
      <p className="muted">{t("labWs.resultHint")}</p>
      <table className="table">
        <thead>
          <tr>
            <th>{t("labWs.resultName")}</th>
            <th>{t("labWs.resultValue")}</th>
            <th>{t("labWs.resultUnit")}</th>
            <th>{t("labWs.resultRange")}</th>
            <th>{t("labWs.resultFlag")}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr key={index}>
              <td>
                <input className="field" value={row.name} onChange={(e) => update(index, { name: e.target.value })} />
              </td>
              <td>
                <input className="field" value={row.value} onChange={(e) => update(index, { value: e.target.value })} />
              </td>
              <td>
                <input className="field" value={row.unit} onChange={(e) => update(index, { unit: e.target.value })} />
              </td>
              <td>
                <input className="field" value={row.range} onChange={(e) => update(index, { range: e.target.value })} />
              </td>
              <td>
                <select className="field" value={row.flag} onChange={(e) => update(index, { flag: e.target.value })}>
                  <option value="">—</option>
                  <option value="normal">{t("labWs.flag.normal")}</option>
                  <option value="low">{t("labWs.flag.low")}</option>
                  <option value="high">{t("labWs.flag.high")}</option>
                  <option value="abnormal">{t("labWs.flag.abnormal")}</option>
                </select>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <button
        className="btn btnGhost btnSmall"
        type="button"
        onClick={() => setRows((current) => [...current, { name: "", value: "", unit: "", range: "", flag: "" }])}
      >
        {t("labWs.addValue")}
      </button>
      <label>
        {t("labWs.summary")}
        <textarea className="field" rows={3} value={summary} onChange={(e) => setSummary(e.target.value)} />
      </label>
      <label>
        {t("labWs.pdf")}
        <input
          className="field"
          type="file"
          accept="application/pdf"
          onChange={(e) => setFile(e.target.files?.[0] || null)}
        />
      </label>
      {error ? <ErrorBanner message={error} /> : null}
      <div className="scheduleActions">
        <button className="btn btnPrimary" type="submit" disabled={busy}>
          {busy ? t("doctor.saving") : t("labWs.sendResults")}
        </button>
        <button className="btn btnGhost" type="button" onClick={onCancel}>
          {t("common.cancel")}
        </button>
      </div>
      <p className="muted">{t("labWs.resultPrivacy")}</p>
    </form>
  );
}

// ---------------------------------------------------------------------------
// Profile: location, hours, exam catalog with prices
// ---------------------------------------------------------------------------

const DAY_KEYS = [1, 2, 3, 4, 5, 6, 0];

function LabProfileEditor() {
  const { t, i18n } = useTranslation();
  const fr = i18n.language?.startsWith("fr");
  const [profile, setProfile] = useState<LabProfile | null>(null);
  const [catalog, setCatalog] = useState<LabCatalogExam[]>([]);
  const [name, setName] = useState("");
  const [lat, setLat] = useState("");
  const [lng, setLng] = useState("");
  const [offers, setOffers] = useState<Record<string, { on: boolean; price: string; turnaround: string }>>({});
  const [filter, setFilter] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [locating, setLocating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await api.labWorkspaceProfile();
      setProfile(data.profile);
      setCatalog(data.catalog || []);
      setName(data.name);
      setLat(data.profile.lat == null ? "" : String(data.profile.lat));
      setLng(data.profile.lng == null ? "" : String(data.profile.lng));
      const next: Record<string, { on: boolean; price: string; turnaround: string }> = {};
      for (const exam of data.catalog || []) {
        const offer = data.profile.exams.find((item) => item.code === exam.code);
        next[exam.code] = {
          on: Boolean(offer),
          price: offer?.price == null ? "" : String(offer.price),
          turnaround: offer?.turnaroundHours == null ? "" : String(offer.turnaroundHours),
        };
      }
      setOffers(next);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("labWs.loadError"));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void load();
  }, [load]);

  const visibleCatalog = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return catalog;
    return catalog.filter((exam) => `${exam.name} ${exam.nameFr} ${exam.code}`.toLowerCase().includes(q));
  }, [catalog, filter]);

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
    const chosen = Object.entries(offers).filter(([, offer]) => offer.on);
    // Refuse a blank, negative, decimal or non-numeric price instead of
    // silently saving it as 0 or turning "-100" into 100.
    const badPrice = chosen.find(([, offer]) => !/^\d+$/.test(offer.price.trim()) || Number(offer.price) <= 0);
    const badTurnaround = chosen.find(
      ([, offer]) => offer.turnaround.trim() !== "" && (!/^\d+$/.test(offer.turnaround.trim()) || Number(offer.turnaround) <= 0),
    );
    if (badPrice || badTurnaround) {
      const [code] = (badPrice || badTurnaround)!;
      const exam = catalog.find((item) => item.code === code);
      const examName = exam ? (fr ? exam.nameFr : exam.name) : code;
      setError(t(badPrice ? "labWs.badPrice" : "labWs.badTurnaround", { exam: examName }));
      setBusy(false);
      return;
    }
    const exams: LabExamOffer[] = chosen.map(([code, offer]) => ({
      code,
      price: Number(offer.price.trim()),
      turnaroundHours: offer.turnaround.trim() === "" ? null : Number(offer.turnaround),
    }));
    try {
      const data = await api.saveLabWorkspaceProfile({
        ...(lat.trim() || lng.trim() ? { lat: Number(lat), lng: Number(lng) } : {}),
        address: profile.address,
        city: profile.city,
        phone: profile.phone,
        hours: profile.hours,
        homeCollection: profile.homeCollection,
        slotCapacity: profile.slotCapacity,
        exams,
        published: publish == null ? profile.published : publish,
      });
      setProfile(data.profile);
      setMessage(data.profile.published ? t("labWs.savedPublished") : t("labWs.saved"));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("labWs.actionError"));
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <Spinner label={t("common.loading")} />;
  if (!profile) return error ? <ErrorBanner message={error} onRetry={() => void load()} /> : null;

  const setField = (patch: Partial<LabProfile>) => setProfile((current) => (current ? { ...current, ...patch } : current));
  const toggleDay = (day: number) =>
    setField({
      hours: {
        ...profile.hours,
        days: profile.hours.days.includes(day)
          ? profile.hours.days.filter((item) => item !== day)
          : [...profile.hours.days, day].sort(),
      },
    });

  return (
    <div className="stack">
      {error ? <ErrorBanner message={error} /> : null}
      {message ? <p className="chip chipInfo">{message}</p> : null}
      <Card
        kicker={t("labWs.profileKicker")}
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
            {lat && lng ? (
              <a
                className="btn btnGhost btnSmall"
                href={`https://www.openstreetmap.org/?mlat=${encodeURIComponent(lat)}&mlon=${encodeURIComponent(lng)}#map=17/${encodeURIComponent(lat)}/${encodeURIComponent(lng)}`}
                target="_blank"
                rel="noreferrer"
              >
                {t("labWs.checkOnMap")}
              </a>
            ) : null}
          </div>
          <label>
            {t("labWs.opens")}
            <input
              className="field"
              type="time"
              value={profile.hours.open}
              onChange={(e) => setField({ hours: { ...profile.hours, open: e.target.value } })}
            />
          </label>
          <label>
            {t("labWs.closes")}
            <input
              className="field"
              type="time"
              value={profile.hours.close}
              onChange={(e) => setField({ hours: { ...profile.hours, close: e.target.value } })}
            />
          </label>
          <fieldset className="span2 dayChoices">
            <legend>{t("labWs.days")}</legend>
            {DAY_KEYS.map((day) => (
              <label key={day} className="checkboxRow">
                <input
                  type="checkbox"
                  checked={profile.hours.days.includes(day)}
                  onChange={() => toggleDay(day)}
                />{" "}
                {t(`labWs.day.${day}`)}
              </label>
            ))}
          </fieldset>
          <label>
            {t("labWs.slotCapacity")}
            <input
              className="field"
              type="number"
              min={1}
              max={20}
              value={profile.slotCapacity}
              onChange={(e) => setField({ slotCapacity: Number(e.target.value) || 1 })}
            />
          </label>
          <label className="checkboxRow">
            <input
              type="checkbox"
              checked={profile.homeCollection}
              onChange={(e) => setField({ homeCollection: e.target.checked })}
            />{" "}
            {t("labWs.homeCollection")}
          </label>
        </div>
      </Card>

      <Card
        kicker={t("labWs.catalogKicker")}
        title={t("labWs.catalogTitle", { count: Object.values(offers).filter((offer) => offer.on).length })}
        actions={
          <input
            className="field"
            placeholder={t("labWs.catalogFilter")}
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          />
        }
      >
        <table className="table">
          <thead>
            <tr>
              <th>{t("labWs.offered")}</th>
              <th>{t("labWs.exam")}</th>
              <th>{t("labWs.price")}</th>
              <th>{t("labWs.turnaround")}</th>
            </tr>
          </thead>
          <tbody>
            {visibleCatalog.map((exam) => {
              const offer = offers[exam.code] || { on: false, price: "", turnaround: "" };
              const patch = (next: Partial<typeof offer>) =>
                setOffers((current) => ({ ...current, [exam.code]: { ...offer, ...next } }));
              return (
                <tr key={exam.code}>
                  <td>
                    <input
                      type="checkbox"
                      aria-label={fr ? exam.nameFr : exam.name}
                      checked={offer.on}
                      onChange={(e) => patch({ on: e.target.checked })}
                    />
                  </td>
                  <td>
                    <strong>{fr ? exam.nameFr : exam.name}</strong>
                    <span className="muted"> · {exam.sample}{exam.fasting ? ` · ${t("labWs.fasting")}` : ""}</span>
                  </td>
                  <td>
                    <input
                      className="field"
                      inputMode="numeric"
                      disabled={!offer.on}
                      value={offer.price}
                      aria-invalid={offer.on && !/^\d+$/.test(offer.price.trim()) ? true : undefined}
                      onChange={(e) => patch({ price: e.target.value })}
                    />
                  </td>
                  <td>
                    <input
                      className="field"
                      inputMode="numeric"
                      disabled={!offer.on}
                      value={offer.turnaround}
                      onChange={(e) => patch({ turnaround: e.target.value })}
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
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
      <p className="muted">{t("labWs.publishHint")}</p>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Share-code upload (walk-in patients with a consent code)
// ---------------------------------------------------------------------------

function LabShareCodeUpload() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const [code, setCode] = useState("");
  const [opened, setOpened] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [patient, setPatient] = useState<Patient>(demoPatient);
  const [requestTitle, setRequestTitle] = useState("Laboratory report");
  const [rows, setRows] = useState<ResultRow[]>([{ name: "", value: "", unit: "", range: "", flag: "" }]);
  const [summary, setSummary] = useState("");
  const [savedHash, setSavedHash] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setSavedHash(null);
    setBusy(true);
    try {
      const data = await api.lab(code.trim().toUpperCase());
      setPatient(data.patient);
      setRequestTitle(data.request?.title || "Laboratory report");
      setError(null);
      setOpened(true);
    } catch (err) {
      setOpened(false);
      setError(err instanceof Error ? err.message : t("labWs.consentError"));
    } finally {
      setBusy(false);
    }
  }

  async function upload() {
    const values = rows.filter((row) => row.name.trim() && row.value.trim());
    if (!values.length && !summary.trim()) {
      setError(t("labWs.resultRequired"));
      return;
    }
    setBusy(true);
    try {
      const details: Record<string, string> = {};
      for (const row of values) {
        details[row.name.trim()] = [row.value.trim(), row.unit.trim()].filter(Boolean).join(" ") +
          (row.range.trim() ? ` (ref ${row.range.trim()})` : "");
      }
      const event = await api.addLab({
        code: code.trim().toUpperCase(),
        title: requestTitle,
        subtitle: "Posted by laboratory",
        summary: summary.trim() || values.map((row) => `${row.name} ${row.value}${row.unit ? ` ${row.unit}` : ""}`).join(", "),
        facility: user?.facility,
        actor: user?.name,
        details,
      });
      setSavedHash(event.hash);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("labWs.actionError"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="stack">
      <form className="card" onSubmit={onSubmit}>
        <p className="muted">{t("labWs.codeIntro")}</p>
        <label>
          {t("labWs.accessCode")}
          <input className="field" value={code} onChange={(e) => setCode(e.target.value)} placeholder="SH-XXXX-XXXX" />
        </label>
        <button className="btn btnPrimary btnBlock" type="submit" disabled={busy || !code.trim()}>
          {t("labWs.checkConsent")}
        </button>
        <ScanCode onCode={setCode} />
        {error ? <p className="chipAlert">{error}</p> : null}
      </form>
      {opened ? (
        <section className="card">
          <h2>{patient.fullName}</h2>
          <p className="muted">{patient.sambaId}</p>
          <label>
            {t("labWs.reportTitle")}
            <input className="field" value={requestTitle} onChange={(e) => setRequestTitle(e.target.value)} />
          </label>
          <table className="table">
            <thead>
              <tr>
                <th>{t("labWs.resultName")}</th>
                <th>{t("labWs.resultValue")}</th>
                <th>{t("labWs.resultUnit")}</th>
                <th>{t("labWs.resultRange")}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row, index) => (
                <tr key={index}>
                  {(["name", "value", "unit", "range"] as const).map((key) => (
                    <td key={key}>
                      <input
                        className="field"
                        value={row[key]}
                        onChange={(e) =>
                          setRows((current) =>
                            current.map((item, i) => (i === index ? { ...item, [key]: e.target.value } : item)),
                          )
                        }
                      />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          <button
            className="btn btnGhost btnSmall"
            type="button"
            onClick={() => setRows((current) => [...current, { name: "", value: "", unit: "", range: "", flag: "" }])}
          >
            {t("labWs.addValue")}
          </button>
          <label>
            {t("labWs.summary")}
            <textarea className="field" rows={2} value={summary} onChange={(e) => setSummary(e.target.value)} />
          </label>
          <button className="btn btnPrimary btnBlock" type="button" onClick={upload} disabled={busy}>
            {t("labWs.uploadReport")}
          </button>
          {savedHash ? (
            <p className="chip" style={{ marginTop: 12 }}>
              {t("labWs.uploaded", { hash: savedHash })}
            </p>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}
