import type { Metadata } from "next";
import "./styles.css";

export const metadata: Metadata = {
  title: "ArCred",
  description: "Credit lines for autonomous agents on Arc.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
