const API_URL = `${window.location.protocol}//${window.location.hostname}:8080`;

async function request(path: string, init?: RequestInit) {
  const response = await fetch(`${API_URL}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
  });
  const body = await response.json();
  if (!response.ok) {
    throw new Error(body.error || "Request failed");
  }
  return body;
}

export const api = {
  wallet: () => request("/v1/wallet"),
  ops: () => request("/v1/ops"),
  ledger: () => request("/v1/ledger"),
  providerLogin: (username: string, pin: string) =>
    request("/v1/auth/provider", {
      method: "POST",
      body: JSON.stringify({ username, pin }),
    }),
  pharmacy: (code: string) => request(`/v1/pharmacy/${encodeURIComponent(code)}`),
  dispense: (code: string) =>
    request(`/v1/pharmacy/${encodeURIComponent(code)}/dispense`, { method: "POST", body: "{}" }),
  lab: (code: string) => request(`/v1/lab/${encodeURIComponent(code)}`),
  addLab: (payload: {
    code: string;
    title: string;
    subtitle?: string;
    summary: string;
    facility?: string;
    actor?: string;
    details?: Record<string, string>;
  }) =>
    request("/v1/labs", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  addVisit: (summary: string, actor: string, facility: string) =>
    request("/v1/visits", {
      method: "POST",
      body: JSON.stringify({ summary, actor, facility }),
    }),
};
