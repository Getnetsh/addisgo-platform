"use client";

import QRCode from "qrcode";
import { useEffect, useState } from "react";

export function TicketQrCode({ isPreview = false, reference, size = 96 }: { isPreview?: boolean; reference: string; size?: number }) {
  const [image, setImage] = useState("");
  const [error, setError] = useState(false);

  useEffect(() => {
    let mounted = true;
    setImage("");
    setError(false);
    const payload = isPreview
      ? `SHOLGO DEMO PREVIEW: NOT VALID FOR TRAVEL; REFERENCE=${reference}`
      : `${window.location.origin}/ticket?ref=${encodeURIComponent(reference)}`;

    QRCode.toDataURL(payload, {
      color: { dark: "#102a24", light: "#ffffff" },
      errorCorrectionLevel: "M",
      margin: 1,
      width: Math.max(size * 3, 240),
    }).then((url) => {
      if (mounted) setImage(url);
    }).catch((cause: unknown) => {
      if (mounted) {
        setImage("");
        setError(true);
        console.error("Could not generate the ticket QR code.", cause);
      }
    });

    return () => { mounted = false; };
  }, [isPreview, reference, size]);

  if (error) {
    return <div aria-label="Ticket QR code unavailable" className="grid shrink-0 place-items-center rounded-xl border border-amber-200 bg-amber-50 px-2 text-center text-[10px] font-bold text-amber-900" role="alert" style={{ height: size, width: size }}>QR unavailable</div>;
  }
  if (!image) {
    return <div aria-label="Preparing ticket QR code" className="grid shrink-0 place-items-center rounded-xl border border-slate-200 bg-white text-[10px] font-black text-slate-400" style={{ height: size, width: size }}>…</div>;
  }

  return <img alt={isPreview ? `Preview-only QR code, not valid for travel; reference ${reference}` : `Scannable ticket QR code for ${reference}`} className="shrink-0 rounded-xl border border-slate-200 bg-white p-1 shadow-sm" height={size} src={image} width={size} />;
}
