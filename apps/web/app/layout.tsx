import type { Metadata } from "next";
import { Analytics } from "@vercel/analytics/next";
import { site, siteOpenGraph } from "@/lib/site";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL(site.url),
  title: site.name,
  description: site.description,
  // 홈에서만 색인을 허용한다. 초대 토큰이나 모임 정보는 공유 메타데이터에 넣지 않는다.
  robots: { index: false, follow: false },
  openGraph: siteOpenGraph,
  twitter: { card: "summary_large_image", title: site.title, description: site.description },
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
