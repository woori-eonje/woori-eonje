import type { Metadata } from "next";
import { Analytics } from "@vercel/analytics/next";
import "./globals.css";

export const metadata: Metadata = {
  title: "우리 언제?",
  description: "모두의 가능한 시간을 모아, 가장 잘 맞는 시간을 찾아주는 모임 조율 서비스",
  verification: {
    other: { "naver-site-verification": "d494218193653e933916b19b6364795dafda6dd6" },
  },
  icons: { icon: "/favicon.svg" },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="ko">
      <body>
        {children}
        {process.env.VERCEL === "1" && <Analytics />}
      </body>
    </html>
  );
}
