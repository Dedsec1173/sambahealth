import { useCallback, useEffect, useRef, useState } from "react";
import { api, type CarePatient, type PatientChart } from "../../shared/api";

export type DoctorChartState = {
  roster: CarePatient[];
  rosterLoading: boolean;
  rosterError: string | null;
  selectedPhone: string;
  selectedLink: CarePatient | null;
  detail: PatientChart | null;
  detailLoading: boolean;
  detailError: string | null;
  selectPatient: (phone: string) => void;
  refreshRoster: (preferredPhone?: string) => Promise<void>;
  refreshDetail: () => Promise<void>;
};

function messageOf(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}

/**
 * Single source of truth for the doctor workspace's patient context.
 *
 * The roster is always the consent-gated `/v1/care/patients` list; the detail
 * comes from `/v1/provider/patient`, which the API refuses without an active
 * care link. Keeping both here means the Patients, Visit-notes and
 * Prescriptions tabs share one selection.
 */
export function useDoctorChart(): DoctorChartState {
  const [roster, setRoster] = useState<CarePatient[]>([]);
  const [rosterLoading, setRosterLoading] = useState(true);
  const [rosterError, setRosterError] = useState<string | null>(null);
  const [selectedPhone, setSelectedPhone] = useState("");
  const [detail, setDetail] = useState<PatientChart | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);

  // Mirrors so the async callbacks never read a stale selection.
  const selectedRef = useRef("");
  selectedRef.current = selectedPhone;

  const loadDetail = useCallback(async (phone: string) => {
    if (!phone) {
      setDetail(null);
      setDetailError(null);
      return;
    }
    setDetailLoading(true);
    setDetailError(null);
    try {
      setDetail(await api.patientByPhone(phone));
    } catch (error) {
      setDetail(null);
      setDetailError(messageOf(error, "Could not load this patient record."));
    } finally {
      setDetailLoading(false);
    }
  }, []);

  const selectPatient = useCallback(
    (phone: string) => {
      if (phone === selectedRef.current) return;
      setSelectedPhone(phone);
      void loadDetail(phone);
    },
    [loadDetail],
  );

  const refreshDetail = useCallback(async () => {
    await loadDetail(selectedRef.current);
  }, [loadDetail]);

  const refreshRoster = useCallback(
    async (preferredPhone?: string) => {
      setRosterLoading(true);
      setRosterError(null);
      try {
        const data = await api.myPatients();
        const list = data.patients || [];
        setRoster(list);
        const wanted = preferredPhone ?? selectedRef.current;
        const next =
          list.find((item) => item.patientPhone === wanted)?.patientPhone ||
          list[0]?.patientPhone ||
          "";
        setSelectedPhone(next);
        await loadDetail(next);
      } catch (error) {
        setRosterError(messageOf(error, "Could not load your care roster."));
      } finally {
        setRosterLoading(false);
      }
    },
    [loadDetail],
  );

  useEffect(() => {
    void refreshRoster();
  }, [refreshRoster]);

  return {
    roster,
    rosterLoading,
    rosterError,
    selectedPhone,
    selectedLink: roster.find((item) => item.patientPhone === selectedPhone) || null,
    detail,
    detailLoading,
    detailError,
    selectPatient,
    refreshRoster,
    refreshDetail,
  };
}
