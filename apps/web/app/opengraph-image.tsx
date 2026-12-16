import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import { site } from "@/lib/site";

export const alt = site.title;
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default async function OpenGraphImage() {
  const logo = await readFile(join(process.cwd(), "public/logo.svg"), "base64");
  return new ImageResponse(
    <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", background: "#F6F8FA" }}>
      <svg width={1200} height={630} viewBox="0 0 1200 630" style={{ position: "absolute" }}>
        <circle cx="8" cy="-50" r="252" fill="#E6DBF7" />
        <path d="M890 0h290a145 145 0 0 1-290 0" fill="#D6E7FF" />
        <path d="M48 630a132 132 0 0 1 264 0" fill="none" stroke="#FD766F" strokeWidth="65" />
        <path d="M780 630a210 210 0 0 1 420 0" fill="#1A9562" />
        <circle cx="942" cy="535" r="13" fill="white" />
        <circle cx="1038" cy="535" r="13" fill="white" />
        <path d="M966 579q24 22 48 0" fill="none" stroke="white" strokeWidth="11" strokeLinecap="round" />
      </svg>
      {/* next/og는 HTML 이미지 요소로 로고를 PNG에 합성한다. */}
      <img width={766} height={165} src={`data:image/svg+xml;base64,${logo}`} alt={site.name} />
    </div>,
    size,
  );
}
