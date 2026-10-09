import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  api,
  type MessageThread,
  type Negotiation,
  type ThreadMessage,
} from "../../shared/api";
import { formatDateTime } from "../../shared/format";
import { EmptyState, ErrorBanner, Spinner } from "../../shared/ui";

/**
 * Provider inbox: patient conversations plus in-thread visit negotiation.
 * Presentation only — safe to embed in a tab or a full page.
 */
export function MessagesPanel({ initialThreadId = "" }: { initialThreadId?: string }) {
  const { t } = useTranslation();
  const [threads, setThreads] = useState<MessageThread[]>([]);
  const [selectedId, setSelectedId] = useState<string>(initialThreadId);
  const [messages, setMessages] = useState<ThreadMessage[]>([]);
  const [negotiation, setNegotiation] = useState<Negotiation | null>(null);
  const [draft, setDraft] = useState("");
  const [proposeWhen, setProposeWhen] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);

  const selected = useMemo(
    () => threads.find((item) => item.id === selectedId) || null,
    [threads, selectedId],
  );

  const refreshThreads = useCallback(async () => {
    const data = await api.messageThreads();
    setThreads((data.threads as MessageThread[]) || []);
  }, []);

  const openThread = useCallback(
    async (threadId: string) => {
      setSelectedId(threadId);
      setError(null);
      const data = await api.messageThread(threadId);
      setMessages((data.messages as ThreadMessage[]) || []);
      const next = (data.negotiation as Negotiation) || null;
      setNegotiation(next);
      setProposeWhen(next?.when ? String(next.when).slice(0, 16) : "");
      await refreshThreads();
    },
    [refreshThreads],
  );

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        setLoading(true);
        await refreshThreads();
        if (initialThreadId) await openThread(initialThreadId);
      } catch (err) {
        if (alive) setError(err instanceof Error ? err.message : t("messages.empty"));
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [refreshThreads, openThread, initialThreadId, t]);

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

  async function onNegotiate(action: "propose" | "confirm" | "decline") {
    if (!negotiation) return;
    setBusy(true);
    setError(null);
    try {
      await api.negotiateAppointment(negotiation.id, {
        action,
        ...(action === "propose"
          ? { when: new Date(proposeWhen).toISOString(), note: draft.trim() || undefined }
          : draft.trim()
            ? { note: draft.trim() }
            : {}),
      });
      setDraft("");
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
                      onChange={(e) => setProposeWhen(e.target.value)}
                    />
                  </label>
                  <div className="rowGap">
                    <button
                      className="btn btnPrimary"
                      type="button"
                      disabled={busy || !proposeWhen}
                      onClick={() => void onNegotiate("propose")}
                    >
                      {t("messages.suggestTime")}
                    </button>
                    <button
                      className="btn btnSecondary"
                      type="button"
                      disabled={busy}
                      onClick={() => void onNegotiate("confirm")}
                    >
                      {t("messages.confirmPreferred")}
                    </button>
                    <button
                      className="btn btnGhost"
                      type="button"
                      disabled={busy}
                      onClick={() => void onNegotiate("decline")}
                    >
                      {t("messages.decline")}
                    </button>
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
                  return (
                    <div
                      key={message.id}
                      className={`bubble${mine ? " mine" : ""}${availability ? " availability" : ""}`}
                    >
                      {availability ? <small className="availTag">{t("messages.availability")}</small> : null}
                      <p>{message.body}</p>
                      <small>{formatDateTime(message.createdAt)}</small>
                    </div>
                  );
                })
              )}
            </div>
            <form className="composer" onSubmit={onSend}>
              <textarea
                className="field"
                rows={3}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder={t("messages.composerPlaceholder")}
              />
              <button className="btn btnPrimary" type="submit" disabled={busy}>
                {busy ? t("messages.sending") : t("messages.send")}
              </button>
            </form>
          </>
        )}
      </section>
    </div>
  );
}
