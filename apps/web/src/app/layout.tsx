import type { Metadata } from "next";
import "bootstrap/dist/css/bootstrap.min.css";
import "./globals.css";
import { RiderSiteFooter } from "@/components/rider-site-footer";

export const metadata: Metadata = {
  title: "SholGo | Bus travel, made simple",
  description:
    "Plan city and long-distance bus journeys across Addis Ababa and Ethiopia.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body>
        <a className="skip-link" href="#main-content">Skip to main content</a>
        {children}
        <RiderSiteFooter />
      </body>
    </html>
  );
}
