import { FormEvent, useEffect, useMemo, useState } from "react";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { api, type ClinicalRecord, type VitalsCertification } from "../../shared/api";
import { ageFromBirthDate, formatDate, formatWhen, initials, mediaUrl } from "../../shared/format";
import { Card, EmptyState, ErrorBanner, Spinner, StatusPill } from "../../shared/ui";
import type { DoctorChartState } from "./useDoctorChart";
import type { DoctorTabId } from "./tabs";

const RECORD_KINDS = ["visit", "prescription", "lab", "radiology", "vaccine"] as const;
type ChartSection = "summary" | "history" | "vitals" | "care";
type RecordKindFilter = "all" | (typeof RECORD_KINDS)[number];

function formatVitalNum(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(Number(value))) return "";
  const num = Number(value);
  return Number.isInteger(num) ? String(num) : String(Math.round(num * 10) / 10);
}

type CertifiablePatient = {
  bloodType?: string;
  heightCm?: number | null;
  weightKg?: number | null;
  certifications?: Record<string, VitalsCertification>;
};

/** True when a doctor stamp still matches the current field value. */
function isFieldCertified(
  patient: CertifiablePatient | null | undefined,
  field: "bloodType" | "heightCm" | "weightKg",
): VitalsCertification | null {
  const stamp = patient?.certifications?.[field];
  if (!stamp) return null;
  const current =
    field === "bloodType"
      ? String(patient?.bloodType || "")
      : field === "heightCm"
        ? formatVitalNum(patient?.heightCm)
        : formatVitalNum(patient?.weightKg);
  if (!current || stamp.value !== current) return null;
  return stamp;
}

function VerifiedBadge({
  stamp,
  label,
}: {
  stamp: VitalsCertification | null;
  label: string;
}) {
  if (!stamp) {
    return <span className="chip chipSoft">{label}</span>;
  }
  return (
    <span
      className="chip chipVerified"
      title={`${stamp.clinicianName}${stamp.facility ? ` · ${stamp.facility}` : ""}`}
    >
      {label}
    </span>
  );
}

/**
 * Patients tab. The roster only ever contains wallets with an active care
 * link, so nothing here can browse an unrelated patient.
 */
