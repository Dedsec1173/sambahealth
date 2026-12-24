import { useCallback, useEffect, useState } from "react";
import { api, type ClinicianProfile } from "../../shared/api";

const roleLabel: Record<string, string> = {
  lab: "Laboratory",
  pharmacist: "Pharmacy",
  doctor: "Doctor",
};

/** Lab and pharmacy accounts waiting for an administrator's decision. */
export function PendingAccounts() {
  const [items, setItems] = useState<ClinicianProfile[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const data = await api.adminClinicians("pending");
      setItems(data.clinicians || []);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load pending accounts.");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function decide(item: ClinicianProfile, decision: "approve" | "reject") {
    let note = "";
    if (decision === "reject") {
      const answer = window.prompt(`Why is ${item.fullName} rejected? The owner sees this reason.`);
      if (answer === null) return;
      note = answer.trim();
    } else if (!window.confirm(`Approve ${item.fullName}? Patients will be able to find it once published.`)) {
      return;
    }
    setBusy(item.id);
    setError(null);
    try {
      await api.adminDecideClinician(item.id, decision, note);
      setNotice(`${item.fullName} ${decision === "approve" ? "approved" : "rejected"}.`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save the decision.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="card">
      <h3>Accounts waiting for approval</h3>
      {error ? <p className="chipAlert">{error}</p> : null}
      {notice ? <p className="chipSoft ok">{notice}</p> : null}
      {items.length === 0 ? (
        <p className="muted">No laboratory or pharmacy account is waiting.</p>
      ) : (
        <table className="table">
          <thead>
            <tr>
              <th>Name</th>
              <th>Type</th>
              <th>Registration</th>
              <th>Contact</th>
              <th>Decision</th>
            </tr>
          </thead>
          <tbody>
            {items.map((item) => (
              <tr key={item.id}>
                <td data-label="Name">
                  {item.fullName}
                  <br />
                  <span className="muted">
                    {item.facility} · {item.city}
                  </span>
                </td>
                <td data-label="Type">{roleLabel[item.role] || item.role}</td>
                <td data-label="Registration">{item.licenseNumber}</td>
                <td data-label="Contact">
                  {item.phone}
                  {item.email ? ` · ${item.email}` : ""}
                </td>
                <td data-label="Decision">
                  <button
                    className="btn btnPrimary btnSmall"
                    type="button"
                    disabled={busy === item.id}
                    onClick={() => void decide(item, "approve")}
                  >
                    Approve
                  </button>{" "}
                  <button
                    className="btn btnDanger btnSmall"
                    type="button"
                    disabled={busy === item.id}
                    onClick={() => void decide(item, "reject")}
                  >
                    Reject
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
