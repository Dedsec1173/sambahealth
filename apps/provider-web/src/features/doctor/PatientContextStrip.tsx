import { useTranslation } from "react-i18next";
import { initials, mediaUrl } from "../../shared/format";
import type { DoctorChartState } from "./useDoctorChart";
import type { DoctorTabId } from "./tabs";

/**
 * Sticky patient chrome so Notes / Rx / Messages never lose the open wallet.
 */
export function PatientContextStrip({
  chart,
  activeTab,
  onGoto,
  onMessage,
}: {
  chart: DoctorChartState;
  activeTab: DoctorTabId;
  onGoto: (tab: DoctorTabId) => void;
  onMessage: (patientPhone: string) => void;
}) {
  const { t } = useTranslation();
  const link = chart.selectedLink;
  const patient = chart.detail?.patient;
  if (!link) return null;

  const name = patient?.fullName || link.fullName;
  const photo = patient?.photoUrl || link.photoUrl;
  const allergies = (patient?.allergies || link.allergies || []).slice(0, 2);
  const conditions = (patient?.conditions || link.conditions || []).slice(0, 1);
  const blood = patient?.bloodType || link.bloodType;

  return (
    <div className="patientStrip" role="region" aria-label={t("doctor.selectedPatient")}>
      <div className="patientStripIdentity">
        {photo ? (
          <img className="avatar avatarSmall avatarPhoto" src={mediaUrl(photo)} alt="" />
        ) : (
          <div className="avatar avatarSmall">{initials(name) || "SH"}</div>
        )}
        <div className="patientStripText">
          <strong>{name}</strong>
          <span className="muted">
            {[
              patient?.sambaId || link.sambaId,
              blood ? t("doctor.bloodGroup", { type: blood }) : null,
              link.relationship,
            ]
              .filter(Boolean)
              .join(" · ")}
          </span>
          {(allergies.length || conditions.length) ? (
            <span className="chipRow patientStripChips">
              {allergies.map((item) => (
                <span className="chip chipAlert" key={`strip-a-${item}`}>
                  {t("doctor.allergy", { item })}
                </span>
              ))}
              {conditions.map((item) => (
                <span className="chip" key={`strip-c-${item}`}>
                  {item}
                </span>
              ))}
            </span>
          ) : null}
        </div>
      </div>
      <div className="patientStripActions">
        <button
          className={`btn btnSmall${activeTab === "patients" ? " btnPrimary" : " btnGhost"}`}
          type="button"
          onClick={() => onGoto("patients")}
        >
          {t("doctor.stripChart")}
        </button>
        <button
          className={`btn btnSmall${activeTab === "notes" ? " btnPrimary" : " btnGhost"}`}
          type="button"
          onClick={() => onGoto("notes")}
        >
          {t("doctor.writeNote")}
        </button>
        <button
          className={`btn btnSmall${activeTab === "prescriptions" ? " btnPrimary" : " btnGhost"}`}
          type="button"
          onClick={() => onGoto("prescriptions")}
        >
          {t("doctor.prescribe")}
        </button>
        <button
          className={`btn btnSmall${activeTab === "messages" ? " btnPrimary" : " btnGhost"}`}
          type="button"
          onClick={() => onMessage(link.patientPhone)}
        >
          {t("doctor.stripMessage")}
        </button>
      </div>
    </div>
  );
}
