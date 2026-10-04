export function Logo({ size = 44, className = "" }: { size?: number; className?: string }) {
  const base = (import.meta.env.BASE_URL || "/").endsWith("/")
    ? import.meta.env.BASE_URL || "/"
    : `${import.meta.env.BASE_URL || "/"}/`;
  return (
    <img
      className={`logoMark ${className}`.trim()}
      src={`${base}logo.png`}
      alt="Samba Health"
      width={size}
      height={size}
    />
  );
}

export function BrandLockup({
  subtitle,
  inverted = false,
}: {
  subtitle?: string;
  inverted?: boolean;
}) {
  return (
    <div className={`brand ${inverted ? "brandInverted" : ""}`}>
      <Logo size={48} />
      <div>
        <div className="brandName">Samba Health</div>
        {subtitle ? <div className="brandSub">{subtitle}</div> : null}
      </div>
    </div>
  );
}
