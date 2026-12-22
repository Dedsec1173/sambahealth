import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";

/**
 * Reusable, presentation-only building blocks shared by the provider features.
 * They carry no data logic so every feature can compose its own screens.
 */

export function Card({
  children,
  kicker,
  title,
  actions,
  className = "",
}: {
  children: ReactNode;
  kicker?: string;
  title?: ReactNode;
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <section className={`card ${className}`.trim()}>
      {kicker || title || actions ? (
        <div className="cardHead">
          <div>
            {kicker ? <p className="kicker">{kicker}</p> : null}
            {title ? <h3>{title}</h3> : null}
          </div>
          {actions ? <div className="cardHeadActions">{actions}</div> : null}
        </div>
      ) : null}
      {children}
    </section>
  );
}

export function StatCard({
  label,
  value,
  hint,
  tone = "",
}: {
  label: string;
  value: ReactNode;
  hint?: string;
  tone?: "warn" | "ok" | "";
}) {
  return (
    <article className={`statCard${tone ? ` is-${tone}` : ""}`}>
      <span className="statCardLabel">{label}</span>
      <strong className="statCardValue">{value}</strong>
      {hint ? <span className="statCardHint">{hint}</span> : null}
    </article>
  );
}

export function EmptyState({ title, hint }: { title: string; hint?: string }) {
  return (
    <div className="emptyState">
      <strong>{title}</strong>
      {hint ? <span className="muted">{hint}</span> : null}
    </div>
  );
}

export function Spinner({ label }: { label: string }) {
  return (
    <div className="loadingRow" role="status">
      <span className="spinner" aria-hidden="true" />
      <span className="muted">{label}</span>
    </div>
  );
}

export function ErrorBanner({ message, onRetry }: { message: string; onRetry?: () => void }) {
  const { t } = useTranslation();
  return (
    <div className="errorBanner" role="alert">
      <span>{message}</span>
      {onRetry ? (
        <button className="btn btnGhost btnSmall" type="button" onClick={onRetry}>
          {t("common.retry")}
        </button>
      ) : null}
    </div>
  );
}

export function StatusPill({ status, label }: { status: string; label?: string }) {
  const tone =
    status === "approved" || status === "active" || status === "fulfilled"
      ? "ok"
      : status === "declined" || status === "cancelled" || status === "revoked" || status === "expired" || status === "stopped" || status === "withdrawn"
        ? "warn"
        : "pending";
  return <span className={`statusPill is-${tone}`}>{label || status}</span>;
}
