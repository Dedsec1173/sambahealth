'use strict';

let store = null;

export function bindBillingStore(nextStore) {
  store = nextStore;
}

function ensureBilling() {
  if (!store.billing || typeof store.billing !== "object") {
    store.billing = { accounts: [], payments: [], preferences: {} };
  }
  if (!Array.isArray(store.billing.accounts)) store.billing.accounts = [];
  if (!Array.isArray(store.billing.payments)) store.billing.payments = [];
  if (!store.billing.preferences || typeof store.billing.preferences !== "object") {
    store.billing.preferences = {};
  }
}

function money(n) {
  return Math.round(Number(n || 0) * 100) / 100;
}

function formatXaf(amount) {
  return `${money(amount).toLocaleString("en-US")} XAF`;
}

function seedBillingForPatient(phone, patientName) {
  ensureBilling();
  const existing = store.billing.accounts.some((item) => item.patientPhone === phone);
  if (existing) return;
  const now = Date.now();
  const accounts = [
    {
      id: `va-${phone}-1`,
      patientPhone: phone,
      patientName: patientName || "Patient",
      visitLabel: "Consultation - blood pressure follow-up",
      facility: "Deido Health Centre",
      serviceDate: new Date(now - 12 * 86400000).toISOString().slice(0, 10),
      statementDate: new Date(now - 5 * 86400000).toISOString().slice(0, 10),
      dueDate: new Date(now + 20 * 86400000).toISOString().slice(0, 10),
      guarantorName: patientName || "Patient",
      status: "open",
      charges: [
        { id: "ch1", label: "Consultation fee", amount: 15000 },
        { id: "ch2", label: "Nursing vital signs", amount: 3500 },
      ],
      insurancePaid: 8000,
      adjustments: 0,
      paid: 0,
    },
    {
      id: `va-${phone}-2`,
      patientPhone: phone,
      patientName: patientName || "Patient",
      visitLabel: "Laboratory panel",
      facility: "Bonanjo Laboratory",
      serviceDate: new Date(now - 40 * 86400000).toISOString().slice(0, 10),
      statementDate: new Date(now - 30 * 86400000).toISOString().slice(0, 10),
      dueDate: new Date(now - 5 * 86400000).toISOString().slice(0, 10),
      guarantorName: patientName || "Patient",
      status: "open",
      charges: [
        { id: "ch3", label: "Creatinine and electrolytes", amount: 22000 },
        { id: "ch4", label: "Lab draw fee", amount: 2500 },
      ],
      insurancePaid: 10000,
      adjustments: 1500,
      paid: 5000,
    },
  ];
  store.billing.accounts.unshift(...accounts);
  if (!store.billing.preferences[phone]) {
    store.billing.preferences[phone] = {
      paperless: true,
      autopay: false,
      updatedAt: new Date().toISOString(),
    };
  }
}

function accountBalance(account) {
  const charges = (account.charges || []).reduce((sum, item) => sum + Number(item.amount || 0), 0);
  return money(
    charges - Number(account.insurancePaid || 0) - Number(account.adjustments || 0) - Number(account.paid || 0),
  );
}

function publicBillingAccount(account) {
  const balance = accountBalance(account);
  const charges = money((account.charges || []).reduce((sum, item) => sum + Number(item.amount || 0), 0));
  return {
    id: account.id,
    visitLabel: account.visitLabel,
    facility: account.facility,
    serviceDate: account.serviceDate,
    statementDate: account.statementDate,
    dueDate: account.dueDate,
    guarantorName: account.guarantorName,
    status: balance <= 0 ? "paid" : account.status,
    charges: account.charges || [],
    chargesTotal: charges,
    insurancePaid: money(account.insurancePaid || 0),
    adjustments: money(account.adjustments || 0),
    paid: money(account.paid || 0),
    balance,
    overdue: balance > 0 && new Date(account.dueDate).getTime() < Date.now(),
  };
}

function billingSummaryFor(phone) {
  ensureBilling();
  if (phone === "677124408") seedBillingForPatient(phone);
  const accounts = store.billing.accounts
    .filter((item) => item.patientPhone === phone)
    .map(publicBillingAccount);
  const open = accounts.filter((item) => item.balance > 0);
  const totalBalance = money(open.reduce((sum, item) => sum + item.balance, 0));
  const overdueBalance = money(
    open.filter((item) => item.overdue).reduce((sum, item) => sum + item.balance, 0),
  );
  const payments = store.billing.payments
    .filter((item) => item.patientPhone === phone)
    .sort((a, b) => String(b.paidAt).localeCompare(String(a.paidAt)));
  const prefs = store.billing.preferences[phone] || {
    paperless: true,
    autopay: false,
  };
  return {
    currency: "XAF",
    totalBalance,
    overdueBalance,
    openAccounts: open.length,
    accounts,
    statements: accounts.map((item) => ({
      id: `st-${item.id}`,
      accountId: item.id,
      visitLabel: item.visitLabel,
      facility: item.facility,
      statementDate: item.statementDate,
      dueDate: item.dueDate,
      balance: item.balance,
      status: item.status,
      overdue: item.overdue,
    })),
    payments,
    preferences: prefs,
    policy:
      "Pay open visit accounts in full or in part. Statements are electronic when paperless billing is on.",
  };
}

// --- AI companion threads + quota (WS-3) -----------------------------------

/** Store slot that holds one AI companion thread per patient phone. */

export {
  ensureBilling,
  money,
  formatXaf,
  seedBillingForPatient,
  accountBalance,
  publicBillingAccount,
  billingSummaryFor,
};
