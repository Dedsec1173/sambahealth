import { FormEvent, useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { api } from "../../shared/api";
import { Card, ErrorBanner, Spinner } from "../../shared/ui";

const STAGES = [
  { id: "14d", labelKey: "doctor.remindersLead14d" },
  { id: "7d", labelKey: "doctor.remindersLead7d" },
  { id: "1d", labelKey: "doctor.remindersLead1d" },
  { id: "2h", labelKey: "doctor.remindersLead2h" },
];

/** Reminder tab: the stages used for confirmed visits with this doctor. */
export function RemindersTab() {
  const { t } = useTranslation();
  const [leads, setLeads] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await api.providerReminderSettings();
      setLeads(data.settings.reminderLeads);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("doctor.remindersError"));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void load();
  }, [load]);

  function toggle(stage: string) {
    setMessage(null);
    setLeads((current) => {
      if (current.includes(stage)) {
        if (current.length <= 1) {
          setError(t("doctor.remindersAtLeastOne"));
          return current;
        }
        setError(null);
        return current.filter((item) => item !== stage);
      }
      setError(null);
      return STAGES.map((item) => item.id).filter(
        (id) => id === stage || current.includes(id),
      );
    });
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const data = await api.saveProviderReminderSettings(leads);
      setLeads(data.settings.reminderLeads);
      setMessage(t("doctor.remindersSaved"));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("doctor.remindersError"));
    } finally {
      setBusy(false);
    }
  }

  if (loading) {
    return (
      <Card>
        <Spinner label={t("doctor.loadingReminders")} />
      </Card>
    );
  }

  return (
    <div className="stack">
      {error ? <ErrorBanner message={error} /> : null}
      {message ? <p className="chip chipInfo">{message}</p> : null}
      <Card kicker={t("doctor.remindersKicker")} title={t("doctor.remindersTitle")}>
        <p className="muted">{t("doctor.remindersHint")}</p>
        <form className="stack" onSubmit={save}>
          <fieldset className="stack reminderStages">
            <legend className="fieldLabel">{t("doctor.remindersStages")}</legend>
            {STAGES.map((stage) => (
              <label key={stage.id} className="fieldInline reminderStage">
                <input
                  type="checkbox"
                  checked={leads.includes(stage.id)}
                  onChange={() => toggle(stage.id)}
                />
                <span>{t(stage.labelKey)}</span>
              </label>
            ))}
          </fieldset>
          <button className="btn btnPrimary" type="submit" disabled={busy}>
            {busy ? t("doctor.saving") : t("doctor.remindersSave")}
          </button>
        </form>
      </Card>
    </div>
  );
}
