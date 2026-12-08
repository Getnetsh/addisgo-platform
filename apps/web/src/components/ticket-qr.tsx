"use client";

import type { PaymentStatus, SignedQrPayload } from "@addisgo/types";
import QRCode from "qrcode";
import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";

type TicketQrCodeProps = {
  bookingId?: string;
  isPreview?: boolean;
  reference: string;
  status?: string;
  paymentStatus?: PaymentStatus | string;
  size?: number;
};

export function TicketQrCode({
  bookingId,
  isPreview = false,
  reference,
  status = "pending",
  paymentStatus = "unverified",
  size = 96,
}: TicketQrCodeProps) {
  const [image, setImage] = useState("");
  const [qrError, setQrError] = useState(false);

  const normalizedStatus = status.toLowerCase();
  const normalizedPayment = paymentStatus.toLowerCase();
  const isVerifiedForBoarding =
    Boolean(bookingId) &&
    normalizedStatus === "confirmed" &&
    normalizedPayment === "succeeded";

  useEffect(() => {
    let mounted = true;
    const controller = new AbortController();
    setImage("");
    setQrError(false);

    if (isPreview) {
      void QRCode.toDataURL(`SHOLGO DEMO PREVIEW: NOT VALID FOR TRAVEL; REFERENCE=${reference}`, {
        color: { dark: "#102a24", light: "#ffffff" },
        errorCorrectionLevel: "M",
        margin: 1,
        width: Math.max(size * 3, 240),
      }).then((dataUrl) => {
        if (mounted) setImage(dataUrl);
      }).catch((error: unknown) => {
        if (mounted) {
          setQrError(true);
          console.error("Could not generate the preview ticket QR code.", error);
        }
      });

      return () => {
        mounted = false;
        controller.abort();
      };
    }

    if (!isVerifiedForBoarding || !bookingId) {
      return () => {
        mounted = false;
        controller.abort();
      };
    }

    void (async () => {
      try {
        const { data: sessionData } = await createClient().auth.getSession();
        if (!sessionData.session) {
          if (mounted) setQrError(true);
          return;
        }
        const apiBase = (process.env.NEXT_PUBLIC_API_URL ?? "http://127.0.0.1:8000").replace(/\/api\/v1\/?$/, "");
        const response = await fetch(`${apiBase}/api/v1/bookings/${encodeURIComponent(bookingId)}/qr`, {
          headers: { Authorization: `Bearer ${sessionData.session.access_token}` },
          signal: controller.signal,
        });
        if (!response.ok) {
          if (mounted) setQrError(true);
          return;
        }
        const payload = (await response.json()) as Partial<SignedQrPayload>;
        if (!payload.qr_token) {
          if (mounted) setQrError(true);
          return;
        }
        const dataUrl = await QRCode.toDataURL(payload.qr_token, {
          color: { dark: "#102a24", light: "#ffffff" },
          errorCorrectionLevel: "M",
          margin: 1,
          width: Math.max(size * 3, 240),
        });
        if (mounted) setImage(dataUrl);
      } catch {
        if (mounted && !controller.signal.aborted) setQrError(true);
      }
    })();

    return () => {
      mounted = false;
      controller.abort();
    };
  }, [bookingId, isPreview, isVerifiedForBoarding, reference, size]);

  if (!isPreview && !isVerifiedForBoarding) {
    const noticeText =
      normalizedStatus === "cancelled"
        ? "No boarding QR · booking cancelled"
        : normalizedPayment === "pending"
          ? "No boarding QR · payment verification pending"
          : normalizedPayment === "failed"
            ? "No boarding QR · payment failed"
            : "No boarding QR · payment unverified";
    return (
      <span className="max-w-44 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-center text-xs font-bold text-amber-800">
        {noticeText}
      </span>
    );
  }

  if (qrError) {
    return (
      <span aria-label="Ticket QR code unavailable" className="max-w-44 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-center text-xs font-bold text-amber-800" role="alert">
        {isPreview ? "Preview QR unavailable" : "Boarding QR unavailable · refresh to retry"}
      </span>
    );
  }

  if (!image) {
    return (
      <div
        aria-label="Preparing ticket QR code"
        className="grid shrink-0 place-items-center rounded-xl border border-slate-200 bg-white text-[10px] font-black text-slate-400"
        style={{ height: size, width: size }}
      >
        …
      </div>
    );
  }

  return (
    <img
      alt={isPreview ? `Preview-only QR code, not valid for travel; reference ${reference}` : `Signed boarding QR code for ${reference}`}
      className="shrink-0 rounded-xl border border-slate-200 bg-white p-1 shadow-sm"
      height={size}
      src={image}
      width={size}
    />
  );
}
