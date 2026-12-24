import { useEffect, useState } from "react";
import { grants as demoGrants, logs as demoLogs } from "../../data/demo";
import { api, type OpsConsent, type OpsLedgerEntry, type OpsLog } from "../../shared/api";
import { PendingAccounts } from "./PendingAccounts";
import { CloseAccounts } from "./CloseAccounts";

export function AdminHome() {
  // The API returns the live cross-wallet snapshot; the seeded demo rows keep
  // the page useful when the operations feed is unreachable.
  const [grants, setGrants] = useState<OpsConsent[]>(demoGrants);
  const [logs, setLogs] = useState<OpsLog[]>(demoLogs);
  const [ledger, setLedger] = useState<OpsLedgerEntry[]>([]);
  const [live, setLive] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function refresh() {
    try {
      const data = await api.ops();
      setGrants(data.consents);
      setLogs(data.logs);
      setLedger(data.ledger?.entries ?? []);
      setLive(true);
      setError(null);
    } catch (err) {
      setLive(false);
      setError(err instanceof Error ? err.message : "Operations feed unavailable.");
    }
  }

  useEffect(() => {
    refresh();
  }, []);

  return (
    <div className="grid">
      <div>
        <p className="kicker">Administration</p>
        <h1 className="pageTitle">Operations</h1>
        <p className="muted">
          Providers, consent, access log, and off-chain integrity hashes.
          {live ? " Live from the API." : " Showing a local snapshot until the API responds."}
        </p>
        <button className="btn btnPrimary btnBlock" type="button" onClick={refresh}>
          Refresh
        </button>
        {error ? <p className="chipAlert">{error}</p> : null}
      </div>
      <PendingAccounts />
      <CloseAccounts />
      <section className="card">
        <h3>Enrolled providers</h3>
        <table className="table">
          <thead>
            <tr>
              <th>Actor</th>
              <th>Role</th>
              <th>Status</th>
              <th>Code</th>
            </tr>
          </thead>
          <tbody>
            {grants.map((grant) => (
              <tr key={grant.id}>
                <td data-label="Actor">{grant.providerName}</td>
                <td data-label="Role">{grant.role}</td>
                <td
                  data-label="Status"
                  className={grant.status === "active" ? "statusOk" : "statusWarn"}
                >
                  {grant.status}
                </td>
                <td data-label="Code">{grant.shareCode}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <section className="card">
        <h3>Integrity ledger</h3>
        <p className="muted">Clinical payloads stay off-chain. Only hashes are listed.</p>
        <table className="table">
          <thead>
            <tr>
              <th>When</th>
              <th>Kind</th>
              <th>Actor</th>
              <th>Hash</th>
            </tr>
          </thead>
          <tbody>
            {ledger.map((entry) => (
              <tr key={entry.id}>
                <td data-label="When">{String(entry.date).replace("T", " ").slice(0, 16)}</td>
                <td data-label="Kind">{entry.kind}</td>
                <td data-label="Actor">{entry.actor}</td>
                <td data-label="Hash">
                  <span className="chip chipInfo">{entry.hash}</span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <section className="card">
        <h3>Audit log</h3>
        <table className="table">
          <thead>
            <tr>
              <th>When</th>
              <th>Actor</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody>
            {logs.map((log) => (
              <tr key={log.id}>
                <td data-label="When">{log.at.replace("T", " ").slice(0, 16)}</td>
                <td data-label="Actor">{log.actor}</td>
                <td data-label="Action">{log.action}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}
