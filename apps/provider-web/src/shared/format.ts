/** Small formatting helpers shared by every provider feature (WS-4). */

import i18n from "../i18n";

/** Follow the portal language instead of always formatting dates in English. */
function uiLocale(): string {
  return i18n.language?.startsWith("fr") ? "fr-FR" : "en-GB";
}

/** API base URL for `mediaUrl`, mirroring the client in `shared/api.ts`. */
function apiBase(): string {
  const fromEnv = (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, "");
  if (fromEnv) return fromEnv;
  // Keep media URLs same-origin when the dev server proxies the API.
  if (import.meta.env.VITE_PROXY_API) return "";
  if (typeof window === "undefined") return "http://localhost:8080";
  const { protocol, hostname, port } = window.location;
  if ((hostname === "localhost" || hostname === "127.0.0.1") && port === "5173") {
    return `${protocol}//${hostname}:8080`;
  }
  if (port && port !== "80" && port !== "443") {
    return `${protocol}//${hostname}:${port}`;
  }
  return `${protocol}//${hostname}`;
}

/** Turn a stored avatar path into a browser URL; absolute/`data:` paths pass through. */
export function mediaUrl(path?: string): string {
  if (!path) return "";
  if (path.startsWith("http://") || path.startsWith("https://") || path.startsWith("data:")) {
    return path;
  }
  return `${apiBase()}${path}`;
}

/** Every clinic time is shown in Douala time (UTC+1, no daylight saving). */
export const CLINIC_TIME_ZONE = "Africa/Douala";

/** A naive timestamp without an offset is Douala wall-clock, not browser time. */
function withDoualaOffset(value: string): string {
  const text = value.trim();
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?(\.\d+)?$/.test(text)) return text;
  return `${text}+01:00`;
}

function parseDate(value?: string | null): Date | null {
  if (!value) return null;
  const stamp = new Date(withDoualaOffset(value));
  return Number.isNaN(stamp.getTime()) ? null : stamp;
}

/** `"2026-10-07T09:00:00"` -> localized date + time in Douala, or "" when invalid. */
export function formatDateTime(value?: string | null, locale = uiLocale()): string {
  const stamp = parseDate(value);
  if (!stamp) return "";
  return stamp.toLocaleString(locale, {
    timeZone: CLINIC_TIME_ZONE,
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** Date only, in Douala time. */
export function formatDate(value?: string | null, locale = uiLocale()): string {
  const stamp = parseDate(value);
  if (!stamp) return "";
  return stamp.toLocaleDateString(locale, {
    timeZone: CLINIC_TIME_ZONE,
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

/** Clinic-facing label: "Wed 7 Oct 2026, 09:00" in Douala time. */
export function formatWhen(value?: string | null, locale = uiLocale()): string {
  const stamp = parseDate(value);
  if (!stamp) return String(value || "");
  return stamp.toLocaleString(locale, {
    timeZone: CLINIC_TIME_ZONE,
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** Whole years since `birthDate`, or null when unknown. */
export function ageFromBirthDate(birthDate?: string | null, now = Date.now()): number | null {
  const stamp = parseDate(birthDate);
  if (!stamp) return null;
  let age = new Date(now).getFullYear() - stamp.getFullYear();
  const monthDiff = new Date(now).getMonth() - stamp.getMonth();
  if (monthDiff < 0 || (monthDiff === 0 && new Date(now).getDate() < stamp.getDate())) {
    age -= 1;
  }
  return age >= 0 && age < 130 ? age : null;
}

/** Two-letter initials for an avatar. */
export function initials(name?: string): string {
  return String(name || "")
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || "")
    .join("");
}

/** Human "3 min ago" style label for recent activity. */
export function relativeTime(value?: string | null, now = Date.now()): string {
  const stamp = parseDate(value);
  if (!stamp) return "";
  const seconds = Math.round((now - stamp.getTime()) / 1000);
  if (Math.abs(seconds) < 60) return "just now";
  const minutes = Math.round(seconds / 60);
  if (Math.abs(minutes) < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (Math.abs(hours) < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  return days === 1 ? "yesterday" : `${days} days ago`;
}

/** `"2026-10-07T09:00"` (Douala wall-clock) for a `datetime-local` input. */
export function toLocalInputValue(value?: string | null): string {
  const stamp = parseDate(value);
  if (!stamp) return "";
  const parts: Record<string, string> = {};
  for (const part of new Intl.DateTimeFormat("en-CA", {
    timeZone: CLINIC_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(stamp)) {
    if (part.type !== "literal") parts[part.type] = part.value;
  }
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
}

/** Read a `datetime-local` value as Douala wall-clock and return the ISO instant. */
export function toClinicInstant(value?: string | null): string {
  const text = String(value || "").trim();
  if (!text) return "";
  const normalized = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(text)
    ? `${text}:00+01:00`
    : withDoualaOffset(text);
  const stamp = new Date(normalized);
  return Number.isNaN(stamp.getTime()) ? "" : stamp.toISOString();
}

/** Weekday names, indexed 0 = Sunday to match the API. */
export const WEEKDAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** "09:00" + 90 min -> "10:30" (used by the availability editor preview). */
export function addMinutesToHm(value: string, minutes: number): string {
  const [h, m] = String(value || "00:00").split(":").map(Number);
  const total = (Number.isFinite(h) ? h : 0) * 60 + (Number.isFinite(m) ? m : 0) + minutes;
  const wrapped = ((total % 1440) + 1440) % 1440;
  const hh = String(Math.floor(wrapped / 60)).padStart(2, "0");
  const mm = String(wrapped % 60).padStart(2, "0");
  return `${hh}:${mm}`;
}
