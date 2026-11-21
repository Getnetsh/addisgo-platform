"use client";

import QRCode from "qrcode";
import { useEffect, useState } from "react";

export function TicketQrCode({ reference, size = 96 }: { reference: string; size?: number }) {
  const [image, setImage] = useState("");

  useEffect(() => {
    const ticketUrl = `${window.location.origin}/ticket?ref=${encodeURIComponent(reference)}`;
    let mounted = true;

    QRCode.toDataURL(ticketUrl, {
      color: { dark: "#102a24", light: "#ffffff" },
      errorCorrectionLevel: "M",
      margin: 1,
      width: Math.max(size * 3, 240),
    }).then((url) => {
      if (mounted) setImage(url);
    }).catch(() => {
      if (mounted) setImage("");
    });

    return () => { mounted = false; };
  }, [reference, size]);

  if (!image) {
    return <div aria-label="Preparing ticket QR code" className="grid shrink-0 place-items-center rounded-xl border border-slate-200 bg-white text-[10px] font-black text-slate-400" style={{ height: size, width: size }}>…</div>;
  }

  return <img alt={`Scannable ticket QR code for ${reference}`} className="shrink-0 rounded-xl border border-slate-200 bg-white p-1 shadow-sm" height={size} src={image} width={size} />;
}
