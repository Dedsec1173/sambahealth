import { useState } from "react";
import { useTranslation } from "react-i18next";
import { api, type DoctorAppointment, type ProviderOverview } from "../../shared/api";
import { formatDateTime, formatWhen } from "../../shared/format";
import { Card, EmptyState, ErrorBanner, StatusPill } from "../../shared/ui";
import type { DoctorTabId } from "./tabs";

/**
 * Overview tab: what needs the doctor's attention today. The schedule and the
 * pending requests come from the single `/v1/provider/overview` aggregate so the
 * first screen costs one request.
 */
export function OverviewTab({
  overview,
  onRetry,
  onOpenPatient,
  onOpenThread,
  onGoto,
}: {
  overview: ProviderOverview | null;
  onRetry: () => void;
  onOpenPatient: (phone: string) => void;
  onOpenThread: (threadId: string) => void;
  onGoto: (tab: DoctorTabId) => void;
}) {
  const { t } = useTranslation();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [confirmDeclineId, setConfirmDeclineId] = useState<string | null>(null);
  const [confirmTimeId, setConfirmTimeId] = useState<string | null>(null);
  const [declineReasons, setDeclineReasons] = useState<Record<string, string>>({});

  async function decide(appointment: DoctorAppointment, action: "confirm" | "decline") {
    const reason = (declineReasons[appointment.id] || "").trim();
    if (action === "decline" && !reason) {
      setActionError(t("doctor.declineReasonRequired"));
      return;
    }
    setBusyId(appointment.id);
    setActionError(null);
    try {
      await api.negotiateAppointment(appointment.id, {
        action,
        ...(action === "decline" ? { note: reason } : {}),
      });
      setConfirmTimeId(null);
      setDeclineReasons((current) => ({ ...current, [appointment.id]: "" }));
      onRetry();
    } catch (error) {
      setActionError(error instanceof Error ? error.message : t("doctor.apiError"));
    } finally {
      setBusyId(null);
    }
  }

  if (!overview) {
    return (
      <Card>
        <EmptyState title={t("doctor.noOverview")} hint={t("doctor.noOverviewHint")} />
      </Card>
    );
  }

  return (
    <div className="stack">
      {actionError ? <ErrorBanner message={actionError} /> : null}

      <Card
        kicker={t("doctor.todayKicker")}
        title={t("doctor.todayTitle")}
        actions={
          <button className="btn btnGhost btnSmall" type="button" onClick={() => onGoto("appointments")}>
            {t("doctor.manageAppointments")}
          </button>
        }
      >
        {overview.today.length === 0 ? (
          <EmptyState title={t("doctor.nothingToday")} hint={t("doctor.nothingTodayHint")} />
        ) : (
          <ul className="scheduleList">
            {overview.today.map((item) => (
              <li key={item.id} className="scheduleItem">
                <div className="scheduleTime">{formatWhen(item.when)}</div>
                <div className="scheduleBody">
                  <strong>{item.patientName}</strong>
                  <span className="muted">{item.reason}</span>
                </div>
                <StatusPill status={item.status} label={t(`doctor.status.${item.status}`, item.status)} />
                <div className="scheduleActions">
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
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card kicker={t("doctor.requestsKicker")} title={t("doctor.requestsTitle")}>
        {overview.pendingRequests.length === 0 ? (
          <EmptyState title={t("doctor.noRequests")} hint={t("doctor.noRequestsHint")} />
        ) : (
          <ul className="scheduleList">
            {overview.pendingRequests.map((item) => (
              <li key={item.id} className="scheduleItem">
                <div className="scheduleTime">{formatWhen(item.when)}</div>
                <div className="scheduleBody">
                  <strong>{item.patientName}</strong>
                  <span className="muted">
                    {item.reason} · {item.patientPhone}
                  </span>
                  {item.proposalNote ? (
                    <span className="muted">
                      {t("doctor.counterNote", { note: item.proposalNote })}
                    </span>
                  ) : null}
                </div>
                <div className="scheduleActions">
                  {confirmTimeId === item.id ? (
                    <>
                      <p className="muted" style={{ flexBasis: "100%", margin: 0 }}>
                        {t("doctor.confirmQuestion")}
                      </p>
                      <button
                        className="btn btnPrimary btnSmall"
                        type="button"
                        disabled={busyId === item.id}
                        onClick={() => void decide(item, "confirm")}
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
                          void decide(item, "decline");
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
                    onClick={() => onGoto("appointments")}
                  >
                    {t("doctor.proposeOther")}
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card kicker={t("doctor.inboxKicker")} title={t("doctor.inboxTitle")}>
        {overview.recentThreads.length === 0 ? (
          <EmptyState title={t("doctor.noThreads")} hint={t("doctor.noThreadsHint")} />
        ) : (
          <ul className="threadSummaryList">
            {overview.recentThreads.map((thread) => (
              <li key={thread.id}>
                <button
                  className="threadSummary"
                  type="button"
                  onClick={() => onOpenThread(thread.id)}
                >
                  <span className="threadTop">
                    <strong>{thread.patientName}</strong>
                    {thread.unreadCount > 0 ? (
                      <span className="unreadPill">{thread.unreadCount}</span>
                    ) : null}
                  </span>
                  <span className="muted">{thread.lastMessage || t("doctor.noMessagesYet")}</span>
                  {thread.updatedAt ? (
                    <span className="threadMeta">{formatDateTime(thread.updatedAt)}</span>
                  ) : null}
                </button>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <div className="quickActions">
        <button className="btn btnPrimary" type="button" onClick={() => onGoto("patients")}>
          {t("doctor.quickFindPatient")}
        </button>
        <button className="btn btnSecondary" type="button" onClick={() => onGoto("notes")}>
          {t("doctor.quickWriteNote")}
        </button>
        <button className="btn btnSecondary" type="button" onClick={() => onGoto("prescriptions")}>
          {t("doctor.quickPrescribe")}
        </button>
        <button className="btn btnGhost" type="button" onClick={() => onGoto("availability")}>
          {t("doctor.quickAvailability")}
        </button>
      </div>
    </div>
  );
}
