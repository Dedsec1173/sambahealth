import { FormEvent, useEffect, useMemo, useState } from "react";
import { api, MessageThread, Negotiation, ThreadMessage } from "../api";

export function MessagesPage() {
  const { t } = useTranslation();
  const [threads, setThreads] = useState<MessageThread[]>([]);
  const [selectedId, setSelectedId] = useState<string>("");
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

  async function refreshThreads() {
    const data = await api.messageThreads();
    setThreads((data.threads as MessageThread[]) || []);
  }

  async function openThread(threadId: string) {
    setSelectedId(threadId);
    setError(null);
    const data = await api.messageThread(threadId);
    setMessages((data.messages as ThreadMessage[]) || []);
    setNegotiation((data.negotiation as Negotiation) || null);
    const preferred = (data.negotiation as Negotiation | null)?.when || "";
    setProposeWhen(preferred ? preferred.slice(0, 16) : "");
    await refreshThreads();
  }

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        setLoading(true);
        await refreshThreads();
      } catch (err) {
        if (alive) setError(err instanceof Error ? err.message : t("messages.empty"));
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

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
      setError(err instanceof Error ? err.message : "Could not update availability");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="stack">
      <section className="heroPanel">
        <p className="kicker">Message center</p>
        <h1 className="pageTitle">Patient inbox</h1>
        <p className="muted">
          Negotiate visit availability in chat. Confirm, suggest another time, or decline from the thread.
        </p>
      </section>

      {error ? <p className="chipAlert">{error}</p> : null}

      <div className="messageLayout">
        <section className="card messageList">
          <h2>Conversations</h2>
          {loading ? <p className="muted">{t("messages.loading")}</p> : null}
          {!loading && threads.length === 0 ? (
            <p className="muted">No patient messages yet.</p>
          ) : null}
          <div className="threadStack">
            {threads.map((thread) => (
              <button
                key={thread.id}
                type="button"
                className={`threadItem${selectedId === thread.id ? " isActive" : ""}`}
                onClick={() => openThread(thread.id)}
              >
                <div className="threadTop">
                  <strong>{thread.patientName}</strong>
                  {thread.unreadCount > 0 ? (
                    <span className="unreadPill">{thread.unreadCount}</span>
                  ) : null}
                </div>
                <span className="muted">
                  {thread.lastMessage?.body || t("messages.empty")}
                </span>
              </button>
            ))}
          </div>
        </section>

        <section className="card messagePane">
          {!selected ? (
            <p className="muted">Select a conversation to read and reply.</p>
          ) : (
            <>
              <div className="messagePaneHead">
                <div>
                  <h2>{selected.patientName}</h2>
                  <p className="muted">
                    {selected.patientSambaId || selected.patientPhone}
                  </p>
                </div>
              </div>

              {negotiation && negotiation.status === "negotiating" ? (
                <div className="negotiateBanner">
                  <div>
                    <strong>Availability negotiation</strong>
                    <p className="muted">
                      Preferred time: {new Date(negotiation.when).toLocaleString()} · {negotiation.reason}
                    </p>
                  </div>
                  <div className="negotiateActions">
                    <label className="fieldLabel">
                      Suggest another time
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
                        onClick={() => onNegotiate("propose")}
                      >
                        Suggest time
                      </button>
                      <button
                        className="btn btnSecondary"
                        type="button"
                        disabled={busy}
                        onClick={() => onNegotiate("confirm")}
                      >
                        Confirm preferred time
                      </button>
                      <button
                        className="btn btnGhost"
                        type="button"
                        disabled={busy}
                        onClick={() => onNegotiate("decline")}
                      >
                        Decline
                      </button>
                    </div>
                  </div>
                </div>
              ) : null}

              <div className="messageBubbles">
                {messages.map((message) => {
                  const mine = message.sender === "clinician";
                  const availability = message.kind === "availability";
                  return (
                    <div
                      key={message.id}
                      className={`bubble${mine ? " mine" : ""}${availability ? " availability" : ""}`}
                    >
                      {availability ? <small className="availTag">Availability</small> : null}
                      <p>{message.body}</p>
                      <small>
                        {new Date(message.createdAt).toLocaleString()}
                      </small>
                    </div>
                  );
                })}
              </div>
              <form className="composer" onSubmit={onSend}>
                <textarea
                  className="field"
                  rows={3}
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  placeholder="Write a reply or add a note with your availability action"
                />
                <button className="btn btnPrimary" type="submit" disabled={busy}>
                  {busy ? t("messages.sending") : t("messages.send")}
                </button>
              </form>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
