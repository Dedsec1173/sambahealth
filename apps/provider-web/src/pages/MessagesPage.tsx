import { FormEvent, useEffect, useMemo, useState } from "react";
import { api, MessageThread, ThreadMessage } from "../api";

export function MessagesPage() {
  const [threads, setThreads] = useState<MessageThread[]>([]);
  const [selectedId, setSelectedId] = useState<string>("");
  const [messages, setMessages] = useState<ThreadMessage[]>([]);
  const [draft, setDraft] = useState("");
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
    await refreshThreads();
  }

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        setLoading(true);
        await refreshThreads();
      } catch (err) {
        if (alive) setError(err instanceof Error ? err.message : "Could not load inbox");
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
      setError(err instanceof Error ? err.message : "Could not send message");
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
          Reply to patients who booked with you, linked care, or wrote first.
        </p>
      </section>

      {error ? <p className="chipAlert">{error}</p> : null}

      <div className="messageLayout">
        <section className="card messageList">
          <h2>Conversations</h2>
          {loading ? <p className="muted">Loading inbox…</p> : null}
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
                  {thread.lastMessage?.body || "No messages yet"}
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
              <div className="messageBubbles">
                {messages.map((message) => {
                  const mine = message.sender === "clinician";
                  return (
                    <div
                      key={message.id}
                      className={`bubble${mine ? " mine" : ""}`}
                    >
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
                  placeholder="Write a reply to your patient"
                />
                <button className="btn btnPrimary" type="submit" disabled={busy}>
                  {busy ? "Sending…" : "Send reply"}
                </button>
              </form>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