export function PatientsTab({
  chart,
  onGoto,
  onChanged,
  onMessage,
  initialSection = "summary",
}: {
  chart: DoctorChartState;
  onGoto: (tab: DoctorTabId) => void;
  onChanged: () => void;
  onMessage?: (patientPhone: string) => void;
  initialSection?: ChartSection;
}) {
  const { t } = useTranslation();
  const [query, setQuery] = useState("");
  const [section, setSection] = useState<ChartSection>(initialSection);
  const [kindFilter, setKindFilter] = useState<RecordKindFilter>("all");
  const [linkOpen, setLinkOpen] = useState(false);
  const [linkForm, setLinkForm] = useState({
    shareCode: "",
    patientPhone: "",
    relationship: "attending",
    notes: "",
  });
  const [linkBusy, setLinkBusy] = useState(false);
  const [linkMessage, setLinkMessage] = useState<string | null>(null);
  const [linkError, setLinkError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [vitals, setVitals] = useState({ bloodType: "", heightCm: "", weightKg: "" });
  const [vitalsBusy, setVitalsBusy] = useState(false);
  const [vitalsMessage, setVitalsMessage] = useState<string | null>(null);

  const [confirmEnd, setConfirmEnd] = useState(false);
  const [endBusy, setEndBusy] = useState(false);

  const filteredRoster = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return chart.roster;
    return chart.roster.filter((item) =>
      [
        item.fullName,
        item.patientPhone,
        item.phone,
        item.sambaId,
        item.city,
        item.email,
        item.bloodType,
        item.username,
        ...(item.allergies || []),
        ...(item.conditions || []),
      ]
        .join(" ")
        .toLowerCase()
        .includes(needle),
    );
  }, [chart.roster, query]);

  const detail = chart.detail;
  const records = useMemo(
    () =>
      [...(detail?.records || [])].sort((a, b) => String(b.date).localeCompare(String(a.date))),
    [detail],
  );

  const filteredRecords = useMemo(
    () => (kindFilter === "all" ? records : records.filter((item) => item.kind === kindFilter)),
    [records, kindFilter],
  );

  const kindCounts = useMemo(() => {
    const counts: Record<string, number> = { all: records.length };
    for (const kind of RECORD_KINDS) counts[kind] = 0;
    for (const record of records) {
      if (RECORD_KINDS.includes(record.kind as (typeof RECORD_KINDS)[number])) {
        counts[record.kind] = (counts[record.kind] || 0) + 1;
      }
    }
    return counts;
  }, [records]);

  const logs = useMemo(
    () =>
      [...(detail?.logs || [])]
        .sort((a, b) => String(b.at).localeCompare(String(a.at)))
        .slice(0, 8),
    [detail],
  );

  useEffect(() => {
    if (!detail?.patient) return;
    setVitals({
      bloodType: detail.patient.bloodType || "",
      heightCm: formatVitalNum(detail.patient.heightCm),
      weightKg: formatVitalNum(detail.patient.weightKg),
    });
  }, [
    chart.selectedPhone,
    detail?.patient?.sambaId,
    detail?.patient?.bloodType,
    detail?.patient?.heightCm,
    detail?.patient?.weightKg,
    detail?.patient?.certifications?.bloodType?.certifiedAt,
    detail?.patient?.certifications?.heightCm?.certifiedAt,
    detail?.patient?.certifications?.weightKg?.certifiedAt,
  ]);

  useEffect(() => {
    setSection(initialSection);
    setKindFilter("all");
    setConfirmEnd(false);
  }, [chart.selectedPhone, initialSection]);

  // Empty roster opens the consent desk immediately so doctors never land on
  // a barren select / empty-box screen.
  useEffect(() => {
    if (!chart.rosterLoading && chart.roster.length === 0) {
      setLinkOpen(true);
      setSection("care");
    }
  }, [chart.rosterLoading, chart.roster.length]);

  async function onLinkPatient(event: FormEvent) {
    event.preventDefault();
    setLinkBusy(true);
    setLinkMessage(null);
    setLinkError(null);
    setError(null);
    try {
      await api.linkPatient({
        patientPhone: linkForm.patientPhone,
        shareCode: linkForm.shareCode,
        relationship: linkForm.relationship,
        notes: linkForm.notes,
      });
      setLinkMessage(t("doctor.relationshipOpened"));
      const linkedPhone = linkForm.patientPhone.replace(/\D/g, "");
      setLinkForm({ shareCode: "", patientPhone: "", relationship: "attending", notes: "" });
      await chart.refreshRoster(linkedPhone || undefined);
      onChanged();
      setSection("summary");
    } catch (err) {
      const raw = err instanceof Error ? err.message : "";
      const lower = raw.toLowerCase();
      const message =
        lower.includes("revoked") || lower.includes("ended")
          ? t("doctor.shareCodeRevoked")
          : lower.includes("inactive") || lower.includes("not found")
            ? t("doctor.shareCodeInactive")
            : lower.includes("expired")
              ? t("doctor.shareCodeExpired")
              : lower.includes("matches that share code")
                ? t("doctor.shareCodeUnknown")
                : lower.includes("not a doctor access")
                  ? t("doctor.shareCodeWrongRole")
                  : raw || t("doctor.linkError");
      setLinkError(message);
    } finally {
      setLinkBusy(false);
    }
  }

  async function onEndRelationship() {
    if (!chart.selectedLink) return;
    setEndBusy(true);
    setError(null);
    try {
      await api.endCareLink(chart.selectedLink.linkId);
      setConfirmEnd(false);
      await chart.refreshRoster();
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("doctor.endError"));
    } finally {
      setEndBusy(false);
    }
  }

  async function onCertifyVitals(event: FormEvent) {
    event.preventDefault();
    if (!chart.selectedPhone) return;
    setVitalsBusy(true);
    setVitalsMessage(null);
    setError(null);
    try {
      await api.certifyVitals({
        patientPhone: chart.selectedPhone,
        ...(vitals.bloodType ? { bloodType: vitals.bloodType } : {}),
        ...(vitals.heightCm ? { heightCm: vitals.heightCm } : {}),
        ...(vitals.weightKg ? { weightKg: vitals.weightKg } : {}),
      });
      setVitalsMessage(t("doctor.vitalsSaved"));
      await chart.refreshDetail();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("doctor.vitalsError"));
    } finally {
      setVitalsBusy(false);
    }
  }

  const sections: { id: ChartSection; label: string }[] = [
    { id: "summary", label: t("doctor.chartSummary") },
    { id: "history", label: t("doctor.chartHistory") },
    { id: "vitals", label: t("doctor.chartVitals") },
    { id: "care", label: t("doctor.chartCare") },
  ];

  const linkFormFields = (
    <form className="linkForm" onSubmit={onLinkPatient}>
      <label className="span2">
        {t("doctor.shareCode")}
        <input
          className="field"
          required
          autoComplete="off"
          value={linkForm.shareCode}
          onChange={(e) => setLinkForm((c) => ({ ...c, shareCode: e.target.value }))}
          placeholder="SH-XXXX-XXXX"
        />
      </label>
      <label>
        {t("doctor.patientPhone")}
        <input
          className="field"
          inputMode="tel"
          autoComplete="off"
          value={linkForm.patientPhone}
          onChange={(e) => setLinkForm((c) => ({ ...c, patientPhone: e.target.value }))}
          placeholder={t("doctor.patientPhone")}
        />
      </label>
      <label>
        {t("doctor.relationship")}
        <select
          className="field"
          value={linkForm.relationship}
          onChange={(e) => setLinkForm((c) => ({ ...c, relationship: e.target.value }))}
        >
          <option value="attending">{t("doctor.attending")}</option>
          <option value="consultant">{t("doctor.consultant")}</option>
          <option value="followup">{t("doctor.followup")}</option>
          <option value="referring">{t("doctor.referring")}</option>
        </select>
      </label>
      <label className="span2">
        {t("doctor.clinicalNote")}
        <input
          className="field"
          value={linkForm.notes}
          onChange={(e) => setLinkForm((c) => ({ ...c, notes: e.target.value }))}
          placeholder={t("doctor.clinicalNotePlaceholder")}
        />
      </label>
      <button className="btn btnPrimary span2" type="submit" disabled={linkBusy}>
        {linkBusy ? t("doctor.linking") : t("doctor.openRelationship")}
      </button>
      {linkError ? (
        <p className="chip chipAlert span2" role="alert">
          {linkError}
        </p>
      ) : null}
      {linkMessage ? (
        <p className="chip chipInfo span2" role="status">
          {linkMessage}
        </p>
      ) : null}
    </form>
  );

  if (!chart.rosterLoading && chart.roster.length === 0) {
    return (
      <div className="stack">
        {error ? <ErrorBanner message={error} /> : null}
        {chart.rosterError ? (
          <ErrorBanner message={chart.rosterError} onRetry={() => void chart.refreshRoster()} />
        ) : null}
        <section className="emptyCareDesk" aria-label={t("doctor.emptyDeskTitle")}>
          <div className="emptyCareHero">
            <p className="kicker">{t("doctor.emptyDeskKicker")}</p>
            <h2 className="emptyCareTitle">{t("doctor.emptyDeskTitle")}</h2>
            <p className="muted">{t("doctor.emptyDeskBody")}</p>
            <ol className="emptyCareSteps">
              <li>{t("doctor.emptyDeskStep1")}</li>
              <li>{t("doctor.emptyDeskStep2")}</li>
              <li>{t("doctor.emptyDeskStep3")}</li>
            </ol>
            <p className="chip chipVerified">{t("doctor.emptyDeskPromise")}</p>
          </div>
          <Card kicker={t("doctor.careKicker")} title={t("doctor.careTitle")} className="emptyCareFormCard">
            <p className="muted">{t("doctor.careHint")}</p>
            {linkFormFields}
          </Card>
        </section>
      </div>
    );
  }

  return (
    <div className="stack">
      {error ? <ErrorBanner message={error} /> : null}

      <div className="patientLayout">
        <Card
          kicker={t("doctor.roster")}
          title={t("doctor.rosterHint")}
          actions={
            <span className="chip chipInfo">
              {t("doctor.rosterCount", { count: chart.roster.length })}
            </span>
          }
        >
          <label className="fieldLabel" htmlFor="patient-search">
            {t("doctor.searchPatients")}
            <input
              id="patient-search"
              className="field"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t("doctor.searchPlaceholder")}
            />
          </label>
          <button
            className="btn btnGhost btnSmall btnBlock rosterLinkBtn"
            type="button"
            onClick={() => {
              setSection("care");
              setLinkOpen(true);
            }}
          >
            {t("doctor.showForm")}
          </button>
          {chart.rosterLoading ? <Spinner label={t("doctor.loadingRoster")} /> : null}
          {chart.rosterError ? (
            <ErrorBanner message={chart.rosterError} onRetry={() => void chart.refreshRoster()} />
          ) : null}
          {!chart.rosterLoading && chart.roster.length > 0 && filteredRoster.length === 0 ? (
            <EmptyState title={t("doctor.noMatch")} />
          ) : null}
          <ul className="rosterList">
            {filteredRoster.map((item) => (
              <li key={item.linkId}>
                <button
                  type="button"
                  className={`rosterItem${item.patientPhone === chart.selectedPhone ? " isActive" : ""}`}
                  onClick={() => {
                    chart.selectPatient(item.patientPhone);
                    setSection("summary");
                  }}
                >
                  {item.photoUrl ? (
                    <img className="avatar avatarSmall avatarPhoto" src={mediaUrl(item.photoUrl)} alt="" />
                  ) : (
                    <span className="avatar avatarSmall">{initials(item.fullName) || "SH"}</span>
                  )}
                  <span className="rosterBody">
                    <strong>{item.fullName}</strong>
                    <span className="muted">
                      {[
                        item.sambaId,
                        item.age != null ? t("doctor.ageYears", { count: item.age }) : null,
                        item.city,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                    <span className="muted rosterMeta">
                      {[
                        item.relationship,
                        item.bloodType ? t("doctor.bloodGroup", { type: item.bloodType }) : null,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                    <span className="chipRow">
                      {item.bloodType && isFieldCertified(item, "bloodType") ? (
                        <span className="chip chipVerified" title={t("doctor.verifiedHint")}>
                          {t("doctor.verifiedBadge")}
                        </span>
                      ) : null}
                      {(item.allergies || []).slice(0, 2).map((allergy) => (
                        <span className="chip chipAlert" key={`${item.linkId}-a-${allergy}`}>
                          {t("doctor.allergy", { item: allergy })}
                        </span>
                      ))}
                      {(item.conditions || []).slice(0, 1).map((condition) => (
                        <span className="chip" key={`${item.linkId}-c-${condition}`}>
                          {condition}
                        </span>
                      ))}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </Card>

        <div className="stack chartColumn">
          {chart.detailLoading ? <Spinner label={t("doctor.loadingPatient")} /> : null}
          {chart.detailError ? (
            <ErrorBanner message={chart.detailError} onRetry={() => void chart.refreshDetail()} />
          ) : null}

          {!detail ? (
            <Card>
              <EmptyState title={t("doctor.selectPatient")} hint={t("doctor.selectPatientHint")} />
            </Card>
          ) : (
            <>
              <Card className="chartHeroCard">
                <div className="heroPatient">
                  {detail.patient.photoUrl ? (
                    <img className="avatar avatarPhoto" src={mediaUrl(detail.patient.photoUrl)} alt="" />
                  ) : (
                    <div className="avatar">{initials(detail.patient.fullName) || "SH"}</div>
                  )}
                  <div className="chartHeroBody">
                    <h2 className="patientName">{detail.patient.fullName}</h2>
                    <p className="muted">{detail.patient.sambaId}</p>
                    <p className="muted">
                      {[
                        detail.patient.city,
                        detail.patient.bloodType
                          ? t("doctor.bloodGroup", { type: detail.patient.bloodType })
                          : "",
                        ageFromBirthDate(detail.patient.birthDate) != null
                          ? t("doctor.ageYears", {
                              count: ageFromBirthDate(detail.patient.birthDate) as number,
                            })
                          : detail.patient.birthDate
                            ? t("doctor.born", { date: detail.patient.birthDate.slice(0, 10) })
                            : "",
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                    <div className="chipRow">
                      {detail.careLink ? (
                        <span className="chip">
                          {t("doctor.relationshipChip", { value: detail.careLink.relationship })}
                        </span>
                      ) : null}
                      {(detail.patient.allergies || []).slice(0, 3).map((item) => (
                        <span className="chip chipAlert" key={`a-${item}`}>
                          {t("doctor.allergy", { item })}
                        </span>
                      ))}
                      {(detail.patient.conditions || []).slice(0, 2).map((item) => (
                        <span className="chip" key={`c-${item}`}>
                          {item}
                        </span>
                      ))}
                    </div>
                    <div className="chartQuickActions">
                      <button
                        className="btn btnSecondary btnSmall"
                        type="button"
                        onClick={() => onGoto("notes")}
                      >
                        {t("doctor.writeNote")}
                      </button>
                      <button
                        className="btn btnGhost btnSmall"
                        type="button"
                        onClick={() => onGoto("prescriptions")}
                      >
                        {t("doctor.prescribe")}
                      </button>
                      {onMessage ? (
                        <button
                          className="btn btnGhost btnSmall"
                          type="button"
                          onClick={() => onMessage(chart.selectedPhone)}
                        >
                          {t("doctor.stripMessage")}
                        </button>
                      ) : null}
                      <button
                        className="btn btnGhost btnSmall"
                        type="button"
                        onClick={() => setSection("history")}
                      >
                        {t("doctor.chartHistory")}
                      </button>
                    </div>
                  </div>
                </div>

                {detail.appointment?.when &&
                detail.appointment.id !== "none" &&
                detail.appointment.status !== "none" ? (
                  <aside className="rdvCard chartRdv">
                    <p className="kicker">{t("doctor.nextAppointment")}</p>
                    <strong>{formatWhen(detail.appointment.when)}</strong>
                    <p className="muted">{detail.appointment.facility || t("doctor.noFacility")}</p>
                    <p>{detail.appointment.reason}</p>
                    <StatusPill
                      status={detail.appointment.status}
                      label={t(`doctor.status.${detail.appointment.status}`, detail.appointment.status)}
                    />
                  </aside>
                ) : (
                  <aside className="rdvCard chartRdv isEmpty">
                    <p className="kicker">{t("doctor.nextAppointment")}</p>
                    <strong>{t("doctor.notScheduled")}</strong>
                    <p className="muted">{t("doctor.noAppointment")}</p>
                  </aside>
                )}
              </Card>

              <div className="chartSegmentBar" role="tablist" aria-label={t("doctor.chartSections")}>
                {sections.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    role="tab"
                    aria-selected={section === item.id}
                    className={`chartSegment${section === item.id ? " isActive" : ""}`}
                    onClick={() => setSection(item.id)}
                  >
                    {item.label}
                    {item.id === "history" && records.length ? (
                      <span className="segmentCount">{records.length}</span>
                    ) : null}
                  </button>
                ))}
              </div>

              <div className="chartSectionPanel" key={`${chart.selectedPhone}-${section}`}>
                {section === "summary" ? (
                  <Card kicker={t("doctor.chartSummary")} title={t("doctor.summaryTitle")}>
                    <p className="muted">{t("doctor.summaryHint")}</p>
                    <div className="certBadges">
                      <VerifiedBadge
                        stamp={isFieldCertified(detail.patient, "bloodType")}
                        label={
                          detail.patient.bloodType
                            ? t("doctor.bloodGroup", { type: detail.patient.bloodType })
                            : t("doctor.vitalsBloodType")
                        }
                      />
                      <VerifiedBadge
                        stamp={isFieldCertified(detail.patient, "heightCm")}
                        label={
                          detail.patient.heightCm != null
                            ? `${detail.patient.heightCm} cm`
                            : t("doctor.demoHeight")
                        }
                      />
                      <VerifiedBadge
                        stamp={isFieldCertified(detail.patient, "weightKg")}
                        label={
                          detail.patient.weightKg != null
                            ? `${detail.patient.weightKg} kg`
                            : t("doctor.demoWeight")
                        }
                      />
                    </div>
                    <dl className="demoGrid">
                      <div>
                        <dt>{t("doctor.demoPhone")}</dt>
                        <dd>{detail.patient.phone || "—"}</dd>
                      </div>
                      <div>
                        <dt>{t("doctor.demoEmail")}</dt>
                        <dd>{detail.patient.email || chart.selectedLink?.email || "—"}</dd>
                      </div>
                      <div>
                        <dt>{t("doctor.demoSex")}</dt>
                        <dd>
                          {t(`doctor.sex.${detail.patient.sex || chart.selectedLink?.sex || "unspecified"}`, {
                            defaultValue: detail.patient.sex || chart.selectedLink?.sex || "—",
                          })}
                        </dd>
                      </div>
                      <div>
                        <dt>{t("doctor.demoBirth")}</dt>
                        <dd>
                          {detail.patient.birthDate
                            ? String(detail.patient.birthDate).slice(0, 10)
                            : "—"}
                        </dd>
                      </div>
                      <div>
                        <dt>{t("doctor.demoHeight")}</dt>
                        <dd>
                          {detail.patient.heightCm != null ? `${detail.patient.heightCm} cm` : "—"}
                          {isFieldCertified(detail.patient, "heightCm") ? (
                            <span className="chip chipVerified">{t("doctor.verifiedBadge")}</span>
                          ) : (
                            <span className="chip chipSoft">{t("doctor.unverifiedBadge")}</span>
                          )}
                        </dd>
                      </div>
                      <div>
                        <dt>{t("doctor.demoWeight")}</dt>
                        <dd>
                          {detail.patient.weightKg != null ? `${detail.patient.weightKg} kg` : "—"}
                          {isFieldCertified(detail.patient, "weightKg") ? (
                            <span className="chip chipVerified">{t("doctor.verifiedBadge")}</span>
                          ) : (
                            <span className="chip chipSoft">{t("doctor.unverifiedBadge")}</span>
                          )}
                        </dd>
                      </div>
                      <div>
                        <dt>{t("doctor.vitalsBloodType")}</dt>
                        <dd>
                          {detail.patient.bloodType || "—"}
                          {isFieldCertified(detail.patient, "bloodType") ? (
                            <span className="chip chipVerified">{t("doctor.verifiedBadge")}</span>
                          ) : (
                            <span className="chip chipSoft">{t("doctor.unverifiedBadge")}</span>
                          )}
                        </dd>
                      </div>
                      <div className="span2">
                        <dt>{t("doctor.demoEmergency")}</dt>
                        <dd>
                          {detail.patient.emergencyContactName ||
                          chart.selectedLink?.emergencyContactName
                            ? `${detail.patient.emergencyContactName || chart.selectedLink?.emergencyContactName} · ${
                                detail.patient.emergencyContactPhone ||
                                chart.selectedLink?.emergencyContactPhone ||
                                ""
                              }`
                            : "—"}
                        </dd>
                      </div>
                    </dl>
                    {records[0] ? (
                      <div className="latestPulse">
                        <p className="kicker">{t("doctor.latestEvent")}</p>
                        <strong>{records[0].title}</strong>
                        <p className="muted">
                          {formatDate(records[0].date)} ·{" "}
                          {t(`doctor.recordKind.${records[0].kind}`, {
                            defaultValue: records[0].kind,
                          })}
                        </p>
                        <p>{records[0].summary}</p>
                        <button
                          className="btn btnGhost btnSmall"
                          type="button"
                          onClick={() => setSection("history")}
                        >
                          {t("doctor.viewFullHistory")}
                        </button>
                      </div>
                    ) : null}
                  </Card>
                ) : null}

                {section === "history" ? (
                  <Card kicker={t("doctor.history")} title={t("doctor.historyHint")}>
                    <div className="kindFilterBar" role="toolbar" aria-label={t("doctor.filterHistory")}>
                      <button
                        type="button"
                        className={`kindChip${kindFilter === "all" ? " isActive" : ""}`}
                        onClick={() => setKindFilter("all")}
                      >
                        {t("doctor.filterAll")}
                        <span>{kindCounts.all}</span>
                      </button>
                      {RECORD_KINDS.map((kind) => (
                        <button
                          key={kind}
                          type="button"
                          className={`kindChip kind-${kind}${kindFilter === kind ? " isActive" : ""}`}
                          onClick={() => setKindFilter(kind)}
                        >
                          {t(`doctor.recordKind.${kind}`)}
                          <span>{kindCounts[kind] || 0}</span>
                        </button>
                      ))}
                    </div>
                    {filteredRecords.length === 0 ? (
                      <EmptyState title={t("doctor.noEvents")} />
                    ) : (
                      <ol className="timelineList">
                        {filteredRecords.map((record) => (
                          <TimelineItem key={record.id} record={record} t={t} />
                        ))}
                      </ol>
                    )}
                    {logs.length ? (
                      <div className="accessLog">
                        <p className="kicker">{t("doctor.accessLog")}</p>
                        <ul className="noteList">
                          {logs.map((entry) => (
                            <li key={entry.id}>
                              <strong>{entry.actor}</strong>
                              <span className="muted">{formatWhen(entry.at)}</span>
                              <p>{entry.action}</p>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ) : null}
                  </Card>
                ) : null}

                {section === "vitals" ? (
                  <Card kicker={t("doctor.vitalsKicker")} title={t("doctor.vitalsTitle")}>
                    <p className="muted">{t("doctor.vitalsHint")}</p>
                    <form className="linkForm" onSubmit={onCertifyVitals}>
                      <label>
                        {t("doctor.vitalsBloodType")}
                        <select
                          className="field"
                          value={vitals.bloodType}
                          onChange={(e) => setVitals((c) => ({ ...c, bloodType: e.target.value }))}
                        >
                          <option value="">{t("doctor.vitalsKeep")}</option>
                          {["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"].map((bt) => (
                            <option key={bt} value={bt}>
                              {bt}
                            </option>
                          ))}
                        </select>
                        {isFieldCertified(detail.patient, "bloodType") ? (
                          <span className="fieldHint chipVerified">{t("doctor.fieldVerified")}</span>
                        ) : (
                          <span className="fieldHint">{t("doctor.fieldUnverified")}</span>
                        )}
                      </label>
                      <label>
                        {t("doctor.vitalsHeight")}
                        <input
                          className="field"
                          inputMode="numeric"
                          value={vitals.heightCm}
                          onChange={(e) => setVitals((c) => ({ ...c, heightCm: e.target.value }))}
                          placeholder="165"
                        />
                        {isFieldCertified(detail.patient, "heightCm") ? (
                          <span className="fieldHint chipVerified">{t("doctor.fieldVerified")}</span>
                        ) : (
                          <span className="fieldHint">{t("doctor.fieldUnverified")}</span>
                        )}
                      </label>
                      <label>
                        {t("doctor.vitalsWeight")}
                        <input
                          className="field"
                          inputMode="numeric"
                          value={vitals.weightKg}
                          onChange={(e) => setVitals((c) => ({ ...c, weightKg: e.target.value }))}
                          placeholder="71"
                        />
                        {isFieldCertified(detail.patient, "weightKg") ? (
                          <span className="fieldHint chipVerified">{t("doctor.fieldVerified")}</span>
                        ) : (
                          <span className="fieldHint">{t("doctor.fieldUnverified")}</span>
                        )}
                      </label>
                      <button className="btn btnSecondary span2" type="submit" disabled={vitalsBusy}>
                        {vitalsBusy ? t("doctor.saving") : t("doctor.certifyVitals")}
                      </button>
                    </form>
                    {vitalsMessage ? <p className="chip chipInfo">{vitalsMessage}</p> : null}
                  </Card>
                ) : null}

                {section === "care" ? (
                  <Card
                    kicker={t("doctor.careKicker")}
                    title={t("doctor.careTitle")}
                    actions={
                      <button
                        className="btn btnGhost btnSmall"
                        type="button"
                        onClick={() => setLinkOpen((v) => !v)}
                      >
                        {linkOpen ? t("doctor.hideForm") : t("doctor.showForm")}
                      </button>
                    }
                  >
                    <p className="muted">{t("doctor.careHint")}</p>
                    {chart.selectedLink ? (
                      <dl className="demoGrid careLinkMeta">
                        <div>
                          <dt>{t("doctor.relationship")}</dt>
                          <dd>{chart.selectedLink.relationship}</dd>
                        </div>
                        <div>
                          <dt>{t("doctor.linkedSince")}</dt>
                          <dd>
                            {chart.selectedLink.linkedAt
                              ? formatWhen(chart.selectedLink.linkedAt)
                              : "—"}
                          </dd>
                        </div>
                        <div>
                          <dt>{t("doctor.shareCode")}</dt>
                          <dd>{chart.selectedLink.shareCode || "—"}</dd>
                        </div>
                        <div className="span2">
                          <dt>{t("doctor.clinicalNote")}</dt>
                          <dd>{chart.selectedLink.notes || t("doctor.noLinkNote")}</dd>
                        </div>
                      </dl>
                    ) : null}
                    {linkOpen ? linkFormFields : null}
                    {linkMessage ? <p className="chip chipInfo">{linkMessage}</p> : null}
                    {chart.selectedLink ? (
                      confirmEnd ? (
                        <div className="rowGap">
                          <button
                            className="btn btnDanger"
                            type="button"
                            disabled={endBusy}
                            onClick={onEndRelationship}
                          >
                            {endBusy ? t("doctor.ending") : t("doctor.confirmEnd")}
                          </button>
                          <button
                            className="btn btnGhost"
                            type="button"
                            onClick={() => setConfirmEnd(false)}
                          >
                            {t("common.cancel")}
                          </button>
                        </div>
                      ) : (
                        <button
                          className="btn btnGhost btnBlock"
                          type="button"
                          onClick={() => setConfirmEnd(true)}
                        >
                          {t("doctor.endRelationship")}
                        </button>
                      )
                    ) : null}
                  </Card>
                ) : null}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function TimelineItem({ record, t }: { record: ClinicalRecord; t: TFunction }) {
  const kindLabel = RECORD_KINDS.includes(record.kind as (typeof RECORD_KINDS)[number])
    ? t(`doctor.recordKind.${record.kind}`, { defaultValue: record.kind })
    : record.kind;
  const details = Object.entries(record.details || {});
  return (
    <li className={`timelineItem kind-${record.kind}`}>
      <div className="timelineMeta">
        <span className="crumb">{kindLabel}</span>
        <span className="muted">{formatDate(record.date)}</span>
      </div>
      <div className="timelineBody">
        <strong>{record.title}</strong>
        <span className="muted">{record.subtitle}</span>
        <p>{record.summary}</p>
        {details.length ? (
          <dl className="detailGrid">
            {details.map(([key, value]) => (
              <div key={key}>
                <dt>{key}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        ) : null}
        <div className="timelineFoot">
          <span className="chip chipInfo">{record.hash}</span>
          <span className="muted">
            {record.actor}
            {record.facility ? ` · ${record.facility}` : ""}
          </span>
        </div>
      </div>
    </li>
  );
}
