"use client";

import { usePathname } from "next/navigation";

export function RiderSiteFooter() {
  const pathname = usePathname();
  if (pathname === "/" || pathname.startsWith("/operator")) return null;

  return (
    <>
      <nav className="rider-mobile-nav" aria-label="Mobile navigation">
        <a href="/"><span aria-hidden="true">⌂</span>Home</a>
        <a href="/bookings"><span aria-hidden="true">▣</span>Trips</a>
        <a href="/ticket"><span aria-hidden="true">⌖</span>Ticket</a>
        <a href="/support"><span aria-hidden="true">◉</span>Support</a>
        <a href="/profile"><span aria-hidden="true">○</span>Profile</a>
      </nav>
      <footer className="rider-footer rider-site-footer" id="support">
      <div className="content-width footer-support-strip">
        <div><span aria-hidden="true">?</span><p><strong>Need help with your journey?</strong><small>Booking, boarding, and accessibility support are ready when you need it.</small></p></div>
        <a href="/support">Open help centre <b>→</b></a>
      </div>
      <div className="content-width footer-main">
        <div className="footer-brand">
          <a href="/" aria-label="SholGo home"><span>S</span><strong>SholGo</strong></a>
          <p>One trusted place for city buses and long-distance journeys across Ethiopia.</p>
          <div className="footer-trust"><span>✓ Clear ETB fares</span><span>✓ Digital tickets</span><span>✓ Local support</span></div>
        </div>
        <FooterColumn title="Travel" links={[["Find a bus", "/#routes"], ["My trips", "/bookings"], ["Find ticket", "/ticket"], ["Saved routes", "/saved"]]} />
        <FooterColumn title="Travel information" links={[["Service status", "/status"], ["Notifications", "/notifications"], ["Accessibility support", "/support"], ["Help centre", "/support"]]} />
        <FooterColumn title="Account" links={[["Profile and settings", "/profile"], ["Operator portal", "/operator"]]} />
      </div>
      <div className="content-width footer-bottom"><span>© 2026 SholGo · Addis Ababa, Ethiopia</span><span>English · አማርኛ</span></div>
      </footer>
    </>
  );
}

function FooterColumn({ links, title }: { links: Array<[string, string]>; title: string }) {
  return <nav className="footer-links" aria-label={title}><strong>{title}</strong>{links.map(([label, href]) => <a href={href} key={label}>{label}</a>)}</nav>;
}
