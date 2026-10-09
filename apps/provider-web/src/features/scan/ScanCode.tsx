import { useEffect, useRef, useState } from "react";
import { Html5Qrcode } from "html5-qrcode";

export function ScanCode({
  onCode,
}: {
  onCode: (code: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const boxId = useRef(`qr-box-${Math.random().toString(36).slice(2, 8)}`);
  const scanner = useRef<Html5Qrcode | null>(null);

  useEffect(() => {
    if (!open) return;
    const instance = new Html5Qrcode(boxId.current);
    scanner.current = instance;
    instance
      .start(
        { facingMode: "environment" },
        { fps: 8, qrbox: { width: 220, height: 220 } },
        (text) => {
          const cleaned = text.trim().toUpperCase();
          if (!cleaned) return;
          onCode(cleaned);
          setOpen(false);
        },
        () => undefined,
      )
      .catch(() => {
        setError("Camera unavailable. Type the code instead.");
      });

    return () => {
      instance
        .stop()
        .then(() => instance.clear())
        .catch(() => undefined);
      scanner.current = null;
    };
  }, [open, onCode]);

  return (
    <div className="scanWrap">
      <button
        className="btn btnGhost btnBlock"
        type="button"
        onClick={() => {
          setError(null);
          setOpen((value) => !value);
        }}
      >
        {open ? "Close camera" : "Scan patient QR"}
      </button>
      {open ? <div id={boxId.current} className="qrBox" /> : null}
      {error ? <p className="chipAlert">{error}</p> : null}
    </div>
  );
}
