import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  api,
  type ClinicFinanceSnapshot,
  type ClinicLedgerEntry,
} from "../../shared/api";
import { Card, EmptyState, ErrorBanner, Spinner, StatCard } from "../../shared/ui";

const INCOME_CATEGORIES = [
  "Consultation fees",
  "Laboratory tests",
  "Pharmacy / medicines",
  "Injections / procedures",
  "Dressings / wound care",
  "Maternity / antenatal",
  "Ultrasound / imaging",
  "Minor surgery",
  "Admissions / observation",
  "Vaccination / immunisation",
  "Donations / grants",
  "Other clinical services",
];

const EXPENSE_CATEGORIES = [
  "Medicines / drugs purchase",
  "Medical consumables",
  "Staff salaries / wages",
  "Electricity / water",
  "Generator fuel",
  "Cleaning / waste disposal",
  "Internet / telephone",
  "Equipment maintenance",
  "Rent / building",
  "Transport / logistics",
  "Other expenses",
];

const METHODS = ["Cash", "MTN MoMo", "Bank", "Orange Money"];

function formatXaf(n: number): string {
  return n.toLocaleString("fr-CM") + " FCFA";
}

export function FinanceTab() {
  const { t } = useTranslation();
  const [data, setData] = useState<ClinicFinanceSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [saving, setSaving] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Form state
  const [formType, setFormType] = useState<"Income" | "Expense">("Income");
  const [formDate, setFormDate] = useState(new Date().toISOString().slice(0, 10));
  const [formCategory, setFormCategory] = useState("");
  const [formDescription, setFormDescription] = useState("");
  const [formMethod, setFormMethod] = useState("Cash");
  const [formCounterparty, setFormCounterparty] = useState("");
  const [formAmount, setFormAmount] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const snap = await api.clinicFinance();
      setData(snap);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("finance.error"));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const amount = Number(formAmount);
    if (!formDate || !formCategory || !formDescription || !amount) return;
    setSaving(true);
    try {
      await api.addLedgerEntry({
        date: formDate,
        type: formType,
        category: formCategory,
        description: formDescription,
        method: formMethod,
        counterparty: formCounterparty,
        income: formType === "Income" ? amount : 0,
        expense: formType === "Expense" ? amount : 0,
      });
      setFormDescription("");
      setFormAmount("");
      setFormCounterparty("");
      setShowForm(false);
      void load();
    } catch {
      setError(t("finance.saveError"));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await api.deleteLedgerEntry(id);
      void load();
    } catch {
      setError(t("finance.deleteError"));
    }
  };

  const categories = formType === "Income" ? INCOME_CATEGORIES : EXPENSE_CATEGORIES;

  // Monthly aggregation
  const monthlyData = (() => {
    if (!data) return [];
    const byMonth: Record<string, { income: number; expense: number }> = {};
    for (const e of data.entries) {
      const m = e.date.slice(0, 7);
      if (!byMonth[m]) byMonth[m] = { income: 0, expense: 0 };
      byMonth[m].income += e.income;
      byMonth[m].expense += e.expense;
    }
    return Object.entries(byMonth)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([month, v]) => ({ month, ...v, net: v.income - v.expense }));
  })();

  // Category aggregation
  const categoryData = (() => {
    if (!data) return { income: [] as { category: string; amount: number }[], expense: [] as { category: string; amount: number }[] };
    const inc: Record<string, number> = {};
    const exp: Record<string, number> = {};
    for (const e of data.entries) {
      if (e.income > 0) inc[e.category] = (inc[e.category] || 0) + e.income;
      if (e.expense > 0) exp[e.category] = (exp[e.category] || 0) + e.expense;
    }
    return {
      income: Object.entries(inc)
        .map(([category, amount]) => ({ category, amount }))
        .sort((a, b) => b.amount - a.amount),
      expense: Object.entries(exp)
        .map(([category, amount]) => ({ category, amount }))
        .sort((a, b) => b.amount - a.amount),
    };
  })();

  if (loading && !data) return <Spinner label={t("finance.loading")} />;

  return (
    <div className="financeTab">
      {error ? <ErrorBanner message={error} onRetry={load} /> : null}

      <div className="financeHeader">
        <div>
          <p className="kicker">{t("finance.kicker")}</p>
          <h2 className="pageTitle">{t("finance.title")}</h2>
          <p className="muted">{t("finance.hint")}</p>
        </div>
        <div className="financeActions">
          <button className="btn btnPrimary" type="button" onClick={() => setShowForm(!showForm)}>
            {showForm ? t("common.cancel") : t("finance.addEntry")}
          </button>
          <button className="btn btnSecondary btnSmall" type="button" onClick={load}>
            {t("doctor.refresh")}
          </button>
        </div>
      </div>

      {data ? (
        <div className="statStrip" aria-live="polite">
          <StatCard
            label={t("finance.totalIncome")}
            value={formatXaf(data.totals.income)}
            tone="ok"
          />
          <StatCard
            label={t("finance.totalExpense")}
            value={formatXaf(data.totals.expense)}
            tone="warn"
          />
          <StatCard
            label={t("finance.netCashFlow")}
            value={(data.totals.net >= 0 ? "+" : "") + formatXaf(data.totals.net)}
            tone={data.totals.net >= 0 ? "ok" : "warn"}
          />
          <StatCard
            label={t("finance.transactionCount")}
            value={data.totals.count}
          />
        </div>
      ) : null}

      {showForm ? (
        <Card kicker={t("finance.newEntry")} title={t("finance.addEntry")}>
          <form className="financeForm" onSubmit={handleSubmit}>
            <div className="formRow">
              <label>
                {t("finance.type")}
                <select value={formType} onChange={(e) => { setFormType(e.target.value as "Income" | "Expense"); setFormCategory(""); }}>
                  <option value="Income">{t("finance.income")}</option>
                  <option value="Expense">{t("finance.expense")}</option>
                </select>
              </label>
              <label>
                {t("finance.date")}
                <input type="date" value={formDate} onChange={(e) => setFormDate(e.target.value)} required />
              </label>
            </div>
            <div className="formRow">
              <label>
                {t("finance.category")}
                <select value={formCategory} onChange={(e) => setFormCategory(e.target.value)} required>
                  <option value="">{t("finance.selectCategory")}</option>
                  {categories.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </label>
              <label>
                {t("finance.paymentMethod")}
                <select value={formMethod} onChange={(e) => setFormMethod(e.target.value)}>
                  {METHODS.map((m) => <option key={m} value={m}>{m}</option>)}
                </select>
              </label>
            </div>
            <label>
              {t("finance.description")}
              <input type="text" value={formDescription} onChange={(e) => setFormDescription(e.target.value)} placeholder={t("finance.descriptionPlaceholder")} required />
            </label>
            <div className="formRow">
              <label>
                {t("finance.amount")} (FCFA)
                <input type="number" min="1" value={formAmount} onChange={(e) => setFormAmount(e.target.value)} placeholder="25000" required />
              </label>
              <label>
                {t("finance.counterparty")}
                <input type="text" value={formCounterparty} onChange={(e) => setFormCounterparty(e.target.value)} placeholder={t("finance.counterpartyPlaceholder")} />
              </label>
            </div>
            <button className="btn btnPrimary btnBlock" type="submit" disabled={saving}>
              {saving ? t("doctor.saving") : t("finance.saveEntry")}
            </button>
          </form>
        </Card>
      ) : null}

      {monthlyData.length > 0 ? (
        <Card kicker={t("finance.summaryKicker")} title={t("finance.monthlySummary")}>
          <table className="table">
            <thead>
              <tr>
                <th>{t("finance.month")}</th>
                <th>{t("finance.income")}</th>
                <th>{t("finance.expense")}</th>
                <th>{t("finance.net")}</th>
              </tr>
            </thead>
            <tbody>
              {monthlyData.map((m) => (
                <tr key={m.month}>
                  <td data-label={t("finance.month")}>{m.month}</td>
                  <td data-label={t("finance.income")} className="statusOk">{formatXaf(m.income)}</td>
                  <td data-label={t("finance.expense")} className="statusWarn">{formatXaf(m.expense)}</td>
                  <td data-label={t("finance.net")} className={m.net >= 0 ? "statusOk" : "statusWarn"}>
                    {(m.net >= 0 ? "+" : "") + formatXaf(m.net)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      ) : null}

      <div className="financeCharts">
        {categoryData.income.length > 0 ? (
          <Card kicker={t("finance.revenueKicker")} title={t("finance.revenueByCategory")}>
            <div className="categoryBars">
              {categoryData.income.map((c) => {
                const pct = categoryData.income[0] ? (c.amount / categoryData.income[0].amount) * 100 : 0;
                return (
                  <div key={c.category} className="categoryRow">
                    <span className="categoryLabel">{c.category}</span>
                    <div className="categoryBarTrack">
                      <div className="categoryBarFill income" style={{ width: `${pct}%` }} />
                    </div>
                    <span className="categoryValue">{formatXaf(c.amount)}</span>
                  </div>
                );
              })}
            </div>
          </Card>
        ) : null}
        {categoryData.expense.length > 0 ? (
          <Card kicker={t("finance.expenseKicker")} title={t("finance.expenseByCategory")}>
            <div className="categoryBars">
              {categoryData.expense.map((c) => {
                const pct = categoryData.expense[0] ? (c.amount / categoryData.expense[0].amount) * 100 : 0;
                return (
                  <div key={c.category} className="categoryRow">
                    <span className="categoryLabel">{c.category}</span>
                    <div className="categoryBarTrack">
                      <div className="categoryBarFill expense" style={{ width: `${pct}%` }} />
                    </div>
                    <span className="categoryValue">{formatXaf(c.amount)}</span>
                  </div>
                );
              })}
            </div>
          </Card>
        ) : null}
      </div>

      <Card kicker={t("finance.ledgerKicker")} title={t("finance.recentTransactions")}>
        {data && data.entries.length > 0 ? (
          <table className="table">
            <thead>
              <tr>
                <th>{t("finance.date")}</th>
                <th>{t("finance.type")}</th>
                <th>{t("finance.category")}</th>
                <th>{t("finance.description")}</th>
                <th>{t("finance.paymentMethod")}</th>
                <th>{t("finance.income")}</th>
                <th>{t("finance.expense")}</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {data.entries.slice(0, 50).map((e: ClinicLedgerEntry) => (
                <tr key={e.id}>
                  <td data-label={t("finance.date")}>{e.date}</td>
                  <td data-label={t("finance.type")}>{e.type}</td>
                  <td data-label={t("finance.category")}>{e.category}</td>
                  <td data-label={t("finance.description")}>{e.description}</td>
                  <td data-label={t("finance.paymentMethod")}>
                    <span className="chip chipInfo">{e.method}</span>
                  </td>
                  <td data-label={t("finance.income")} className="statusOk">
                    {e.income > 0 ? formatXaf(e.income) : ""}
                  </td>
                  <td data-label={t("finance.expense")} className="statusWarn">
                    {e.expense > 0 ? formatXaf(e.expense) : ""}
                  </td>
                  <td>
                    {confirmDeleteId === e.id ? (
                      <div className="rowGap">
                        <button
                          className="btn btnDanger btnSmall"
                          type="button"
                          onClick={() => {
                            setConfirmDeleteId(null);
                            void handleDelete(e.id);
                          }}
                        >
                          {t("common.confirmDelete")}
                        </button>
                        <button
                          className="btn btnGhost btnSmall"
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                        >
                          {t("common.cancel")}
                        </button>
                      </div>
                    ) : (
                      <button
                        className="btn btnDanger btnSmall"
                        type="button"
                        onClick={() => setConfirmDeleteId(e.id)}
                        title={t("common.remove")}
                      >
                        ×
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <EmptyState title={t("finance.noEntries")} hint={t("finance.noEntriesHint")} />
        )}
      </Card>
    </div>
  );
}
