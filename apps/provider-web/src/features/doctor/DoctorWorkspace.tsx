import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { api, type ProviderOverview } from "../../shared/api";
import { useAuth } from "../../shared/auth";
import { initials, mediaUrl } from "../../shared/format";
import { ErrorBanner, Spinner, StatCard } from "../../shared/ui";
import { MessagesPanel } from "../messages/MessagesPanel";
import { AccessTab } from "./AccessTab";
import { AppointmentsTab } from "./AppointmentsTab";
import { AvailabilityTab } from "./AvailabilityTab";
import { LabsTab } from "./LabsTab";
import { OverviewTab } from "./OverviewTab";
import { PatientContextStrip } from "./PatientContextStrip";
import { PatientsTab } from "./PatientsTab";
import { PrescriptionsTab } from "./PrescriptionsTab";
import { ReferralsTab } from "./ReferralsTab";
import { RemindersTab } from "./RemindersTab";
import { VisitNotesTab } from "./VisitNotesTab";
import { FinanceTab } from "./FinanceTab";
import { useDoctorChart } from "./useDoctorChart";
import type { DoctorTabId } from "./tabs";

const TABS: { id: DoctorTabId; labelKey: string; icon: string }[] = [
  { id: "overview", labelKey: "doctor.tabOverview", icon: "M4 13h6V4H4v9Zm0 7h6v-5H4v5Zm10 0h6V11h-6v9Zm0-16v5h6V4h-6Z" },
  { id: "patients", labelKey: "doctor.tabPatients", icon: "M9 11a4 4 0 1 0-4-4 4 4 0 0 0 4 4Zm0 2c-4 0-7 2-7 4.5V20h14v-2.5C16 15 13 13 9 13Zm8.5-2a3 3 0 1 0-3-3 3 3 0 0 0 3 3Zm.5 2c-1 0-1.9.2-2.7.6A6.6 6.6 0 0 1 17.5 19H23v-2c0-2-2.5-4-5-4Z" },
  { id: "access", labelKey: "doctor.tabAccess", icon: "M12 2 4 5v6c0 5 3.4 9.6 8 11 4.6-1.4 8-6 8-11V5l-8-3Zm0 2.2 6 2.2V11c0 4-2.6 7.7-6 8.8C8.6 18.7 6 15 6 11V6.4l6-2.2Zm-1 4.3v2h-2v2h2v2h2v-2h2v-2h-2v-2h-2Z" },
  { id: "notes", labelKey: "doctor.tabNotes", icon: "M5 3h9l5 5v13H5V3Zm9 1.5V9h4.5L14 4.5ZM8 12h8v1.6H8V12Zm0 3.4h8V17H8v-1.6Z" },
  { id: "prescriptions", labelKey: "doctor.tabPrescriptions", icon: "M6 3h12v18H6V3Zm3 3v2h6V6H9Zm0 4v2h6v-2H9Zm0 4v2h4v-2H9Z" },
  { id: "labs", labelKey: "doctor.tabLabs", icon: "M9 3h6v2h-1v5.2l4.6 7.8A2 2 0 0 1 16.9 21H7.1a2 2 0 0 1-1.7-3l4.6-7.8V5H9V3Z" },
  { id: "referrals", labelKey: "doctor.tabReferrals", icon: "M14 4h6v6h-2V7.4l-7.3 7.3-1.4-1.4L16.6 6H14V4ZM4 6h6v2H6v10h10v-4h2v6H4V6Z" },
  { id: "appointments", labelKey: "doctor.tabAppointments", icon: "M7 2v2H5v18h14V4h-2V2h-2v2H9V2H7Zm-1 7h12v10H6V9Z" },
  { id: "availability", labelKey: "doctor.tabAvailability", icon: "M12 2a10 10 0 1 0 10 10A10 10 0 0 0 12 2Zm1 15h-2v-2h2v2Zm0-4h-2V7h2v6Z" },
  { id: "reminders", labelKey: "doctor.tabReminders", icon: "M12 22a2.2 2.2 0 0 0 2.2-2.2H9.8A2.2 2.2 0 0 0 12 22Zm6.5-6V11a6.5 6.5 0 0 0-5-6.3V4a1.5 1.5 0 0 0-3 0v.7A6.5 6.5 0 0 0 5.5 11v5L4 17.5v1h16v-1L18.5 16Z" },
  { id: "finance", labelKey: "doctor.tabFinance", icon: "M11.8 2.4 3 7v2h18V7l-9.2-4.6ZM5 11v6h2v-6H5Zm4 0v6h2v-6H9Zm4 0v6h2v-6h-2Zm4 0v6h2v-6h-2ZM3 19v2h18v-2H3Z" },
  { id: "messages", labelKey: "doctor.tabMessages", icon: "M4 4h16v12H7.2L4 19.2V4Zm2 2v9.1l1.5-1.1H18V6H6Z" },
];

