import { FormEvent, useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { api, type DoctorAvailability } from "../../shared/api";
import {
  WEEKDAY_LABELS,
  formatWhen,
  toClinicInstant,
  toLocalInputValue,
} from "../../shared/format";
import { Card, EmptyState, ErrorBanner, Spinner } from "../../shared/ui";

const SLOT_CHOICES = [15, 20, 30, 45, 60];

const EMPTY_AVAILABILITY: DoctorAvailability = { slotMinutes: 30, weekly: [], timeOff: [] };

/** Availability tab: the weekly template that feeds patient booking. */
export function AvailabilityTab() {
  const { t } = useTranslation();
  const [availability, setAvailability] = useState<DoctorAvailability>(EMPTY_AVAILABILITY);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await api.providerAvailability();
      setAvailability(data.availability);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("doctor.availabilityError"));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void load();
  }, [load]);

  function updateWindow(index: number, patch: Partial<{ day: number; start: string; end: string }>) {
    setAvailability((current) => ({
      ...current,
      weekly: current.weekly.map((item, i) => (i === index ? { ...item, ...patch } : item)),
    }));
  }

  function addWindow() {
    setAvailability((current) => ({
      ...current,
      weekly: [...current.weekly, { day: 1, start: "09:00", end: "12:00" }],
    }));
  }

  function removeWindow(index: number) {
    setAvailability((current) => ({
      ...current,
      weekly: current.weekly.filter((_, i) => i !== index),
    }));
  }

  function addTimeOff() {
    const today = toLocalInputValue(new Date().toISOString()).slice(0, 10);
    const tomorrow = new Date(`${today}T12:00:00Z`);
    tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
    const day = tomorrow.toISOString().slice(0, 10);
    const from = toClinicInstant(`${day}T08:00`);
    const to = toClinicInstant(`${day}T12:00`);
    setAvailability((current) => ({
      ...current,
      timeOff: [...current.timeOff, { from, to, reason: "" }],
    }));
  }

  function updateTimeOff(index: number, patch: Partial<{ from: string; to: string; reason: string }>) {
    setAvailability((current) => ({
      ...current,
      timeOff: current.timeOff.map((item, i) => (i === index ? { ...item, ...patch } : item)),
    }));
  }

  function removeTimeOff(index: number) {
    setAvailability((current) => ({
      ...current,
      timeOff: current.timeOff.filter((_, i) => i !== index),
    }));
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    for (const window of availability.weekly) {
      if (window.end <= window.start) {
        setError(t("doctor.invalidWindow"));
        return;
      }
    }
    for (const block of availability.timeOff) {
      if (new Date(block.to).getTime() <= new Date(block.from).getTime()) {
        setError(t("doctor.invalidTimeOff"));
        return;
      }
    }
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const data = await api.saveProviderAvailability(availability);
      setAvailability(data.availability);
      setMessage(t("doctor.availabilitySaved"));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("doctor.availabilityError"));
    } finally {
      setBusy(false);
    }
  }

  if (loading) {
    return (
      <Card>
        <Spinner label={t("doctor.loadingAvailability")} />
      </Card>
    );
  }

  return (
    <div className="stack">
      {error ? <ErrorBanner message={error} /> : null}
      {message ? <p className="chip chipInfo">{message}</p> : null}

      <Card kicker={t("doctor.availabilityKicker")} title={t("doctor.availabilityTitle")}>
        <p className="muted">{t("doctor.availabilityHint")}</p>
        <form className="stack" onSubmit={save}>
          <label className="fieldLabel fieldInline">
            {t("doctor.slotLength")}
            <select
              className="field"
              value={availability.slotMinutes}
              onChange={(e) =>
                setAvailability((current) => ({ ...current, slotMinutes: Number(e.target.value) }))
              }
            >
              {SLOT_CHOICES.map((choice) => (
                <option key={choice} value={choice}>
                  {t("doctor.minutes", { count: choice })}
                </option>
              ))}
            </select>
          </label>

          <div>
            <p className="kicker">{t("doctor.weeklyWindows")}</p>
            {availability.weekly.length === 0 ? (
              <EmptyState title={t("doctor.noWindows")} hint={t("doctor.noWindowsHint")} />
            ) : (
              <ul className="availabilityList">
                {availability.weekly.map((window, index) => (
                  <li key={`${window.day}-${window.start}-${index}`} className="availabilityRow">
                    <select
                      className="field"
                      aria-label={t("doctor.weekday")}
                      value={window.day}
                      onChange={(e) => updateWindow(index, { day: Number(e.target.value) })}
                    >
                      {WEEKDAY_LABELS.map((label, day) => (
                        <option key={label} value={day}>
                          {label}
                        </option>
                      ))}
                    </select>
                    <input
                      className="field"
                      type="time"
                      aria-label={t("doctor.startTime")}
                      value={window.start}
                      onChange={(e) => updateWindow(index, { start: e.target.value })}
                    />
                    <input
                      className="field"
                      type="time"
                      aria-label={t("doctor.endTime")}
                      value={window.end}
                      onChange={(e) => updateWindow(index, { end: e.target.value })}
                    />
                    <button
                      className="btn btnGhost btnSmall"
                      type="button"
                      onClick={() => removeWindow(index)}
                    >
                      {t("common.remove")}
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <button className="btn btnSecondary btnSmall" type="button" onClick={addWindow}>
              {t("doctor.addWindow")}
            </button>
          </div>

          <div>
            <p className="kicker">{t("doctor.timeOff")}</p>
            {availability.timeOff.length === 0 ? (
              <EmptyState title={t("doctor.noTimeOff")} hint={t("doctor.noTimeOffHint")} />
            ) : (
              <ul className="availabilityList">
                {availability.timeOff.map((block, index) => (
                  <li key={`off-${index}`} className="availabilityRow">
                    <input
                      className="field"
                      type="datetime-local"
                      aria-label={t("doctor.timeOffFrom")}
                      value={toLocalInputValue(block.from)}
                      onChange={(e) =>
                        updateTimeOff(index, { from: toClinicInstant(e.target.value) })
                      }
                    />
                    <input
                      className="field"
                      type="datetime-local"
                      aria-label={t("doctor.timeOffTo")}
                      value={toLocalInputValue(block.to)}
                      onChange={(e) =>
                        updateTimeOff(index, { to: toClinicInstant(e.target.value) })
                      }
                    />
                    <input
                      className="field"
                      aria-label={t("doctor.timeOffReason")}
                      value={block.reason}
                      placeholder={t("doctor.timeOffReasonPlaceholder")}
                      onChange={(e) => updateTimeOff(index, { reason: e.target.value })}
                    />
                    <button
                      className="btn btnGhost btnSmall"
                      type="button"
                      onClick={() => removeTimeOff(index)}
                    >
                      {t("common.remove")}
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <button className="btn btnSecondary btnSmall" type="button" onClick={addTimeOff}>
              {t("doctor.addTimeOff")}
            </button>
          </div>

          <button className="btn btnPrimary" type="submit" disabled={busy}>
            {busy ? t("doctor.saving") : t("doctor.saveAvailability")}
          </button>
        </form>
      </Card>

      <Card kicker={t("doctor.previewKicker")} title={t("doctor.previewTitle")}>
        {availability.timeOff.length === 0 ? (
          <EmptyState title={t("doctor.noTimeOff")} />
        ) : (
          <ul className="scheduleList">
            {availability.timeOff.map((block, index) => (
              <li key={`preview-${index}`} className="scheduleItem">
                <div className="scheduleTime">{formatWhen(block.from)}</div>
                <div className="scheduleBody">
                  <strong>{block.reason || t("doctor.timeOff")}</strong>
                  <span className="muted">
                    {t("doctor.until", { when: formatWhen(block.to) })}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
