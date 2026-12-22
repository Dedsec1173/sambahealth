import { FormEvent, useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { api, type Colleague, type Referral, type ReferralUrgency } from "../../shared/api";
import { formatDateTime } from "../../shared/format";
import { Card, EmptyState, ErrorBanner, Spinner, StatusPill } from "../../shared/ui";
import type { DoctorChartState } from "./useDoctorChart";
import type { DoctorTabId } from "./tabs";

/**
 * Referrals tab — hand a consented patient to another doctor and answer the
 * ones sent to you. Every referral is written to the patient's audit trail, so
 * the wallet always shows who shared the record and why.
 */
export function ReferralsTab({
  chart,
  onGoto,
  onChanged,
}: {
  chart: DoctorChartState;
  onGoto: (tab: DoctorTabId) => void;
  onChanged: () => void;
}) {
  const { t } = useTranslation();
  const [incoming, setIncoming] = useState<Referral[]>([]);
  const [outgoing, setOutgoing] = useState<Referral[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [colleagues, setColleagues] = useState<Colleague[]>([]);
  const [colleaguesError, setColleaguesError] = useState<string | null>(null);
  const [form, setForm] = useState({
    toClinicianId: "",
    reason: "",
    urgency: "routine" as ReferralUrgency,
    note: "",
  });
  const [busy, setBusy] = useState(false);
  const [respondId, setRespondId] = useState<string | null>(null);
  const [confirmDeclineId, setConfirmDeclineId] = useState<string | null>(null);
  const [outgoingBusy, setOutgoingBusy] = useState<string | null>(null);
  const [confirmOutgoing, setConfirmOutgoing] = useState<{
    id: string;
    action: "withdraw" | "close";
  } | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const selectedPhone = chart.selectedPhone;

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await api.providerReferrals();
      setIncoming(data.incoming || []);
      setOutgoing(data.outgoing || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("doctor.referralsError"));
    } finally {
      setLoading(false);
    }
  }, [t]);

  const loadColleagues = useCallback(async () => {
    setColleaguesError(null);
    try {
      const data = await api.colleagues();
      setColleagues(data.colleagues || []);
    } catch (err) {
      setColleaguesError(err instanceof Error ? err.message : t("doctor.colleaguesError"));
    }
  }, [t]);

  useEffect(() => {
    void load();
    void loadColleagues();
  }, [load, loadColleagues]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!selectedPhone) return;
    if (!form.toClinicianId) {
      setError(t("doctor.referralTargetRequired"));
      return;
    }
    if (form.reason.trim().length < 5) {
      setError(t("doctor.referralReasonRequired"));
      return;
    }
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const data = await api.createReferral({
        patientPhone: selectedPhone,
        toClinicianId: form.toClinicianId,
        reason: form.reason.trim(),
        urgency: form.urgency,
        note: form.note.trim(),
      });
      setMessage(t("doctor.referralSaved", { name: data.referral.toClinicianName }));
      setForm({ toClinicianId: "", reason: "", urgency: "routine", note: "" });
      await load();
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("doctor.apiError"));
    } finally {
      setBusy(false);
    }
  }

  async function respond(referral: Referral, action: "accept" | "decline") {
    setRespondId(referral.id);
    setError(null);
    try {
      await api.respondReferral(referral.id, action);
      await load();
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("doctor.referralsError"));
    } finally {
      setRespondId(null);
    }
  }

  async function changeOutgoing(referral: Referral, action: "withdraw" | "close") {
    setOutgoingBusy(referral.id);
    setError(null);
    try {
      if (action === "withdraw") await api.withdrawReferral(referral.id);
      else await api.closeReferral(referral.id);
      await load();
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("doctor.referralsError"));
    } finally {
      setOutgoingBusy(null);
    }
  }

  return (
    <div className="stack">
      {error ? <ErrorBanner message={error} /> : null}

      {!selectedPhone ? (
        <Card>
          <EmptyState title={t("doctor.selectPatientFirst")} hint={t("doctor.selectPatientHint")} />
          <button className="btn btnPrimary" type="button" onClick={() => onGoto("patients")}>
            {t("doctor.goToPatients")}
          </button>
        </Card>
      ) : (
        <Card
          kicker={t("doctor.referKicker")}
          title={t("doctor.referTitle", {
            name: chart.detail?.patient?.fullName || t("doctor.selectedPatient"),
          })}
        >
          <p className="muted">{t("doctor.referHint")}</p>
          {colleaguesError ? <ErrorBanner message={colleaguesError} onRetry={() => void loadColleagues()} /> : null}
          <form className="linkForm" onSubmit={submit}>
            <label className="span2">
              {t("doctor.referTo")}
              <select
                className="field"
                required
                value={form.toClinicianId}
                onChange={(e) => setForm((c) => ({ ...c, toClinicianId: e.target.value }))}
              >
                <option value="">{t("doctor.referToPlaceholder")}</option>
                {colleagues.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.fullName}
                    {item.specialty ? ` — ${item.specialty}` : ""}
                    {item.facility ? ` · ${item.facility}` : ""}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {t("doctor.referUrgency")}
              <select
                className="field"
                value={form.urgency}
                onChange={(e) => setForm((c) => ({ ...c, urgency: e.target.value as ReferralUrgency }))}
              >
                <option value="routine">{t("doctor.urgency.routine")}</option>
                <option value="soon">{t("doctor.urgency.soon")}</option>
                <option value="urgent">{t("doctor.urgency.urgent")}</option>
              </select>
            </label>
            <label className="span2">
              {t("doctor.referReason")}
              <textarea
                className="field"
                rows={3}
                required
                value={form.reason}
                onChange={(e) => setForm((c) => ({ ...c, reason: e.target.value }))}
                placeholder={t("doctor.referReasonPlaceholder")}
              />
            </label>
            <label className="span2">
              {t("doctor.referNote")}
              <input
                className="field"
                value={form.note}
                onChange={(e) => setForm((c) => ({ ...c, note: e.target.value }))}
                placeholder={t("doctor.referNotePlaceholder")}
              />
            </label>
            <button className="btn btnPrimary span2" type="submit" disabled={busy || colleagues.length === 0}>
              {busy ? t("doctor.saving") : t("doctor.sendReferral")}
            </button>
          </form>
          {message ? <p className="chip chipInfo">{message}</p> : null}
          {!colleagues.length && !colleaguesError ? (
            <EmptyState title={t("doctor.noColleagues")} hint={t("doctor.noColleaguesHint")} />
          ) : null}
        </Card>
      )}

      <Card
        kicker={t("doctor.incomingKicker")}
        title={t("doctor.incomingTitle")}
        actions={
          <button className="btn btnGhost btnSmall" type="button" onClick={() => void load()}>
            {t("doctor.refresh")}
          </button>
        }
      >
        {loading ? <Spinner label={t("doctor.loadingReferrals")} /> : null}
        {!loading && incoming.length === 0 ? (
          <EmptyState title={t("doctor.noIncoming")} hint={t("doctor.noIncomingHint")} />
        ) : null}
        <ul className="refillList">
          {incoming.map((referral) => (
            <li key={referral.id} className="refillItem">
              <div className="refillBody">
                <strong>{referral.patientName}</strong>
                <span className="muted">
                  {t("doctor.referFrom", { name: referral.fromClinicianName })}
                  {referral.fromFacility ? ` · ${referral.fromFacility}` : ""}
                </span>
                <p>{referral.reason}</p>
                <div className="noteFoot">
                  <StatusPill
                    status={referral.status === "accepted" ? "approved" : referral.status}
                    label={t(`doctor.referralStatus.${referral.status}`, referral.status)}
                  />
                  <span className="chip chipInfo">{t(`doctor.urgency.${referral.urgency}`)}</span>
                  <span className="threadMeta">{formatDateTime(referral.createdAt)}</span>
                </div>
                {referral.responseNote ? <p className="muted">{referral.responseNote}</p> : null}
              </div>
              <div className="scheduleActions">
                {referral.status === "pending" ? (
                  <>
                    <button
                      className="btn btnPrimary btnSmall"
                      type="button"
                      disabled={respondId === referral.id}
                      onClick={() => void respond(referral, "accept")}
                    >
                      {t("doctor.acceptReferral")}
                    </button>
                    {confirmDeclineId === referral.id ? (
                      <>
                        <button
                          className="btn btnDanger btnSmall"
                          type="button"
                          disabled={respondId === referral.id}
                          onClick={() => {
                            setConfirmDeclineId(null);
                            void respond(referral, "decline");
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
                        disabled={respondId === referral.id}
                        onClick={() => setConfirmDeclineId(referral.id)}
                      >
                        {t("doctor.declineReferral")}
                      </button>
                    )}
                  </>
                ) : null}
                <button
                  className="btn btnSecondary btnSmall"
                  type="button"
                  onClick={() => onGoto("patients")}
                >
                  {t("doctor.openChart")}
                </button>
              </div>
            </li>
          ))}
        </ul>
      </Card>

      <Card kicker={t("doctor.outgoingKicker")} title={t("doctor.outgoingTitle")}>
        {loading ? <Spinner label={t("doctor.loadingReferrals")} /> : null}
        {!loading && outgoing.length === 0 ? (
          <EmptyState title={t("doctor.noOutgoing")} hint={t("doctor.noOutgoingHint")} />
        ) : null}
        <ul className="refillList">
          {outgoing.map((referral) => (
            <li key={referral.id} className="refillItem">
              <div className="refillBody">
                <strong>{referral.patientName}</strong>
                <span className="muted">
                  {t("doctor.referToDoctor", { name: referral.toClinicianName })}
                  {referral.specialty ? ` · ${referral.specialty}` : ""}
                </span>
                <p>{referral.reason}</p>
                <div className="noteFoot">
                  <StatusPill
                    status={referral.status === "accepted" ? "approved" : referral.status}
                    label={t(`doctor.referralStatus.${referral.status}`, referral.status)}
                  />
                  <span className="chip chipInfo">{t(`doctor.urgency.${referral.urgency}`)}</span>
                  <span className="threadMeta">{formatDateTime(referral.createdAt)}</span>
                </div>
              </div>
              {referral.status === "pending" || referral.status === "accepted" ? (
                <div className="scheduleActions">
                  {confirmOutgoing && confirmOutgoing.id === referral.id ? (
                    <>
                      <button
                        className="btn btnDanger btnSmall"
                        type="button"
                        disabled={outgoingBusy === referral.id}
                        onClick={() => {
                          const action = confirmOutgoing.action;
                          setConfirmOutgoing(null);
                          void changeOutgoing(referral, action);
                        }}
                      >
                        {confirmOutgoing.action === "withdraw"
                          ? t("doctor.confirmWithdrawReferral")
                          : t("doctor.confirmCloseReferral")}
                      </button>
                      <button
                        className="btn btnGhost btnSmall"
                        type="button"
                        onClick={() => setConfirmOutgoing(null)}
                      >
                        {t("common.cancel")}
                      </button>
                    </>
                  ) : (
                    <button
                      className="btn btnGhost btnSmall"
                      type="button"
                      disabled={outgoingBusy === referral.id}
                      onClick={() =>
                        setConfirmOutgoing({
                          id: referral.id,
                          action: referral.status === "accepted" ? "close" : "withdraw",
                        })
                      }
                    >
                      {referral.status === "accepted"
                        ? t("doctor.closeReferral")
                        : t("doctor.withdrawReferral")}
                    </button>
                  )}
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
