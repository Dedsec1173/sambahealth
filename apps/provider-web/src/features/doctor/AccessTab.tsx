import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { api, type AccessEntry } from "../../shared/api";
import { useAuth } from "../../shared/auth";
import { formatDate, formatDateTime } from "../../shared/format";
import { Card, EmptyState, ErrorBanner, Spinner, StatusPill } from "../../shared/ui";
import type { DoctorChartState } from "./useDoctorChart";
import type { DoctorTabId } from "./tabs";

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
  const { user, profile } = useAuth();
  const { t } = useTranslation();
  const [entries, setEntries] = useState<AccessEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [askingId, setAskingId] = useState<string | null>(null);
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

  /** Nudge the patient from inside the app instead of at the counter. */
  async function askRenewal(entry: AccessEntry) {
    setAskingId(entry.linkId);
    setError(null);
    setMessage(null);
    try {
      const doctor = profile?.fullName || user?.name || t("roles.doctor");
      const body = entry.consent?.expiresAt
        ? t("doctor.renewMessage", {
            name: entry.patientName,
            doctor,
            date: formatDate(entry.consent.expiresAt),
          })
        : t("doctor.renewMessageNoExpiry", { name: entry.patientName, doctor });
      await api.sendMessage({ patientPhone: entry.patientPhone, body });
      setMessage(t("doctor.renewAsked", { name: entry.patientName }));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("doctor.renewAskError"));
    } finally {
      setAskingId(null);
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
                    {entry.consent ? ` · ${t("doctor.scopeLabel")}: ${entry.consent.scope}` : ""}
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
