import { createRequire } from "node:module";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
const require = createRequire(import.meta.url);
const esbuild = require("esbuild");
const tailwind = require("@tailwindcss/postcss");
const postcss = createRequire(require.resolve("@tailwindcss/postcss"))("postcss");
const target = resolve(process.argv[2] || "calendar-lab.html");
process.chdir(fileURLToPath(new URL("../../", import.meta.url)));
const { outputFiles } = await esbuild.build({
  absWorkingDir: process.cwd(),
  entryPoints: ["tests/calendar-lab/Lab.tsx"],
  outfile: "lab.js",
  write: false,
  bundle: true,
  minify: true,
  platform: "browser",
  jsx: "automatic",
  define: { "process.env": "{}", "process.env.NODE_ENV": '"production"' },
  tsconfig: "tsconfig.json",
  loader: { ".module.css": "local-css" },
});
const globals = resolve("app/globals.css");
const base = await postcss([tailwind({ optimize: true })]).process(readFileSync(globals, "utf8"), {
  from: globals,
});
const css = base.css.replaceAll(
  "/fonts/PretendardVariable.woff2",
  "data:font/woff2;base64," + readFileSync("public/fonts/PretendardVariable.woff2", "base64"),
);
const content = (ext) => outputFiles.find((f) => f.path.endsWith(ext)).text;
writeFileSync(
  target,
  `<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; font-src data:; img-src data:; connect-src 'none'"><title>우리 언제? · 가상 캘린더 비교</title><style>${css}\n${content(".css")}</style><div id="root"></div><script>${content(".js").replaceAll("</script", "<\\/script")}</script></html>`,
);
