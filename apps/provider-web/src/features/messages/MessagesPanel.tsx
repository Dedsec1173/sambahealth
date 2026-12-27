import { FormEvent, useCallback, useEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import { useTranslation } from "react-i18next";
import {
  api,
  type MessageThread,
  type Negotiation,
  type SurveyQuestion,
  type SurveyTemplate,
  type ThreadMessage,
} from "../../shared/api";
import { formatDateTime, toClinicInstant, toLocalInputValue } from "../../shared/format";
import { EmptyState, ErrorBanner, Spinner } from "../../shared/ui";

function answerLabel(question: SurveyQuestion, value: unknown, fr: boolean): string {
  if (question.type === "multi" && Array.isArray(value)) {
    const labels = (question.options || [])
      .filter((option) => value.includes(option.id))
      .map((option) => (fr && option.labelFr ? option.labelFr : option.label));
    return labels.length ? labels.join(", ") : fr ? "Aucune sélection" : "None selected";
  }
  if (question.type === "single") {
    const match = (question.options || []).find((option) => option.id === value);
    if (!match) {
      return value == null || value === ""
        ? fr
          ? "Sans réponse"
          : "Not answered"
        : String(value);
    }
    return fr && match.labelFr ? match.labelFr : match.label;
  }
  if (value == null || value === "") return fr ? "Sans réponse" : "Not answered";
  return String(value);
}

/**
 * Provider inbox: patient conversations, visit negotiation, and clinical surveys.
 */
export function MessagesPanel({
  initialThreadId = "",
  initialPatientPhone = "",
}: {
  initialThreadId?: string;
  initialPatientPhone?: string;
}) {
  const { t, i18n } = useTranslation();
  const fr = Boolean(i18n.language?.startsWith("fr"));
  const [threads, setThreads] = useState<MessageThread[]>([]);
  const [selectedId, setSelectedId] = useState<string>(initialThreadId);
  const [messages, setMessages] = useState<ThreadMessage[]>([]);
  const [negotiation, setNegotiation] = useState<Negotiation | null>(null);
  const [templates, setTemplates] = useState<SurveyTemplate[]>([]);
  const [selectedFormId, setSelectedFormId] = useState("");
  const [surveyNote, setSurveyNote] = useState("");
  // Report D11: the form used to send on the first click; this preview is the
  // one-step review before anything reaches the patient.
  const [reviewingSurvey, setReviewingSurvey] = useState(false);
  const [surveyOpen, setSurveyOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const [proposeWhen, setProposeWhen] = useState("");
  const [confirmPropose, setConfirmPropose] = useState(false);
  const [confirmDecline, setConfirmDecline] = useState(false);
  const [confirmTime, setConfirmTime] = useState(false);
  const [declineReason, setDeclineReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [threadLoading, setThreadLoading] = useState(false);
  const openSeq = useRef(0);

  const selected = useMemo(
    () => threads.find((item) => item.id === selectedId) || null,
    [threads, selectedId],
  );

  const selectedTemplate = useMemo(
    () => templates.find((item) => item.id === selectedFormId) || null,
    [templates, selectedFormId],
  );

  const refreshThreads = useCallback(async () => {
    const data = await api.messageThreads();
    setThreads((data.threads as MessageThread[]) || []);
  }, []);

  const openThread = useCallback(
    async (threadId: string) => {
      const seq = openSeq.current + 1;
      openSeq.current = seq;
      setSelectedId(threadId);
      setError(null);
      setThreadLoading(true);
      setMessages([]);
      setNegotiation(null);
      try {
        const data = await api.messageThread(threadId);
        if (openSeq.current !== seq) return;
        setMessages((data.messages as ThreadMessage[]) || []);
        const next = (data.negotiation as Negotiation) || null;
        setNegotiation(next);
        setProposeWhen(next?.when ? toLocalInputValue(next.when) : "");
        setConfirmPropose(false);
        setConfirmDecline(false);
        setConfirmTime(false);
        setDeclineReason("");
        await refreshThreads();
      } catch (err) {
        if (openSeq.current !== seq) return;
        setMessages([]);
        setNegotiation(null);
        setError(err instanceof Error ? err.message : t("messages.loadError"));
      } finally {
        if (openSeq.current === seq) setThreadLoading(false);
      }
    },
    [refreshThreads, t],
  );

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        setLoading(true);
        setError(null);
        // Load threads first so a survey-template failure never blanks the inbox.
        const threadData = await api.messageThreads();
        if (!alive) return;
        setThreads((threadData.threads as MessageThread[]) || []);
        try {
          const surveyData = await api.surveyTemplates();
          if (!alive) return;
          const list = (surveyData.templates as SurveyTemplate[]) || [];
          setTemplates(list);
          if (list[0]) setSelectedFormId(list[0].id);
        } catch {
          if (alive) setTemplates([]);
        }
        if (initialThreadId) {
          await openThread(initialThreadId);
        } else if (initialPatientPhone) {
          const phone = initialPatientPhone.replace(/\D/g, "");
          const match = ((threadData.threads as MessageThread[]) || []).find(
            (item) => String(item.patientPhone || "").replace(/\D/g, "") === phone,
          );
          if (match) await openThread(match.id);
        }
      } catch (err) {
        if (alive) setError(err instanceof Error ? err.message : t("messages.empty"));
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [openThread, initialThreadId, initialPatientPhone, t]);

  async function onSend(event: FormEvent) {
    event.preventDefault();
    if (!selected || !draft.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await api.sendMessage({
        body: draft.trim(),
        threadId: selected.id,
        patientPhone: selected.patientPhone,
      });
      setDraft("");
      await openThread(selected.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("doctor.apiError"));
    } finally {
      setBusy(false);
    }
  }

  async function onSendSurvey() {
    if (!selected || !selectedFormId) return;
    setBusy(true);
    setError(null);
    try {
      await api.sendSurvey({
        formId: selectedFormId,
        threadId: selected.id,
        patientPhone: selected.patientPhone,
        note: surveyNote.trim() || undefined,
      });
      setSurveyNote("");
      setReviewingSurvey(false);
      await openThread(selected.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("messages.surveySendError"));
    } finally {
      setBusy(false);
    }
  }

  async function onLinkConsent(shareCode: string) {
    if (!selected || busy) return;
    setBusy(true);
    setError(null);
    try {
      await api.linkPatient({
        patientPhone: selected.patientPhone,
        shareCode,
        relationship: "attending",
      });
      await openThread(selected.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("doctor.apiError"));
    } finally {
      setBusy(false);
    }
  }

  async function onNegotiate(action: "propose" | "confirm" | "decline") {
    if (!negotiation) return;
    const reason = declineReason.trim();
    if (action === "decline" && !reason) {
      setError(t("doctor.declineReasonRequired"));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const note = action === "decline" ? reason : draft.trim();
      await api.negotiateAppointment(negotiation.id, {
        action,
        ...(action === "propose" ? { when: toClinicInstant(proposeWhen) } : {}),
        ...(note ? { note } : {}),
      });
      setDraft("");
      setDeclineReason("");
      setConfirmPropose(false);
      setConfirmDecline(false);
      setConfirmTime(false);
      await openThread(selectedId);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("doctor.negotiateError"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="messageLayout">
      <section className="card messageList">
        <div className="cardHead">
          <div>
            <p className="kicker">{t("messages.title")}</p>
            <h3>{t("messages.subtitle")}</h3>
          </div>
        </div>
        {error ? <ErrorBanner message={error} onRetry={() => void refreshThreads()} /> : null}
        {loading ? <Spinner label={t("messages.loading")} /> : null}
        {!loading && threads.length === 0 ? (
          <EmptyState title={t("messages.empty")} />
        ) : null}
        <div className="threadStack">
          {threads.map((thread) => (
            <button
              key={thread.id}
              type="button"
              className={`threadItem${selectedId === thread.id ? " isActive" : ""}`}
              onClick={() => void openThread(thread.id)}
            >
              <div className="threadTop">
                {thread.patientPhotoUrl ? (
                  <img className="threadAvatar" src={thread.patientPhotoUrl} alt="" />
                ) : (
                  <span className="threadAvatarPlaceholder">👤</span>
                )}
                <strong>{thread.patientName}</strong>
                {thread.unreadCount > 0 ? (
                  <span className="unreadPill">{thread.unreadCount}</span>
                ) : null}
              </div>
              <span className="muted">{thread.lastMessage?.body || t("messages.empty")}</span>
            </button>
          ))}
        </div>
      </section>

      <section className="card messagePane">
        {!selected ? (
          <EmptyState title={t("messages.selectThread")} hint={t("messages.selectThreadHint")} />
        ) : (
          <>
            <div className="messagePaneHead">
              <div>
                <h2>{selected.patientName}</h2>
                <p className="muted">{selected.patientSambaId || selected.patientPhone}</p>
              </div>
            </div>
            {threadLoading ? <Spinner label={t("messages.loadingThread")} /> : null}

            {negotiation && negotiation.status === "negotiating" ? (
              <div className="negotiateBanner">
                <div>
                  <strong>{t("messages.negotiationTitle")}</strong>
                  <p className="muted">
                    {t("messages.preferredTime", { when: formatDateTime(negotiation.when) })} ·{" "}
                    {negotiation.reason}
                  </p>
                </div>
                <div className="negotiateActions">
                  <label className="fieldLabel">
                    {t("messages.suggestAnother")}
                    <input
                      className="field"
                      type="datetime-local"
                      value={proposeWhen}
                      onChange={(e) => {
                        setProposeWhen(e.target.value);
                        setConfirmPropose(false);
                      }}
                    />
                  </label>
                  <div className="rowGap">
                    {confirmPropose ? (
                      <>
                        <button
                          className="btn btnPrimary"
                          type="button"
                          disabled={busy}
                          onClick={() => {
                            setConfirmPropose(false);
                            void onNegotiate("propose");
                          }}
                        >
                          {t("messages.suggestTimeConfirm")}
                        </button>
                        <button
                          className="btn btnGhost"
                          type="button"
                          disabled={busy}
                          onClick={() => setConfirmPropose(false)}
                        >
                          {t("common.cancel")}
                        </button>
                      </>
                    ) : (
                      <button
                        className="btn btnPrimary"
                        type="button"
                        disabled={busy || !proposeWhen}
                        onClick={() => setConfirmPropose(true)}
                      >
                        {t("messages.suggestTime")}
                      </button>
                    )}
                    {confirmTime ? (
                      <>
                        <p className="muted" style={{ margin: 0 }}>
                          {t("messages.confirmQuestion")}
                        </p>
                        <button
                          className="btn btnPrimary"
                          type="button"
                          disabled={busy}
                          onClick={() => void onNegotiate("confirm")}
                        >
                          {t("common.confirmYes")}
                        </button>
                        <button
                          className="btn btnGhost"
                          type="button"
                          onClick={() => setConfirmTime(false)}
                        >
                          {t("common.cancel")}
                        </button>
                      </>
                    ) : (
                      <button
                        className="btn btnSecondary"
                        type="button"
                        disabled={busy}
                        onClick={() => setConfirmTime(true)}
                      >
                        {t("messages.confirmPreferred")}
                      </button>
                    )}
                    {confirmDecline ? (
                      <>
                        <input
                          className="field"
                          aria-label={t("doctor.declineReason")}
                          placeholder={t("doctor.declineReasonPlaceholder")}
                          value={declineReason}
                          onChange={(e) => setDeclineReason(e.target.value)}
                        />
                        <button
                          className="btn btnDanger"
                          type="button"
                          disabled={busy || !declineReason.trim()}
                          onClick={() => {
                            setConfirmDecline(false);
                            void onNegotiate("decline");
                          }}
                        >
                          {t("common.confirmDecline")}
                        </button>
                        <button
                          className="btn btnGhost"
                          type="button"
                          onClick={() => setConfirmDecline(false)}
                        >
                          {t("common.cancel")}
                        </button>
                      </>
                    ) : (
                      <button
                        className="btn btnGhost"
                        type="button"
                        disabled={busy}
                        onClick={() => setConfirmDecline(true)}
                      >
                        {t("messages.decline")}
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ) : null}

            <div className="messageBubbles">
              {messages.length === 0 ? (
                <EmptyState title={t("messages.noMessages")} />
              ) : (
                messages.map((message) => {
                  const mine = message.sender === "clinician";
                  const availability = message.kind === "availability";
                  const survey = message.kind === "survey";
                  const surveyResponse = message.kind === "survey_response";
                  const consentCode = (message.meta?.type === "consent-share" && message.meta?.shareCode)
                    ? String(message.meta.shareCode)
                    : (message.body.match(/\bSH-[A-Z0-9]{3,6}-[A-Z0-9]{3,6}\b/) || [])[0] || "";
                  const title =
                    fr && message.meta?.formTitleFr
                      ? message.meta.formTitleFr
                      : message.meta?.formTitle;
                  return (
                    <div
                      key={message.id}
                      className={`bubble${mine ? " mine" : ""}${availability ? " availability" : ""}${survey || surveyResponse ? " survey" : ""}${consentCode ? " consent" : ""}`}
                    >
                      {availability ? (
                        <small className="availTag">{t("messages.availability")}</small>
                      ) : null}
                      {survey ? <small className="availTag">{t("messages.surveyTag")}</small> : null}
                      {surveyResponse ? (
                        <small className="availTag">{t("messages.surveyResponseTag")}</small>
                      ) : null}
                      {survey && title ? (
                        <>
                          <p className="surveyTitle">{title}</p>
                          <p className="surveyStatus">
                            {message.meta?.status === "completed"
                              ? t("messages.surveyCompleted")
                              : t("messages.surveyPending")}
                          </p>
                          {message.meta?.note ? <p>{message.meta.note}</p> : null}
                          {message.meta?.status === "completed" &&
                          message.meta.questions &&
                          message.meta.answers ? (
                            <ul className="surveyAnswers">
                              {message.meta.questions.map((question) => (
                                <li key={question.id}>
                                  <strong>
                                    {fr && question.labelFr ? question.labelFr : question.label}
                                  </strong>
                                  <span>
                                    {answerLabel(
                                      question,
                                      message.meta?.answers?.[question.id],
                                      fr,
                                    )}
                                  </span>
                                </li>
                              ))}
                            </ul>
                          ) : (
                            <p style={{ whiteSpace: "pre-wrap" }}>{message.body}</p>
                          )}
                        </>
                      ) : consentCode ? (
                        <div className="consentShareCard">
                          <small className="availTag">🔑 {fr ? "CODE DE CONSENTEMENT" : "CONSENT CODE"}</small>
                          <p className="consentCode">{consentCode}</p>
                          <p className="muted" style={{ fontSize: "0.85em", margin: "4px 0 8px" }}>
                            {fr
                              ? "Le patient partage son code d'accès. Cliquez pour vous connecter."
                              : "The patient is sharing their access code. Click to connect."}
                          </p>
                          {!mine ? (
                            <button
                              className="btn btnPrimary btnSmall"
                              type="button"
                              disabled={busy}
                              onClick={() => onLinkConsent(consentCode)}
                            >
                              {fr ? "🔗 Connecter" : "🔗 Connect"}
                            </button>
                          ) : null}
                        </div>
                      ) : (
                        <p style={{ whiteSpace: "pre-wrap" }}>{message.body}</p>
                      )}
                      <small>{formatDateTime(message.createdAt)}</small>
                    </div>
                  );
                })
              )}
            </div>

            <div className="composerWrapper">
              {reviewingSurvey && selectedTemplate ? (
                <div className="surveyDropdown">
                  <strong>{t("messages.surveyReviewTitle")}</strong>
                  <p className="muted">{t("messages.surveyReviewHint")}</p>
                  <p className="surveyTitle">
                    {fr && selectedTemplate.titleFr
                      ? selectedTemplate.titleFr
                      : selectedTemplate.title}
                  </p>
                  <ul className="surveyAnswers">
                    {selectedTemplate.questions.map((question) => (
                      <li key={question.id}>
                        {fr && question.labelFr ? question.labelFr : question.label}
                      </li>
                    ))}
                  </ul>
                  {surveyNote.trim() ? (
                    <p className="muted">
                      {t("messages.surveyNote")}: {surveyNote.trim()}
                    </p>
                  ) : null}
                  <div className="surveyReviewActions">
                    <button
                      className="btn btnGhost btnSmall"
                      type="button"
                      disabled={busy}
                      onClick={() => setReviewingSurvey(false)}
                    >
                      {t("common.cancel")}
                    </button>
                    <button
                      className="btn btnPrimary btnSmall"
                      type="button"
                      disabled={busy}
                      onClick={() => void onSendSurvey()}
                    >
                      {busy ? t("messages.sending") : t("messages.surveySendNow")}
                    </button>
                  </div>
                </div>
              ) : surveyOpen ? (
                <div className="surveyDropdown">
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <strong>{t("messages.sendSurvey")}</strong>
                    <button className="btn btnGhost btnSmall" type="button" onClick={() => setSurveyOpen(false)}>✕</button>
                  </div>
                  <label className="fieldLabel">
                    {t("messages.surveyForm")}
                    <select
                      className="field"
                      value={selectedFormId}
                      onChange={(e) => setSelectedFormId(e.target.value)}
                    >
                      {templates.map((template) => (
                        <option key={template.id} value={template.id}>
                          {fr && template.titleFr ? template.titleFr : template.title}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="fieldLabel">
                    {t("messages.surveyNote")}
                    <input
                      className="field"
                      value={surveyNote}
                      onChange={(e) => setSurveyNote(e.target.value)}
                      placeholder={t("messages.surveyNotePlaceholder")}
                    />
                  </label>
                  <button
                    className="btn btnPrimary btnSmall"
                    type="button"
                    disabled={busy || !selectedFormId}
                    onClick={() => setReviewingSurvey(true)}
                  >
                    {t("messages.sendSurveyAction")}
                  </button>
                </div>
              ) : null}

              <form className="composer" onSubmit={onSend}>
                <button
                  className="composerPlusBtn"
                  type="button"
                  title={t("messages.sendSurvey")}
                  onClick={(e: MouseEvent) => { e.preventDefault(); setSurveyOpen((v) => !v); }}
                >+</button>
                <textarea
                  className="field"
                  rows={2}
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  placeholder={t("messages.composerPlaceholder")}
                />
                <button className="btn btnPrimary" type="submit" disabled={busy}>
                  {busy ? t("messages.sending") : t("messages.send")}
                </button>
              </form>
            </div>
          </>
        )}
      </section>
    </div>
  );
}
