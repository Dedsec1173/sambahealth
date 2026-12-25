import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { api, type LabOrder, type ProviderLab } from "../../shared/api";
import { formatDateTime } from "../../shared/format";
import { Card, EmptyState, ErrorBanner, Spinner, StatusPill } from "../../shared/ui";
import type { DoctorChartState } from "./useDoctorChart";
import type { DoctorTabId } from "./tabs";

/**
 * Labs tab — both halves of the laboratory loop:
 *  - the results that already landed in the selected patient's wallet, and
 *  - the tests this doctor ordered, which can be closed when they come back.
 *
 * Results are read-only here: a laboratory posts them with the patient's share
 * code (`POST /v1/labs`), which is the existing consent path.
 */
export function LabsTab({
  chart,
  onGoto,
}: {
  chart: DoctorChartState;
  onGoto: (tab: DoctorTabId) => void;
}) {
  const { t } = useTranslation();
  const [labs, setLabs] = useState<ProviderLab[]>([]);
  const [labsLoading, setLabsLoading] = useState(false);
  const [labsError, setLabsError] = useState<string | null>(null);
  const [orders, setOrders] = useState<LabOrder[]>([]);
  const [ordersLoading, setOrdersLoading] = useState(true);
  const [ordersError, setOrdersError] = useState<string | null>(null);
  const [form, setForm] = useState({ test: "", reason: "", priority: "routine" as "routine" | "urgent" });
  const [busy, setBusy] = useState(false);
  const [closingId, setClosingId] = useState<string | null>(null);
  const [confirmCancelId, setConfirmCancelId] = useState<string | null>(null);
  const [resultForId, setResultForId] = useState<string | null>(null);
  const [resultSummary, setResultSummary] = useState("");
  const [resultValue, setResultValue] = useState("");
  const [resultUnit, setResultUnit] = useState("");
  const [resultFlag, setResultFlag] = useState("normal");
  const [resultFile, setResultFile] = useState<{ name: string; dataUrl: string } | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const selectedPhone = chart.selectedPhone;

  const loadLabs = useCallback(async (phone: string) => {
    if (!phone) {
      setLabs([]);
      setLabsLoading(false);
      setLabsError(null);
      return;
    }
    setLabsLoading(true);
    setLabsError(null);
    try {
      const data = await api.providerLabs(phone);
      setLabs(data.labs || []);
    } catch (err) {
      setLabs([]);
      setLabsError(err instanceof Error ? err.message : t("doctor.labsError"));
    } finally {
      setLabsLoading(false);
    }
  }, [t]);

  const loadOrders = useCallback(async () => {
    setOrdersLoading(true);
    setOrdersError(null);
    try {
      const data = await api.providerLabOrders();
      setOrders(data.orders || []);
    } catch (err) {
      setOrdersError(err instanceof Error ? err.message : t("doctor.labOrdersError"));
    } finally {
      setOrdersLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void loadLabs(selectedPhone);
  }, [loadLabs, selectedPhone]);

  useEffect(() => {
    void loadOrders();
  }, [loadOrders]);

  /** Orders are loaded once for the doctor; the panel only shows this patient's. */
  const patientOrders = useMemo(
    () => orders.filter((order) => order.patientPhone === selectedPhone),
    [orders, selectedPhone],
  );

  async function submitOrder(event: FormEvent) {
    event.preventDefault();
    if (!selectedPhone) return;
    if (!form.test.trim()) {
      setError(t("doctor.labTestRequired"));
      return;
    }
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      await api.orderLab({
        patientPhone: selectedPhone,
        test: form.test.trim(),
        reason: form.reason.trim(),
        priority: form.priority,
      });
      setMessage(t("doctor.labOrderSaved", { test: form.test.trim() }));
      setForm({ test: "", reason: "", priority: "routine" });
      await loadOrders();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("doctor.apiError"));
    } finally {
      setBusy(false);
    }
  }

  async function openReport(reportId: string) {
    setError(null);
    try {
      const blob = await api.downloadLabReport(reportId);
      const url = URL.createObjectURL(blob);
      window.open(url, "_blank", "noopener");
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("doctor.apiError"));
    }
  }

  function resetResultForm() {
    setResultForId(null);
    setResultSummary("");
    setResultValue("");
    setResultUnit("");
    setResultFlag("normal");
    setResultFile(null);
  }

  function pickResultFile(file: File | null) {
    setError(null);
    if (!file) {
      setResultFile(null);
      return;
    }
    if (file.type !== "application/pdf") {
      setError(t("doctor.labPdfOnly"));
      return;
    }
    if (file.size > 3 * 1024 * 1024) {
      setError(t("doctor.labPdfTooBig"));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => setResultFile({ name: file.name, dataUrl: String(reader.result || "") });
    reader.onerror = () => setError(t("doctor.apiError"));
    reader.readAsDataURL(file);
  }

  async function completeOrder(order: LabOrder) {
    const summary = resultSummary.trim();
    const value = resultValue.trim();
    const unit = resultUnit.trim();
    if (!summary && !value && !resultFile) {
      setError(t("doctor.labResultRequired"));
      return;
    }
    setClosingId(order.id);
    setError(null);
    setMessage(null);
    try {
      await api.closeLabOrder(order.id, "completed", {
        summary,
        values: value
          ? [
              {
                name: order.test || t("doctor.labResultValue"),
                value,
                ...(unit ? { unit } : {}),
                flag: resultFlag,
              },
            ]
          : [],
        ...(resultFile ? { attachment: resultFile } : {}),
      });
      resetResultForm();
      await loadOrders();
      await loadLabs(selectedPhone);
      setMessage(t("doctor.labResultSaved", { test: order.test }));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("doctor.labOrdersError"));
    } finally {
      setClosingId(null);
    }
  }

  async function closeOrder(order: LabOrder, status: "cancelled") {
    setClosingId(order.id);
    setError(null);
    try {
      await api.closeLabOrder(order.id, status);
      await loadOrders();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("doctor.labOrdersError"));
    } finally {
      setClosingId(null);
    }
  }

  return (
    <div className="stack">
      {error ? <ErrorBanner message={error} /> : null}

      {!selectedPhone ? (
        <Card>
          <EmptyState title={t("doctor.selectPatientFirst")} hint={t("doctor.selectPatientHint")} />
          <button className="btn btnPrimary" type="button" onClick={() => onGoto("patients")}>
            {t("doctor.goToPatients")}
          </button>
        </Card>
      ) : (
        <Card
          kicker={t("doctor.labOrderKicker")}
          title={t("doctor.labOrderTitle", {
            name: chart.detail?.patient?.fullName || t("doctor.selectedPatient"),
          })}
        >
          <p className="muted">{t("doctor.labOrderHint")}</p>
          <form className="linkForm" onSubmit={submitOrder}>
            <label className="span2">
              {t("doctor.labTest")}
              <input
                className="field"
                required
                value={form.test}
                onChange={(e) => setForm((c) => ({ ...c, test: e.target.value }))}
                placeholder={t("doctor.labTestPlaceholder")}
              />
            </label>
            <label>
              {t("doctor.labPriority")}
              <select
                className="field"
                value={form.priority}
                onChange={(e) =>
                  setForm((c) => ({ ...c, priority: e.target.value as "routine" | "urgent" }))
                }
              >
                <option value="routine">{t("doctor.priorityRoutine")}</option>
                <option value="urgent">{t("doctor.priorityUrgent")}</option>
              </select>
            </label>
            <label className="span2">
              {t("doctor.labReason")}
              <textarea
                className="field"
                rows={2}
                value={form.reason}
                onChange={(e) => setForm((c) => ({ ...c, reason: e.target.value }))}
                placeholder={t("doctor.labReasonPlaceholder")}
              />
            </label>
            <button className="btn btnPrimary span2" type="submit" disabled={busy}>
              {busy ? t("doctor.saving") : t("doctor.orderLab")}
            </button>
          </form>
          {message ? <p className="chip chipInfo">{message}</p> : null}
        </Card>
      )}

      <Card
        kicker={t("doctor.openOrdersKicker")}
        title={t("doctor.openOrdersTitle")}
        actions={
          <button className="btn btnGhost btnSmall" type="button" onClick={() => void loadOrders()}>
            {t("doctor.refresh")}
          </button>
        }
      >
        {ordersLoading ? <Spinner label={t("doctor.loadingLabOrders")} /> : null}
        {ordersError ? (
          <ErrorBanner message={ordersError} onRetry={() => void loadOrders()} />
        ) : null}
        {!ordersLoading && !ordersError && patientOrders.length === 0 ? (
          <EmptyState title={t("doctor.noLabOrders")} hint={t("doctor.noLabOrdersHint")} />
        ) : null}
        <ul className="refillList">
          {patientOrders.map((order) => (
            <li key={order.id} className="refillItem">
              <div className="refillBody">
                <strong>
                  {order.test}{" "}
                  {order.priority === "urgent" ? (
                    <span className="chip chipAlert">{t("doctor.priorityUrgent")}</span>
                  ) : null}
                </strong>
                <span className="muted">
                  {order.patientName} · {formatDateTime(order.createdAt)}
                </span>
                {order.reason ? <p className="muted">{order.reason}</p> : null}
                {order.labBooking ? (
                  <span className="muted">
                    {t("doctor.labBookedAt", {
                      lab: order.labBooking.labName,
                      when: formatDateTime(order.labBooking.when),
                    })}{" "}
                    · {t(`labWs.status.${order.labBooking.status}`)}
                  </span>
                ) : order.status === "pending" ? (
                  <span className="muted">{t("doctor.labNotBooked")}</span>
                ) : null}
                {order.resultRecordedBy ? (
                  <span className="muted">
                    {t("doctor.labResultRecordedBy", { name: order.resultRecordedBy })}
                  </span>
                ) : order.resultLab ? (
                  <span className="muted">{t("doctor.labResultFrom", { lab: order.resultLab })}</span>
                ) : null}
                {order.labBooking?.reportId ? (
                  <button
                    className="btn btnGhost btnSmall"
                    type="button"
                    onClick={() => void openReport(order.labBooking!.reportId!)}
                  >
                    {t("labWs.viewReport")}
                  </button>
                ) : null}
                <StatusPill
                  status={order.status === "pending" ? "pending" : order.status === "completed" ? "approved" : "cancelled"}
                  label={t(`doctor.labStatus.${order.status}`, order.status)}
                />
              </div>
              {order.status === "pending" ? (
                resultForId === order.id ? (
                  <div className="resultForm">
                    <label className="fieldLabel">
                      {t("doctor.labResultSummary")}
                      <textarea
                        className="field"
                        rows={2}
                        value={resultSummary}
                        onChange={(e) => setResultSummary(e.target.value)}
                        placeholder={t("doctor.labResultSummaryPlaceholder")}
                      />
                    </label>
                    <div className="linkForm">
                      <label>
                        {t("doctor.labResultValue")}
                        <input
                          className="field"
                          value={resultValue}
                          onChange={(e) => setResultValue(e.target.value)}
                        />
                      </label>
                      <label>
                        {t("doctor.labResultUnit")}
                        <input
                          className="field"
                          value={resultUnit}
                          onChange={(e) => setResultUnit(e.target.value)}
                        />
                      </label>
                      <label>
                        {t("doctor.labResultFlag")}
                        <select
                          className="field"
                          value={resultFlag}
                          onChange={(e) => setResultFlag(e.target.value)}
                        >
                          <option value="normal">{t("doctor.labFlagNormal")}</option>
                          <option value="low">{t("doctor.labFlagLow")}</option>
                          <option value="high">{t("doctor.labFlagHigh")}</option>
                        </select>
                      </label>
                    </div>
                    <label className="fieldLabel">
                      {t("doctor.labResultFile")}
                      <input
                        type="file"
                        accept="application/pdf"
                        onChange={(e) => pickResultFile(e.target.files?.[0] || null)}
                      />
                    </label>
                    {resultFile ? (
                      <span className="muted">
                        {resultFile.name}{" "}
                        <button
                          className="btn btnGhost btnSmall"
                          type="button"
                          onClick={() => setResultFile(null)}
                        >
                          {t("common.remove")}
                        </button>
                      </span>
                    ) : (
                      <span className="muted">{t("doctor.labResultFileHint")}</span>
                    )}
                    <div className="scheduleActions">
                      <button
                        className="btn btnPrimary btnSmall"
                        type="button"
                        disabled={closingId === order.id}
                        onClick={() => void completeOrder(order)}
                      >
                        {t("doctor.confirmLabComplete")}
                      </button>
                      <button
                        className="btn btnGhost btnSmall"
                        type="button"
                        disabled={closingId === order.id}
                        onClick={resetResultForm}
                      >
                        {t("common.cancel")}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="scheduleActions">
                    <button
                      className="btn btnPrimary btnSmall"
                      type="button"
                      disabled={closingId === order.id}
                      onClick={() => {
                        setConfirmCancelId(null);
                        setError(null);
                        resetResultForm();
                        setResultForId(order.id);
                      }}
                    >
                      {t("doctor.labOrderComplete")}
                    </button>
                    {confirmCancelId === order.id ? (
                      <>
                        <button
                          className="btn btnDanger btnSmall"
                          type="button"
                          disabled={closingId === order.id}
                          onClick={() => {
                            setConfirmCancelId(null);
                            void closeOrder(order, "cancelled");
                          }}
                        >
                          {t("doctor.confirmCancelOrder")}
                        </button>
                        <button
                          className="btn btnGhost btnSmall"
                          type="button"
                          onClick={() => setConfirmCancelId(null)}
                        >
                          {t("common.cancel")}
                        </button>
                      </>
                    ) : (
                      <button
                        className="btn btnGhost btnSmall"
                        type="button"
                        disabled={closingId === order.id}
                        onClick={() => setConfirmCancelId(order.id)}
                      >
                        {t("doctor.labOrderCancel")}
                      </button>
                    )}
                  </div>
                )
              ) : null}
            </li>
          ))}
        </ul>
      </Card>

      <Card
        kicker={t("doctor.resultsKicker")}
        title={t("doctor.resultsTitle")}
        actions={
          <button
            className="btn btnGhost btnSmall"
            type="button"
            onClick={() => void loadLabs(selectedPhone)}
          >
            {t("doctor.refresh")}
          </button>
        }
      >
        {labsLoading ? <Spinner label={t("doctor.loadingLabs")} /> : null}
        {labsError ? <ErrorBanner message={labsError} onRetry={() => void loadLabs(selectedPhone)} /> : null}
        {!labsLoading && !labsError && labs.length === 0 ? (
          <EmptyState title={t("doctor.noLabs")} hint={t("doctor.noLabsHint")} />
        ) : null}
        <ul className="noteList">
          {labs.map((lab) => (
            <li key={lab.id}>
              <div className="noteHead">
                <strong>{lab.title}</strong>
                <span className="threadMeta">{formatDateTime(lab.date)}</span>
              </div>
              <span className="muted">
                {lab.subtitle}
                {lab.facility ? ` · ${lab.facility}` : ""}
              </span>
              <p>{lab.summary}</p>
              {lab.details && Object.keys(lab.details).length ? (
                <div className="noteFoot">
                  {Object.entries(lab.details).map(([key, value]) => (
                    <span key={key} className="chip chipInfo">
                      {key}: {value}
                    </span>
                  ))}
                </div>
              ) : null}
              <div className="noteFoot">
                <span className="chip chipInfo">{lab.hash}</span>
                <span className="muted">{lab.actor}</span>
                {lab.reportId ? (
                  <button
                    className="btn btnGhost btnSmall"
                    type="button"
                    onClick={() => void openReport(lab.reportId!)}
                  >
                    {t("labWs.viewReport")}
                  </button>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
