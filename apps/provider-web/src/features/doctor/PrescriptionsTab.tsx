import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { api, type ClinicalRecord } from "../../shared/api";
import { useAuth } from "../../shared/auth";
import { formatDateTime } from "../../shared/format";
import { Card, EmptyState, ErrorBanner, Spinner, StatusPill } from "../../shared/ui";
import type { DoctorChartState } from "./useDoctorChart";
import type { DoctorTabId } from "./tabs";

type RefillRequest = {
  id: string;
  patientPhone: string;
  patientName: string;
  medication: string;
  dose?: string;
  facility?: string;
  note?: string;
  pharmacyId?: string | null;
  pharmacyName?: string;
  pharmacyAddress?: string;
  pharmacyPhone?: string;
  prescribedBy?: string;
  delivery?: boolean;
  status: string;
  requestedAt: string;
};

/** Prescriptions tab: write Rx into the wallet and work the refill queue. */
export function PrescriptionsTab({
  chart,
  onGoto,
  onChanged,
  onOpenChart,
}: {
  chart: DoctorChartState;
  onGoto: (tab: DoctorTabId) => void;
  onChanged: () => void;
  onOpenChart: (phone: string) => void;
}) {
  const { user, profile } = useAuth();
  const { t } = useTranslation();
  const [form, setForm] = useState({
    medication: "",
    dose: "",
    duration: "30 days",
    instructions: "",
  });
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [refills, setRefills] = useState<RefillRequest[]>([]);
  const [refillsLoading, setRefillsLoading] = useState(true);
  const [refillsError, setRefillsError] = useState<string | null>(null);
  const [refillBusy, setRefillBusy] = useState<string | null>(null);
  const [confirmDeclineId, setConfirmDeclineId] = useState<string | null>(null);
  const [confirmFulfillId, setConfirmFulfillId] = useState<string | null>(null);
  const [declineReasons, setDeclineReasons] = useState<Record<string, string>>({});
  const [rowBusy, setRowBusy] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editForm, setEditForm] = useState({
    medication: "",
    dose: "",
    duration: "",
    instructions: "",
  });
  const [confirmStopId, setConfirmStopId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const prescriptions = useMemo(
    () => (chart.detail?.records || []).filter((item) => item.kind === "prescription"),
    [chart.detail],
  );

  const loadRefills = useCallback(async () => {
    setRefillsLoading(true);
    setRefillsError(null);
    try {
      const data = await api.providerRefills("pending");
      setRefills((data.refillRequests as RefillRequest[]) || []);
    } catch (err) {
      setRefillsError(err instanceof Error ? err.message : t("doctor.refillsError"));
    } finally {
      setRefillsLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void loadRefills();
  }, [loadRefills]);

  async function savePrescription(event: FormEvent) {
    event.preventDefault();
    if (!chart.selectedPhone) return;
    if (!form.medication.trim()) {
      setError(t("doctor.medicationRequired"));
      return;
    }
    setBusy(true);
    setMessage(null);
    setError(null);
    try {
      const data = (await api.addPrescription({
        phone: chart.selectedPhone,
        medication: form.medication.trim(),
        dose: form.dose.trim(),
        duration: form.duration.trim(),
        instructions: form.instructions.trim(),
        facility: profile?.facility || user?.facility || "",
        actor: profile?.fullName || user?.name || "Clinician",
      })) as { prescription?: ClinicalRecord };
      const title = data?.prescription?.title || form.medication.trim();
      setMessage(t("doctor.prescriptionSaved", { medication: title }));
      setForm({ medication: "", dose: "", duration: "30 days", instructions: "" });
      await chart.refreshDetail();
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("doctor.apiError"));
    } finally {
      setBusy(false);
    }
  }

  async function decideRefill(request: RefillRequest, action: "fulfill" | "decline") {
    const reason = (declineReasons[request.id] || "").trim();
    if (action === "decline" && !reason) {
      setError(t("doctor.declineReasonRequired"));
      return;
    }
    setRefillBusy(request.id);
    setError(null);
    try {
      if (action === "fulfill") {
        await api.fulfillRefill(request.id);
      } else {
        await api.declineRefill(request.id, reason);
      }
      setDeclineReasons((current) => ({ ...current, [request.id]: "" }));
      setConfirmFulfillId(null);
      setConfirmDeclineId(null);
      await loadRefills();
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("doctor.refillsError"));
    } finally {
      setRefillBusy(null);
    }
  }

  function startEdit(item: ClinicalRecord) {
    setMessage(null);
    setError(null);
    setConfirmStopId(null);
    setConfirmDeleteId(null);
    setEditingId(item.id);
    setEditForm({
      medication: item.title || "",
      dose: item.details?.Dose === "As directed" ? "" : item.details?.Dose || "",
      duration: item.details?.Duration === "As directed" ? "" : item.details?.Duration || "",
      instructions: item.summary || "",
    });
  }

  async function saveEdit(item: ClinicalRecord) {
    if (!editForm.medication.trim()) {
      setError(t("doctor.medicationRequired"));
      return;
    }
    setRowBusy(item.id);
    setError(null);
    setMessage(null);
    try {
      const data = (await api.updatePrescription(item.id, {
        medication: editForm.medication.trim(),
        dose: editForm.dose.trim(),
        duration: editForm.duration.trim(),
        instructions: editForm.instructions.trim(),
      })) as { prescription?: ClinicalRecord };
      setMessage(
        t("doctor.prescriptionUpdated", {
          medication: data?.prescription?.title || editForm.medication.trim(),
        }),
      );
      setEditingId(null);
      await chart.refreshDetail();
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("doctor.apiError"));
    } finally {
      setRowBusy(null);
    }
  }

  async function stopPrescription(item: ClinicalRecord) {
    setRowBusy(item.id);
    setError(null);
    setMessage(null);
    try {
      await api.stopPrescription(item.id);
      setConfirmStopId(null);
      setMessage(t("doctor.prescriptionStopped", { medication: item.title }));
      await chart.refreshDetail();
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("doctor.apiError"));
    } finally {
      setRowBusy(null);
    }
  }

  async function deletePrescription(item: ClinicalRecord) {
    setRowBusy(item.id);
    setError(null);
    setMessage(null);
    try {
      await api.deletePrescription(item.id);
      setConfirmDeleteId(null);
      if (editingId === item.id) setEditingId(null);
      setMessage(t("doctor.prescriptionDeleted"));
      await chart.refreshDetail();
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("doctor.apiError"));
    } finally {
      setRowBusy(null);
    }
  }

  return (
    <div className="stack">
      {error ? <ErrorBanner message={error} /> : null}

      {!chart.selectedPhone ? (
        <Card>
          <EmptyState title={t("doctor.selectPatientFirst")} hint={t("doctor.selectPatientHint")} />
          <button className="btn btnPrimary" type="button" onClick={() => onGoto("patients")}>
            {t("doctor.goToPatients")}
          </button>
        </Card>
      ) : (
        <Card
          kicker={t("doctor.rxKicker")}
          title={t("doctor.rxTitle", { name: chart.detail?.patient?.fullName || t("doctor.selectedPatient") })}
        >
          <p className="muted">{t("doctor.rxHint")}</p>
          <form className="linkForm" onSubmit={savePrescription}>
            <label className="span2">
              {t("doctor.medication")}
              <input
                className="field"
                required
                value={form.medication}
                onChange={(e) => setForm((c) => ({ ...c, medication: e.target.value }))}
                placeholder="Amlodipine 5 mg"
              />
            </label>
            <label>
              {t("doctor.dose")}
              <input
                className="field"
                value={form.dose}
                onChange={(e) => setForm((c) => ({ ...c, dose: e.target.value }))}
                placeholder={t("doctor.dosePlaceholder")}
              />
            </label>
            <label>
              {t("doctor.duration")}
              <input
                className="field"
                value={form.duration}
                onChange={(e) => setForm((c) => ({ ...c, duration: e.target.value }))}
                placeholder="30 days"
              />
            </label>
            <label className="span2">
              {t("doctor.instructions")}
              <textarea
                className="field"
                rows={3}
                value={form.instructions}
                onChange={(e) => setForm((c) => ({ ...c, instructions: e.target.value }))}
                placeholder={t("doctor.instructionsPlaceholder")}
              />
            </label>
            <button className="btn btnPrimary span2" type="submit" disabled={busy}>
              {busy ? t("doctor.saving") : t("doctor.savePrescription")}
            </button>
          </form>
          {message ? <p className="chip chipInfo">{message}</p> : null}
        </Card>
      )}

      <Card kicker={t("doctor.activeRx")} title={t("doctor.activeRxHint")}>
        {prescriptions.length === 0 ? (
          <EmptyState title={t("doctor.noPrescriptions")} />
        ) : (
          <ul className="noteList">
            {prescriptions.map((item) => {
              const stopped = item.details?.Status === "Stopped";
              return (
                <li key={item.id}>
                  {editingId === item.id ? (
                    <div className="linkForm">
                      <label className="span2">
                        {t("doctor.medication")}
                        <input
                          className="field"
                          value={editForm.medication}
                          onChange={(e) =>
                            setEditForm((c) => ({ ...c, medication: e.target.value }))
                          }
                        />
                      </label>
                      <label>
                        {t("doctor.dose")}
                        <input
                          className="field"
                          value={editForm.dose}
                          onChange={(e) => setEditForm((c) => ({ ...c, dose: e.target.value }))}
                        />
                      </label>
                      <label>
                        {t("doctor.duration")}
                        <input
                          className="field"
                          value={editForm.duration}
                          onChange={(e) =>
                            setEditForm((c) => ({ ...c, duration: e.target.value }))
                          }
                        />
                      </label>
                      <label className="span2">
                        {t("doctor.instructions")}
                        <textarea
                          className="field"
                          rows={3}
                          value={editForm.instructions}
                          onChange={(e) =>
                            setEditForm((c) => ({ ...c, instructions: e.target.value }))
                          }
                        />
                      </label>
                      <div className="rowGap span2">
                        <button
                          className="btn btnPrimary btnSmall"
                          type="button"
                          disabled={rowBusy === item.id}
                          onClick={() => void saveEdit(item)}
                        >
                          {rowBusy === item.id ? t("doctor.saving") : t("doctor.saveChanges")}
                        </button>
                        <button
                          className="btn btnGhost btnSmall"
                          type="button"
                          onClick={() => setEditingId(null)}
                        >
                          {t("common.cancel")}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="noteHead">
                        <strong>{item.title}</strong>
                        <StatusPill status={item.details?.Status || "active"} />
                      </div>
                      <span className="muted">{item.subtitle}</span>
                      <p>{item.summary}</p>
                      <div className="noteFoot">
                        <span className="chip chipInfo">{item.hash}</span>
                        <span className="muted">{item.actor}</span>
                      </div>
                      <div className="rowGap">
                        <button
                          className="btn btnGhost btnSmall"
                          type="button"
                          disabled={rowBusy === item.id}
                          onClick={() => startEdit(item)}
                        >
                          {t("doctor.edit")}
                        </button>
                        {!stopped && confirmStopId !== item.id ? (
                          <button
                            className="btn btnGhost btnSmall"
                            type="button"
                            disabled={rowBusy === item.id}
                            onClick={() => {
                              setConfirmDeleteId(null);
                              setConfirmStopId(item.id);
                            }}
                          >
                            {t("doctor.stop")}
                          </button>
                        ) : null}
                        {confirmStopId === item.id ? (
                          <>
                            <button
                              className="btn btnDanger btnSmall"
                              type="button"
                              disabled={rowBusy === item.id}
                              onClick={() => void stopPrescription(item)}
                            >
                              {t("doctor.confirmStop")}
                            </button>
                            <button
                              className="btn btnGhost btnSmall"
                              type="button"
                              onClick={() => setConfirmStopId(null)}
                            >
                              {t("common.cancel")}
                            </button>
                          </>
                        ) : null}
                        {confirmDeleteId === item.id ? (
                          <>
                            <button
                              className="btn btnDanger btnSmall"
                              type="button"
                              disabled={rowBusy === item.id}
                              onClick={() => void deletePrescription(item)}
                            >
                              {t("common.confirmDelete")}
                            </button>
                            <button
                              className="btn btnGhost btnSmall"
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                            >
                              {t("common.cancel")}
                            </button>
                          </>
                        ) : (
                          <button
                            className="btn btnGhost btnSmall"
                            type="button"
                            disabled={rowBusy === item.id}
                            onClick={() => {
                              setConfirmStopId(null);
                              setConfirmDeleteId(item.id);
                            }}
                          >
                            {t("common.remove")}
                          </button>
                        )}
                      </div>
                    </>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      <Card
        kicker={t("doctor.refillsKicker")}
        title={t("doctor.refillsTitle")}
        actions={
          <button className="btn btnGhost btnSmall" type="button" onClick={() => void loadRefills()}>
            {t("doctor.refresh")}
          </button>
        }
      >
        <p className="muted">{t("doctor.refillsHint")}</p>
        {refillsLoading ? <Spinner label={t("doctor.loadingRefills")} /> : null}
        {refillsError ? <ErrorBanner message={refillsError} onRetry={() => void loadRefills()} /> : null}
        {!refillsLoading && refills.length === 0 ? (
          <EmptyState title={t("doctor.noRefills")} hint={t("doctor.noRefillsHint")} />
        ) : null}
        <ul className="refillList">
          {refills.map((request) => (
            <li key={request.id} className="refillItem">
              <div className="refillBody">
                <strong>{request.medication}</strong>
                <span className="muted">
                  {request.patientName} · {request.patientPhone}
                  {request.dose ? ` · ${request.dose}` : ""}
                </span>
                {request.prescribedBy ? (
                  <span className="muted">
                    {t("doctor.refillPrescriber", { name: request.prescribedBy })}
                    {request.facility ? ` · ${request.facility}` : ""}
                  </span>
                ) : null}
                <span className="chip chipInfo">
                  {request.pharmacyName
                    ? t("doctor.refillPharmacy", {
                        name: request.pharmacyName,
                        address: request.pharmacyAddress ? ` (${request.pharmacyAddress})` : "",
                      })
                    : t("doctor.refillNoPharmacy")}
                </span>
                <span className="chip">
                  {request.delivery
                    ? t("doctor.refillDelivery")
                    : t("doctor.refillPickup")}
                </span>
                {request.pharmacyName && request.pharmacyPhone ? (
                  <span className="muted">{request.pharmacyPhone}</span>
                ) : null}
                {request.note ? <p className="muted">{request.note}</p> : null}
                <span className="threadMeta">{formatDateTime(request.requestedAt)}</span>
              </div>
              <div className="scheduleActions">
                {confirmFulfillId === request.id ? (
                  <>
                    <button
                      className="btn btnPrimary btnSmall"
                      type="button"
                      disabled={refillBusy === request.id}
                      onClick={() => void decideRefill(request, "fulfill")}
                    >
                      {t("common.confirmYes")}
                    </button>
                    <button
                      className="btn btnGhost btnSmall"
                      type="button"
                      onClick={() => setConfirmFulfillId(null)}
                    >
                      {t("common.cancel")}
                    </button>
                  </>
                ) : (
                  <button
                    className="btn btnPrimary btnSmall"
                    type="button"
                    disabled={refillBusy === request.id}
                    onClick={() => {
                      setConfirmDeclineId(null);
                      setConfirmFulfillId(request.id);
                    }}
                  >
                    {t("doctor.fulfill")}
                  </button>
                )}
                {confirmDeclineId === request.id ? (
                  <>
                    <input
                      className="field"
                      aria-label={t("doctor.declineReason")}
                      placeholder={t("doctor.declineReasonPlaceholder")}
                      value={declineReasons[request.id] || ""}
                      onChange={(e) =>
                        setDeclineReasons((c) => ({ ...c, [request.id]: e.target.value }))
                      }
                    />
                    <button
                      className="btn btnDanger btnSmall"
                      type="button"
                      disabled={
                        refillBusy === request.id || !(declineReasons[request.id] || "").trim()
                      }
                      onClick={() => {
                        setConfirmDeclineId(null);
                        void decideRefill(request, "decline");
                      }}
                    >
                      {t("common.confirmDecline")}
                    </button>
                    <button
                      className="btn btnGhost btnSmall"
                      type="button"
                      onClick={() => setConfirmDeclineId(null)}
                    >
                      {t("common.cancel")}
                    </button>
                  </>
                ) : (
                  <button
                    className="btn btnGhost btnSmall"
                    type="button"
                    disabled={refillBusy === request.id}
                    onClick={() => {
                      setConfirmFulfillId(null);
                      setConfirmDeclineId(request.id);
                    }}
                  >
                    {t("doctor.decline")}
                  </button>
                )}
                <button
                  className="btn btnSecondary btnSmall"
                  type="button"
                  onClick={() => onOpenChart(request.patientPhone)}
                >
                  {t("doctor.openChart")}
                </button>
              </div>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
