import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import { site } from "@/lib/site";

export const alt = site.title;
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default async function OpenGraphImage() {
  const logo = await readFile(join(process.cwd(), "public/sky/logo.png"), "base64");
  return new ImageResponse(
    <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", background: "#B9EAFA" }}>
      {/* next/og는 HTML 이미지 요소로 로고를 PNG에 합성한다. */}
      <img width={756} height={280} src={`data:image/png;base64,${logo}`} alt={site.name} />
    </div>,
    size,
  );
}
