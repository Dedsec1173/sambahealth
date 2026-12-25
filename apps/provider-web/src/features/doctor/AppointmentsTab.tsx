import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { api, type DoctorAppointment } from "../../shared/api";
import { formatWhen, toClinicInstant, toLocalInputValue } from "../../shared/format";
import { Card, EmptyState, ErrorBanner, Spinner, StatusPill } from "../../shared/ui";

/** Appointments tab: negotiate incoming requests without leaving the panel. */
export function AppointmentsTab({
  onOpenThread,
  onOpenPatient,
  onChanged,
}: {
  onOpenThread: (threadId: string) => void;
  onOpenPatient: (phone: string) => void;
  onChanged: () => void;
}) {
  const { t } = useTranslation();
  const [appointments, setAppointments] = useState<DoctorAppointment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [proposals, setProposals] = useState<Record<string, string>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [declineReasons, setDeclineReasons] = useState<Record<string, string>>({});
  const [confirmDeclineId, setConfirmDeclineId] = useState<string | null>(null);
  const [confirmTimeId, setConfirmTimeId] = useState<string | null>(null);
  const [confirmProposeId, setConfirmProposeId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await api.providerAppointments();
      setAppointments(data.appointments || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("doctor.appointmentsError"));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void load();
  }, [load]);

  const { negotiating, others } = useMemo(() => {
    const active: DoctorAppointment[] = [];
    const rest: DoctorAppointment[] = [];
    for (const item of appointments) {
      if (item.status === "negotiating") active.push(item);
      else rest.push(item);
    }
    return { negotiating: active, others: rest };
  }, [appointments]);

  async function act(item: DoctorAppointment, action: "propose" | "confirm" | "decline") {
    const when = proposals[item.id];
    if (action === "propose" && !when) {
      setError(t("doctor.pickTimeFirst"));
      return;
    }
    const declineReason = (declineReasons[item.id] || "").trim();
    if (action === "decline" && !declineReason) {
      setError(t("doctor.declineReasonRequired"));
      return;
    }
    const note = action === "decline" ? declineReason : (notes[item.id] || "").trim();
    setBusyId(item.id);
    setError(null);
    try {
      await api.negotiateAppointment(item.id, {
        action,
        ...(action === "propose" ? { when: toClinicInstant(when) } : {}),
        ...(note ? { note } : {}),
      });
      setNotes((current) => ({ ...current, [item.id]: "" }));
      setDeclineReasons((current) => ({ ...current, [item.id]: "" }));
      setConfirmTimeId(null);
      setConfirmProposeId(null);
      await load();
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("doctor.negotiateError"));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="stack">
      {error ? <ErrorBanner message={error} /> : null}

      <Card
        kicker={t("doctor.requestsKicker")}
        title={t("doctor.requestsTitle")}
        actions={
          <button className="btn btnGhost btnSmall" type="button" onClick={() => void load()}>
            {t("doctor.refresh")}
          </button>
        }
      >
        {loading ? <Spinner label={t("doctor.loadingAppointments")} /> : null}
        {!loading && negotiating.length === 0 ? (
          <EmptyState title={t("doctor.noRequests")} hint={t("doctor.noRequestsHint")} />
        ) : null}
        <ul className="appointmentList">
          {negotiating.map((item) => (
            <li key={item.id} className="appointmentItem">
              <div className="appointmentHead">
                <div>
                  <strong>{item.patientName}</strong>
                  <p className="muted">
                    {t("doctor.preferredTime")}: {formatWhen(item.when)} · {item.reason}
                  </p>
                  {item.proposalNote ? (
                    <p className="muted">
                      {t("doctor.counterNote", { note: item.proposalNote })}
                    </p>
                  ) : null}
                </div>
                <StatusPill status={item.status} label={t(`doctor.status.${item.status}`, item.status)} />
              </div>
              <div className="appointmentActions">
                <label className="fieldLabel">
                  {t("doctor.suggestTime")}
                  <input
                    className="field"
                    type="datetime-local"
                    value={proposals[item.id] || toLocalInputValue(item.when)}
                    onChange={(e) => setProposals((c) => ({ ...c, [item.id]: e.target.value }))}
                  />
                </label>
                <label className="fieldLabel">
                  {t("doctor.noteOptional")}
                  <input
                    className="field"
                    value={notes[item.id] || ""}
                    onChange={(e) => setNotes((c) => ({ ...c, [item.id]: e.target.value }))}
                    placeholder={t("doctor.notePlaceholder")}
                  />
                </label>
                <div className="rowGap">
                  {confirmProposeId === item.id ? (
                    <>
                      <p className="muted" style={{ flexBasis: "100%", margin: 0 }}>
                        {t("doctor.proposeQuestion", {
                          when: formatWhen(
                            toClinicInstant(proposals[item.id] || toLocalInputValue(item.when)),
                          ),
                          patient: item.patientName,
                        })}
                      </p>
                      <button
                        className="btn btnPrimary btnSmall"
                        type="button"
                        disabled={busyId === item.id}
                        onClick={() => {
                          setConfirmProposeId(null);
                          void act(item, "propose");
                        }}
                      >
                        {t("common.confirmYes")}
                      </button>
                      <button
                        className="btn btnGhost btnSmall"
                        type="button"
                        disabled={busyId === item.id}
                        onClick={() => setConfirmProposeId(null)}
                      >
                        {t("common.cancel")}
                      </button>
                    </>
                  ) : (
                    <button
                      className="btn btnSecondary btnSmall"
                      type="button"
                      disabled={busyId === item.id}
                      onClick={() => setConfirmProposeId(item.id)}
                    >
                      {t("doctor.proposeOther")}
                    </button>
                  )}
                  {confirmTimeId === item.id ? (
                    <>
                      <p className="muted" style={{ flexBasis: "100%", margin: 0 }}>
                        {t("doctor.confirmQuestion")}
                      </p>
                      <button
                        className="btn btnPrimary btnSmall"
                        type="button"
                        disabled={busyId === item.id}
                        onClick={() => void act(item, "confirm")}
                      >
                        {t("common.confirmYes")}
                      </button>
                      <button
                        className="btn btnGhost btnSmall"
                        type="button"
                        onClick={() => setConfirmTimeId(null)}
                      >
                        {t("common.cancel")}
                      </button>
                    </>
                  ) : (
                    <button
                      className="btn btnPrimary btnSmall"
                      type="button"
                      disabled={busyId === item.id}
                      onClick={() => setConfirmTimeId(item.id)}
                    >
                      {t("doctor.confirmTime")}
                    </button>
                  )}
                  {confirmDeclineId === item.id ? (
                    <>
                      <input
                        className="field"
                        aria-label={t("doctor.declineReason")}
                        placeholder={t("doctor.declineReasonPlaceholder")}
                        value={declineReasons[item.id] || ""}
                        onChange={(e) =>
                          setDeclineReasons((c) => ({ ...c, [item.id]: e.target.value }))
                        }
                      />
                      <button
                        className="btn btnDanger btnSmall"
                        type="button"
                        disabled={busyId === item.id || !(declineReasons[item.id] || "").trim()}
                        onClick={() => {
                          setConfirmDeclineId(null);
                          void act(item, "decline");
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
                      disabled={busyId === item.id}
                      onClick={() => setConfirmDeclineId(item.id)}
                    >
                      {t("doctor.decline")}
                    </button>
                  )}
                  <button
                    className="btn btnSecondary btnSmall"
                    type="button"
                    onClick={() => onOpenPatient(item.patientPhone)}
                  >
                    {t("doctor.openChart")}
                  </button>
                  {item.threadId ? (
                    <button
                      className="btn btnGhost btnSmall"
                      type="button"
                      onClick={() => onOpenThread(item.threadId as string)}
                    >
                      {t("doctor.openThread")}
                    </button>
                  ) : null}
                </div>
              </div>
            </li>
          ))}
        </ul>
      </Card>

      <Card kicker={t("doctor.scheduleKicker")} title={t("doctor.scheduleTitle")}>
        {!loading && others.length === 0 ? (
          <EmptyState title={t("doctor.noScheduled")} />
        ) : (
          <ul className="scheduleList">
            {others.map((item) => (
              <li key={item.id} className="scheduleItem">
                <div className="scheduleTime">{formatWhen(item.when)}</div>
                <div className="scheduleBody">
                  <strong>{item.patientName}</strong>
                  <span className="muted">
                    {item.reason} · {item.patientPhone}
                  </span>
                </div>
                <div className="scheduleActions">
                  <StatusPill status={item.status} label={t(`doctor.status.${item.status}`, item.status)} />
                  <button
                    className="btn btnGhost btnSmall"
                    type="button"
                    onClick={() => onOpenPatient(item.patientPhone)}
                  >
                    {t("doctor.openChart")}
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
