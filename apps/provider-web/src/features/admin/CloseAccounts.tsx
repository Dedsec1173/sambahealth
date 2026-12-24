import { FormEvent, useState } from "react";
import { api, type ClinicianProfile } from "../../shared/api";

const roleLabel: Record<string, string> = {
  lab: "Laboratory",
  pharmacist: "Pharmacy",
  doctor: "Doctor",
};

/**
 * Find a clinician, lab or pharmacy account and close it, for example a test
 * account patients should not see. Closing hides it from every patient
 * search and blocks sign-in; the records it wrote stay in patients' wallets.
 */
export function CloseAccounts() {
  const [query, setQuery] = useState("");
  const [items, setItems] = useState<ClinicianProfile[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function search(event?: FormEvent) {
    event?.preventDefault();
    setError(null);
    try {
      const data = await api.adminClinicians("all", query.trim());
      setItems(data.clinicians || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Search failed.");
    }
  }

  async function close(item: ClinicianProfile) {
    const reason = window.prompt(
      `Close ${item.fullName} (${item.username})? Patients will no longer find this account and it cannot sign in. Reason:`,
      "Test account",
    );
    if (reason === null) return;
    setBusy(item.id);
    setError(null);
    try {
      await api.adminCloseClinician(item.id, reason.trim());
      setNotice(`${item.fullName} closed.`);
      await search();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not close the account.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="card">
      <h3>Close an account</h3>
      <p className="muted">Search by name, username, facility, phone or email.</p>
      <form className="fieldGrid" onSubmit={(e) => void search(e)}>
        <input
          className="field"
          aria-label="Search accounts"
          placeholder="e.g. TEST, QA"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <button className="btn btnSecondary" type="submit">
          Search
        </button>
      </form>
      {error ? <p className="chipAlert">{error}</p> : null}
      {notice ? <p className="chipSoft ok">{notice}</p> : null}
      {items && items.length === 0 ? <p className="muted">No account matches.</p> : null}
      {items && items.length > 0 ? (
        <table className="table">
          <thead>
            <tr>
              <th>Name</th>
              <th>Type</th>
              <th>Username</th>
              <th>Status</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {items.map((item) => (
              <tr key={item.id}>
                <td data-label="Name">
                  {item.title ? `${item.title} ` : ""}
                  {item.fullName}
                </td>
                <td data-label="Type">{roleLabel[item.role] || item.role}</td>
                <td data-label="Username">{item.username}</td>
                <td data-label="Status">
                  {item.closedAt ? "Closed" : item.approval?.status || "approved"}
                </td>
                <td>
                  {item.closedAt ? null : (
                    <button
                      className="btn btnDanger btnSmall"
                      type="button"
                      disabled={busy === item.id}
                      onClick={() => void close(item)}
                    >
                      Close account
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
    </section>
  );
}
