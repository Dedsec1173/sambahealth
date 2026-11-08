import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { api, type AccessEntry, type ReminderDelivery } from "../../shared/api";
import { formatDate, formatDateTime } from "../../shared/format";
import { Card, EmptyState, ErrorBanner, Spinner, StatusPill } from "../../shared/ui";
import type { DoctorChartState } from "./useDoctorChart";
import type { DoctorTabId } from "./tabs";

/**
 * Consent scopes are patient-authored text. Translate the structured values the
 * app actually produces, and leave free text exactly as the patient wrote it.
 */
const SCOPE_KEYS: Record<string, string> = {
  record: "doctor.scopeRecord",
  prescription: "doctor.scopePrescriptions",
  prescriptions: "doctor.scopePrescriptions",
  lab: "doctor.scopeLabs",
  labs: "doctor.scopeLabs",
  "record,prescriptions,labs": "doctor.scopeRecordPrescriptionsLabs",
};

/**
 * Access tab — the patient's consent, shown to the doctor.
 *
 * The cahier des charges (§7) says access must be active, scoped and
 * *time-limited*, and §3.3 asks for an audit log next to every write. The
 * patient can revoke or let the grant expire while the care link still exists,
 * so this tab answers three questions in one place: what am I allowed to see,
 * for how long, and what have I done with it.
 */
