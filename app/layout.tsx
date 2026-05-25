import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "AudioBrief AI",
  description: "Транскрибатор и саммари для офисных записей"
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="ru">
      <body>{children}</body>
    </html>
  );
}
