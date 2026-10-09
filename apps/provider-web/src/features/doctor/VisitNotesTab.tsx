import { useState } from "react";
import { useTranslation } from "react-i18next";
import { api, type ClinicalRecord } from "../../shared/api";
import { useAuth } from "../../shared/auth";
import { formatDateTime } from "../../shared/format";
import { Card, EmptyState, ErrorBanner } from "../../shared/ui";
import type { DoctorChartState } from "./useDoctorChart";
import type { DoctorTabId } from "./tabs";

/** Visit-notes tab: writes a note that is hashed and pushed into the wallet. */
export function VisitNotesTab({
  chart,
  onGoto,
  onChanged,
}: {
  chart: DoctorChartState;
  onGoto: (tab: DoctorTabId) => void;
  onChanged: () => void;
}) {
  const { user, profile } = useAuth();
  const { t } = useTranslation();
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [savedHash, setSavedHash] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const patient = chart.detail?.patient;
  const visits = (chart.detail?.records || []).filter((item) => item.kind === "visit");

  async function saveNote() {
    if (!chart.selectedPhone || !note.trim()) return;
    setBusy(true);
    setError(null);
    setSavedHash(null);
    try {
      const event = (await api.addVisit(
        note.trim(),
        profile?.fullName || user?.name || "Clinician",
        profile?.facility || user?.facility || "",
        chart.selectedPhone,
      )) as ClinicalRecord;
      setSavedHash(event?.hash || null);
      setNote("");
      await chart.refreshDetail();
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("doctor.apiError"));
    } finally {
      setBusy(false);
    }
  }

  if (!chart.selectedPhone) {
    return (
      <Card>
        <EmptyState title={t("doctor.selectPatientFirst")} hint={t("doctor.selectPatientHint")} />
        <button className="btn btnPrimary" type="button" onClick={() => onGoto("patients")}>
          {t("doctor.goToPatients")}
        </button>
      </Card>
    );
  }

  return (
    <div className="stack">
      {error ? <ErrorBanner message={error} /> : null}

      <Card kicker={t("doctor.noteFor")} title={patient?.fullName || t("doctor.selectedPatient")}>
        <p className="muted">{t("doctor.noteHint")}</p>
        <textarea
          className="field noteArea"
          rows={7}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder={t("doctor.visitPlaceholder")}
        />
        <button className="btn btnPrimary btnBlock" type="button" disabled={busy || !note.trim()} onClick={saveNote}>
          {busy ? t("doctor.saving") : t("doctor.saveSummary")}
        </button>
        {savedHash ? (
          <p className="chip chipInfo">{t("doctor.summarySaved", { hash: savedHash })}</p>
        ) : null}
      </Card>

      <Card kicker={t("doctor.history")} title={t("doctor.recentNotes")}>
        {visits.length === 0 ? (
          <EmptyState title={t("doctor.noNotes")} />
        ) : (
          <ul className="noteList">
            {visits.map((item) => (
              <li key={item.id}>
                <div className="noteHead">
                  <strong>{item.title}</strong>
                  <span className="muted">{formatDateTime(item.date)}</span>
                </div>
                <p>{item.summary}</p>
                <div className="noteFoot">
                  <span className="chip chipInfo">{item.hash}</span>
                  <span className="muted">{item.actor}</span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