export function AccessTab({
  chart,
  onGoto,
}: {
  chart: DoctorChartState;
  onGoto: (tab: DoctorTabId) => void;
}) {
  const { t } = useTranslation();
  const scopeLabel = (raw: string) => {
    const key = SCOPE_KEYS[String(raw || "").toLowerCase().replace(/\s+/g, "")];
    return key ? t(key) : raw;
  };
  const [entries, setEntries] = useState<AccessEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [askingId, setAskingId] = useState<string | null>(null);
  const [confirmEndId, setConfirmEndId] = useState<string | null>(null);
  const [endingId, setEndingId] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await api.providerAccess();
      setEntries(data.access || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("doctor.accessError"));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void load();
  }, [load]);

  /**
   * Say which channels actually left the server, so a doctor in log mode does
   * not believe a text went out when only the in-app copy exists.
   */
  function describeReceipt(delivered: ReminderDelivery[]) {
    const reached = delivered.filter((item) => item.ok && item.provider !== "log");
    if (!reached.length) return t("doctor.renewStaysInApp");
    return reached
      .map((item) =>
        item.channel === "email"
          ? t("doctor.renewSentEmail", { dest: item.maskedDest })
          : t("doctor.renewSentSms", { dest: item.maskedDest }),
      )
      .join(" ");
  }

  /**
   * Nudge the patient outside the app: the server writes the in-app message and
   * sends the same text by SMS (plus email when one is on file).
   */
  async function askRenewal(entry: AccessEntry) {
    setAskingId(entry.linkId);
    setError(null);
    setMessage(null);
    try {
      const sent = await api.remindAccess(entry.linkId);
      setMessage(
        `${t("doctor.renewAsked", { name: entry.patientName })} ${describeReceipt(sent.delivered || [])}`,
      );
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("doctor.renewAskError"));
    } finally {
      setAskingId(null);
    }
  }

  /** Close the doctor's side of a relationship the patient has already closed. */
  async function endRelationship(entry: AccessEntry) {
    setEndingId(entry.linkId);
    setError(null);
    setMessage(null);
    try {
      await api.endCareLink(entry.linkId);
      setConfirmEndId(null);
      setMessage(t("doctor.relationshipEnded", { name: entry.patientName }));
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("doctor.endError"));
    } finally {
      setEndingId(null);
    }
  }

  const openChart = (entry: AccessEntry) => {
    chart.selectPatient(entry.patientPhone);
    onGoto("patients");
  };

  return (
    <div className="stack">
      {error ? <ErrorBanner message={error} onRetry={() => void load()} /> : null}
      {message ? <p className="chip chipInfo">{message}</p> : null}

      <Card
        kicker={t("doctor.accessKicker")}
        title={t("doctor.accessTitle")}
        actions={
          <button className="btn btnGhost btnSmall" type="button" onClick={() => void load()}>
            {t("doctor.refresh")}
          </button>
        }
      >
        <p className="muted">{t("doctor.accessHint")}</p>
        {loading ? <Spinner label={t("doctor.loadingAccess")} /> : null}
        {!loading && !error && entries.length === 0 ? (
          <EmptyState title={t("doctor.noAccess")} hint={t("doctor.noAccessHint")} />
        ) : null}

        <ul className="refillList">
          {entries.map((entry) => {
            const expired = !entry.live;
            const days = entry.daysLeft;
            return (
              <li key={entry.linkId} className="refillItem">
                <div className="refillBody">
                  <strong>{entry.patientName}</strong>
                  <span className="muted">
                    {entry.patientSambaId ? `${entry.patientSambaId} · ` : ""}
                    {t(`doctor.${entry.relationship}`, entry.relationship)}
                    {entry.consent
                      ? ` · ${t("doctor.scopeLabel")}: ${scopeLabel(entry.consent.scope)}`
                      : ""}
                  </span>

                  <div className="noteFoot">
                    {entry.live ? (
                      <StatusPill
                        status={entry.expiringSoon ? "pending" : "approved"}
                        label={
                          entry.expiringSoon
                            ? t("doctor.accessExpiring", { count: days ?? 0 })
                            : t("doctor.accessLive", { count: days ?? 0 })
                        }
                      />
                    ) : (
                      <StatusPill
                        status="cancelled"
                        label={
                          entry.consent?.status === "revoked"
                            ? t("doctor.accessRevoked")
                            : t("doctor.accessExpired")
                        }
                      />
                    )}
                    {entry.consent?.expiresAt ? (
                      <span className="threadMeta">
                        {t("doctor.accessUntil", { date: formatDate(entry.consent.expiresAt) })}
                      </span>
                    ) : null}
                    {entry.linkedAt ? (
                      <span className="threadMeta">
                        {t("doctor.linkedOn", { date: formatDate(entry.linkedAt) })}
                      </span>
                    ) : null}
                    {entry.lastReminderAt ? (
                      <span className="threadMeta">
                        {t("doctor.reminderSentOn", {
                          date: formatDateTime(entry.lastReminderAt),
                        })}
                      </span>
                    ) : null}
                  </div>

                  {entry.recentLogs.length ? (
                    <details className="accessTrail">
                      <summary>{t("doctor.accessTrail", { count: entry.recentLogs.length })}</summary>
                      <ol>
                        {entry.recentLogs.map((log) => (
                          <li key={`${log.at}-${log.action}`}>
                            <span>{log.action}</span>
                            <span className="threadMeta">{formatDateTime(log.at)}</span>
                          </li>
                        ))}
                      </ol>
                    </details>
                  ) : (
                    <p className="muted">{t("doctor.accessNoTrail")}</p>
                  )}
                </div>

                <div className="scheduleActions">
                  {entry.live ? (
                    <button
                      className="btn btnPrimary btnSmall"
                      type="button"
                      onClick={() => openChart(entry)}
                    >
                      {t("doctor.openChart")}
                    </button>
                  ) : null}
                  {expired || entry.expiringSoon ? (
                    <button
                      className="btn btnSecondary btnSmall"
                      type="button"
                      disabled={askingId === entry.linkId}
                      onClick={() => void askRenewal(entry)}
                    >
                      {askingId === entry.linkId ? t("doctor.sending") : t("doctor.askRenew")}
                    </button>
                  ) : null}
                  {!entry.live ? (
                    confirmEndId === entry.linkId ? (
                      <>
                        <button
                          className="btn btnDanger btnSmall"
                          type="button"
                          disabled={endingId === entry.linkId}
                          onClick={() => void endRelationship(entry)}
                        >
                          {endingId === entry.linkId ? t("doctor.ending") : t("doctor.confirmEnd")}
                        </button>
                        <button
                          className="btn btnGhost btnSmall"
                          type="button"
                          onClick={() => setConfirmEndId(null)}
                        >
                          {t("common.cancel")}
                        </button>
                      </>
                    ) : (
                      <button
                        className="btn btnGhost btnSmall"
                        type="button"
                        onClick={() => setConfirmEndId(entry.linkId)}
                      >
                        {t("doctor.endRelationship")}
                      </button>
                    )
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      </Card>

      <Card kicker={t("doctor.accessRulesKicker")} title={t("doctor.accessRulesTitle")}>
        <ul className="noteList">
          <li>
            <strong>{t("doctor.accessRuleScope")}</strong>
            <p className="muted">{t("doctor.accessRuleScopeHint")}</p>
          </li>
          <li>
            <strong>{t("doctor.accessRuleTime")}</strong>
            <p className="muted">{t("doctor.accessRuleTimeHint")}</p>
          </li>
          <li>
            <strong>{t("doctor.accessRuleAudit")}</strong>
            <p className="muted">{t("doctor.accessRuleAuditHint")}</p>
          </li>
        </ul>
      </Card>
    </div>
  );
}