/** The doctor's clinical workspace: one place to run a whole visit. */
export function DoctorWorkspace() {
  const { user, profile } = useAuth();
  const { t } = useTranslation();
  const chart = useDoctorChart();

  // Land on Patients so an empty roster shows the consent desk, not a barren overview.
  const [tab, setTab] = useState<DoctorTabId>("patients");
  const [threadToOpen, setThreadToOpen] = useState("");
  const [messagePatientPhone, setMessagePatientPhone] = useState("");
  const [overview, setOverview] = useState<ProviderOverview | null>(null);
  const [overviewLoading, setOverviewLoading] = useState(true);
  const [overviewError, setOverviewError] = useState<string | null>(null);

  // Polling, tab switches and actions can all ask for the overview at once;
  // only the newest answer may update the stat cards, or a slow response
  // fetched before a refill was decided would bring back the old counter.
  const overviewSeq = useRef(0);
  const loadOverview = useCallback(async () => {
    const seq = ++overviewSeq.current;
    setOverviewLoading(true);
    setOverviewError(null);
    try {
      const data = await api.providerOverview();
      if (seq !== overviewSeq.current) return;
      setOverview(data.overview);
    } catch (error) {
      setOverviewError(error instanceof Error ? error.message : t("doctor.overviewError"));
    } finally {
      setOverviewLoading(false);
    }
  }, [t]);

  // Report D6: the stat cards used to freeze at whatever was true when the
  // workspace mounted, so a refill that arrived later still read 0. Re-read
  // the aggregate on every tab switch and keep polling while the page is open.
  useEffect(() => {
    void loadOverview();
  }, [tab, loadOverview]);

  useEffect(() => {
    const timer = window.setInterval(() => void loadOverview(), 30000);
    return () => window.clearInterval(timer);
  }, [loadOverview]);

  const openPatient = useCallback(
    (phone: string) => {
      chart.selectPatient(phone);
      setTab("patients");
    },
    [chart],
  );

  const openThread = useCallback((threadId: string) => {
    setMessagePatientPhone("");
    setThreadToOpen(threadId);
    setTab("messages");
  }, []);

  const openPatientMessages = useCallback((patientPhone: string) => {
    setThreadToOpen("");
    setMessagePatientPhone(patientPhone);
    setTab("messages");
  }, []);

  const refreshAll = useCallback(() => {
    void loadOverview();
    void chart.refreshRoster();
  }, [loadOverview, chart]);

  const counts = overview?.counts;
  const doctorName = profile?.fullName || user?.name || "";

  return (
    <div className="grid workspace doctorWorkspace">
      <section className="heroBanner">
        <div>
          <p className="kicker">{t("doctor.workspaceKicker")}</p>
          <h1 className="pageTitle">{t("doctor.workspaceTitle")}</h1>
          <p className="muted">{t("doctor.workspaceIntro")}</p>
        </div>
        <div className="doctorCard">
          {profile?.photoUrl ? (
            <img className="avatar avatarPhoto" src={mediaUrl(profile.photoUrl)} alt="" />
          ) : (
            <div className="avatar avatarGold">{initials(doctorName) || "DR"}</div>
          )}
          <div>
            <strong>
              {profile?.title ? `${profile.title} ` : ""}
              {doctorName}
            </strong>
            <p className="muted">
              {profile?.specialty || t("roles.doctor")} · {profile?.facility || user?.facility}
            </p>
            <p className="muted">
              {t("doctor.license")} {profile?.licenseNumber || "—"} · {profile?.city || "Cameroon"}
            </p>
          </div>
        </div>
      </section>

      {overviewError ? (
        <ErrorBanner message={overviewError} onRetry={() => void loadOverview()} />
      ) : null}

      <div className="statStrip" aria-live="polite">
        <StatCard
          label={t("doctor.statToday")}
          value={counts ? counts.todayAppointments : "—"}
          hint={t("doctor.statTodayHint")}
        />
        <StatCard
          label={t("doctor.statPatients")}
          value={counts ? counts.linkedPatients : "—"}
          hint={t("doctor.statPatientsHint")}
        />
        <StatCard
          label={t("doctor.statRequests")}
          value={counts ? counts.pendingRequests : "—"}
          hint={t("doctor.statRequestsHint")}
          tone={counts && counts.pendingRequests > 0 ? "warn" : ""}
        />
        <StatCard
          label={t("doctor.statRefills")}
          value={counts ? counts.pendingRefills : "—"}
          hint={t("doctor.statRefillsHint")}
          tone={counts && counts.pendingRefills > 0 ? "warn" : ""}
        />
        <StatCard
          label={t("doctor.statUnread")}
          value={counts ? counts.unreadMessages : "—"}
          hint={t("doctor.statUnreadHint")}
          tone={counts && counts.unreadMessages > 0 ? "warn" : ""}
        />
      </div>

      <div className="workspaceToolbar">
        <div className="tabBar" role="tablist" aria-label={t("doctor.workspaceTitle")}>
          {TABS.map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              id={`doc-tab-${item.id}`}
              aria-selected={tab === item.id}
              aria-controls={`doc-panel-${item.id}`}
              className={`tabButton${tab === item.id ? " isActive" : ""}`}
              onClick={() => setTab(item.id)}
            >
              <svg className="tabIcon" viewBox="0 0 24 24" aria-hidden="true">
                <path fill="currentColor" d={item.icon} />
              </svg>
              {t(item.labelKey)}
            </button>
          ))}
        </div>
        <button className="btn btnSecondary btnSmall" type="button" onClick={refreshAll}>
          {t("doctor.refresh")}
        </button>
      </div>

      {chart.selectedLink ? (
        <PatientContextStrip
          chart={chart}
          activeTab={tab}
          onGoto={setTab}
          onMessage={openPatientMessages}
        />
      ) : null}

      <div
        className="tabPanel"
        role="tabpanel"
        id={`doc-panel-${tab}`}
        aria-labelledby={`doc-tab-${tab}`}
      >
        {tab === "overview" ? (
          overviewLoading && !overview ? (
            <Spinner label={t("doctor.loadingOverview")} />
          ) : (
            <OverviewTab
              overview={overview}
              onRetry={() => void loadOverview()}
              onOpenPatient={openPatient}
              onOpenThread={openThread}
              onGoto={setTab}
            />
          )
        ) : null}

        {tab === "patients" ? (
          <PatientsTab
            chart={chart}
            onGoto={setTab}
            onChanged={refreshAll}
            onMessage={openPatientMessages}
          />
        ) : null}

        {tab === "access" ? <AccessTab chart={chart} onGoto={setTab} /> : null}

        {tab === "notes" ? (
          <VisitNotesTab chart={chart} onGoto={setTab} onChanged={refreshAll} />
        ) : null}

        {tab === "prescriptions" ? (
          <PrescriptionsTab
            chart={chart}
            onGoto={setTab}
            onChanged={refreshAll}
            onOpenChart={openPatient}
          />
        ) : null}

        {tab === "labs" ? <LabsTab chart={chart} onGoto={setTab} /> : null}

        {tab === "referrals" ? (
          <ReferralsTab chart={chart} onGoto={setTab} onChanged={refreshAll} />
        ) : null}

        {tab === "appointments" ? (
          <AppointmentsTab
            onOpenThread={openThread}
            onOpenPatient={openPatient}
            onChanged={refreshAll}
          />
        ) : null}

        {tab === "availability" ? <AvailabilityTab /> : null}

        {tab === "reminders" ? <RemindersTab /> : null}

        {tab === "finance" ? <FinanceTab /> : null}

        {tab === "messages" ? (
          <MessagesPanel
            initialThreadId={threadToOpen}
            initialPatientPhone={messagePatientPhone}
          />
        ) : null}
      </div>
    </div>
  );
}
