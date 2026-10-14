import { FormEvent, useEffect, useMemo, useState } from "react";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { api, type ClinicalRecord, type VitalsCertification } from "../../shared/api";
import { ageFromBirthDate, formatDate, formatWhen, initials, mediaUrl } from "../../shared/format";
import { Card, EmptyState, ErrorBanner, Spinner, StatusPill } from "../../shared/ui";
import type { DoctorChartState } from "./useDoctorChart";
import type { DoctorTabId } from "./tabs";

const RECORD_KINDS = ["visit", "prescription", "lab", "radiology", "vaccine"] as const;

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
}: {
  chart: DoctorChartState;
  onGoto: (tab: DoctorTabId) => void;
  onChanged: () => void;
}) {
  const { t } = useTranslation();
  const [query, setQuery] = useState("");
  const [linkOpen, setLinkOpen] = useState(false);
  const [linkForm, setLinkForm] = useState({
    shareCode: "",
    patientPhone: "",
    relationship: "attending",
    notes: "",
  });
  const [linkBusy, setLinkBusy] = useState(false);
  const [linkMessage, setLinkMessage] = useState<string | null>(null);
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

  async function onLinkPatient(event: FormEvent) {
    event.preventDefault();
    setLinkBusy(true);
    setLinkMessage(null);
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
    } catch (err) {
      setError(err instanceof Error ? err.message : t("doctor.linkError"));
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

  return (
    <div className="stack">
      {error ? <ErrorBanner message={error} /> : null}

      <Card
        kicker={t("doctor.careKicker")}
        title={t("doctor.careTitle")}
        actions={
          <button className="btn btnGhost btnSmall" type="button" onClick={() => setLinkOpen((v) => !v)}>
            {linkOpen ? t("doctor.hideForm") : t("doctor.showForm")}
          </button>
        }
      >
        <p className="muted">{t("doctor.careHint")}</p>
        {linkOpen ? (
          <form className="linkForm" onSubmit={onLinkPatient}>
            <label className="span2">
              {t("doctor.shareCode")}
              <input
                className="field"
                required
                value={linkForm.shareCode}
                onChange={(e) => setLinkForm((c) => ({ ...c, shareCode: e.target.value }))}
                placeholder="SH-MYDO-A1B2"
              />
            </label>
            <label>
              {t("doctor.patientPhone")}
              <input
                className="field"
                value={linkForm.patientPhone}
                onChange={(e) => setLinkForm((c) => ({ ...c, patientPhone: e.target.value }))}
                placeholder="699342134"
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
          </form>
        ) : null}
        {linkMessage ? <p className="chip chipInfo">{linkMessage}</p> : null}
      </Card>

      <div className="patientLayout">
        <Card kicker={t("doctor.roster")} title={t("doctor.rosterHint")}>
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
          {chart.rosterLoading ? <Spinner label={t("doctor.loadingRoster")} /> : null}
          {chart.rosterError ? (
            <ErrorBanner message={chart.rosterError} onRetry={() => void chart.refreshRoster()} />
          ) : null}
          {!chart.rosterLoading && chart.roster.length === 0 ? (
            <EmptyState title={t("doctor.noLinked")} hint={t("doctor.noLinkedHint")} />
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
                  onClick={() => chart.selectPatient(item.patientPhone)}
                >
                  <span className="avatar avatarSmall">{initials(item.fullName) || "SH"}</span>
                  <span className="rosterBody">
                    <strong>{item.fullName}</strong>
                    <span className="muted">
                      {[
                        item.relationship,
                        item.age != null ? t("doctor.ageYears", { count: item.age }) : null,
                        item.city,
                        item.bloodType
                          ? t("doctor.bloodGroup", { type: item.bloodType })
                          : null,
                        item.phone,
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
                      {(item.conditions || []).slice(0, 2).map((condition) => (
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

        <div className="stack">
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
              <Card>
                <div className="heroPatient">
                  {detail.patient.photoUrl ? (
                    <img className="avatar avatarPhoto" src={mediaUrl(detail.patient.photoUrl)} alt="" />
                  ) : (
                    <div className="avatar">{initials(detail.patient.fullName) || "SH"}</div>
                  )}
                  <div>
                    <h2 className="patientName">{detail.patient.fullName}</h2>
                    <p className="muted">{detail.patient.sambaId}</p>
                    <p className="muted">
                      {[
                        detail.patient.city,
                        detail.patient.bloodType ? t("doctor.bloodGroup", { type: detail.patient.bloodType }) : "",
                        ageFromBirthDate(detail.patient.birthDate) != null
                          ? t("doctor.ageYears", { count: ageFromBirthDate(detail.patient.birthDate) as number })
                          : detail.patient.birthDate
                            ? t("doctor.born", { date: detail.patient.birthDate.slice(0, 10) })
                            : "",
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                    {detail.careLink ? (
                      <p className="chip">
                        {t("doctor.relationshipChip", { value: detail.careLink.relationship })}
                      </p>
                    ) : null}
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
                          {detail.patient.heightCm != null
                            ? `${detail.patient.heightCm} cm`
                            : chart.selectedLink?.heightCm != null
                              ? `${chart.selectedLink.heightCm} cm`
                              : "—"}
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
                          {detail.patient.weightKg != null
                            ? `${detail.patient.weightKg} kg`
                            : chart.selectedLink?.weightKg != null
                              ? `${chart.selectedLink.weightKg} kg`
                              : "—"}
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
                    <div className="chipRow">
                      {(detail.patient.allergies || []).map((item) => (
                        <span className="chip chipAlert" key={`a-${item}`}>
                          {t("doctor.allergy", { item })}
                        </span>
                      ))}
                      {(detail.patient.conditions || []).map((item) => (
                        <span className="chip" key={`c-${item}`}>
                          {item}
                        </span>
                      ))}
                    </div>
                  </div>
                </div>

                {chart.selectedLink ? (
                  confirmEnd ? (
                    <div className="rowGap">
                      <button className="btn btnDanger" type="button" disabled={endBusy} onClick={onEndRelationship}>
                        {endBusy ? t("doctor.ending") : t("doctor.confirmEnd")}
                      </button>
                      <button className="btn btnGhost" type="button" onClick={() => setConfirmEnd(false)}>
                        {t("common.cancel")}
                      </button>
                    </div>
                  ) : (
                    <button className="btn btnGhost btnBlock" type="button" onClick={() => setConfirmEnd(true)}>
                      {t("doctor.endRelationship")}
                    </button>
                  )
                ) : null}
              </Card>

              <Card kicker={t("doctor.nextAppointment")} title={detail.appointment?.when ? formatWhen(detail.appointment.when) : t("doctor.notScheduled")}>
                {detail.appointment?.when ? (
                  <>
                    <p className="muted">{detail.appointment.facility || t("doctor.noFacility")}</p>
                    <p>{detail.appointment.reason}</p>
                    <StatusPill
                      status={detail.appointment.status}
                      label={t(`doctor.status.${detail.appointment.status}`, detail.appointment.status)}
                    />
                  </>
                ) : (
                  <EmptyState title={t("doctor.noAppointment")} />
                )}
              </Card>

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

              <Card
                kicker={t("doctor.history")}
                title={t("doctor.historyHint")}
                actions={
                  <div className="rowGap">
                    <button className="btn btnSecondary btnSmall" type="button" onClick={() => onGoto("notes")}>
                      {t("doctor.writeNote")}
                    </button>
                    <button className="btn btnGhost btnSmall" type="button" onClick={() => onGoto("prescriptions")}>
                      {t("doctor.prescribe")}
                    </button>
                  </div>
                }
              >
                {records.length === 0 ? (
                  <EmptyState title={t("doctor.noEvents")} />
                ) : (
                  <ol className="timelineList">
                    {records.map((record) => (
                      <TimelineItem key={record.id} record={record} t={t} />
                    ))}
                  </ol>
                )}
              </Card>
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
