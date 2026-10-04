function apiBase() {
  const fromEnv = import.meta.env.VITE_API_URL as string | undefined;
  if (fromEnv) return fromEnv.replace(/\/$/, "");
  if (typeof window === "undefined") return "http://localhost:8080";
  const { protocol, hostname, port } = window.location;
  if (hostname === "localhost" || hostname === "127.0.0.1") {
    return `${protocol}//${hostname}:8080`;
  }
  // Same Railway host serves API + patient web + provider portal.
  if (port && port !== "80" && port !== "443") {
    return `${protocol}//${hostname}:${port}`;
  }
  return `${protocol}//${hostname}`;
}

const API_URL = apiBase();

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
  ops: () => request("/v1/ops"),
  patientByPhone: (phone: string) =>
    request(`/v1/provider/patient?phone=${encodeURIComponent(phone)}`),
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
  addVisit: (summary: string, actor: string, facility: string, phone: string) =>
    request("/v1/visits", {
      method: "POST",
      body: JSON.stringify({ summary, actor, facility, phone }),
    }),
};
