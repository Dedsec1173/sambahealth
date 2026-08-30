export function Logo({ size = 44, className = "" }: { size?: number; className?: string }) {
  return (
    <img
      className={`logoMark ${className}`.trim()}
      src="/logo.png"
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
