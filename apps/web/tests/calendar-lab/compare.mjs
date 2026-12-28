import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { writeFileSync } from "node:fs";
import { scenarios } from "./scenarios.ts";

const { chromium } = createRequire(import.meta.url)("playwright");
const url = pathToFileURL(process.argv[2]).href;
const repeats = Number(process.argv[3] || 10);
const mobile = process.argv[4] === "mobile";
const viewport = mobile ? { width: 375, height: 812 } : { width: 1280, height: 960 };
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({
  viewport,
  hasTouch: mobile,
  isMobile: mobile,
  timezoneId: "Asia/Seoul",
  locale: "ko-KR",
  offline: true,
});
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
page.on("request", (r) => {
  if (/^https?:/.test(r.url())) errors.push("External request " + r.url());
});
page.setDefaultTimeout(3500);
const button = (name) => page.getByRole("button", { name, exact: typeof name === "string" });
const activate = (target) => (mobile ? target.tap() : target.click());
const tap = async (name) => activate(button(name));
const select = (i) => page.getByLabel("테스트 일정").selectOption(String(i));
const weekly = () => activate(page.locator("summary"));
const preset = async (name) => {
  await weekly();
  await tap(name);
};
const submit = () => tap("테스트 제출");
const modal = page.getByRole("dialog");
const importBtn = /^가상 일정 가져오기/;
const weekdays = ["월", "화", "수", "목", "금", "토", "일"];
const run = async (i, cal) => {
  const s = scenarios[i];
  const daily = i === 0;
  await tap(cal ? "가상 캘린더" : "직접 입력");
  await preset(cal || daily ? "언제든 가능" : "안 되는 시간만 표시");
  if (!cal && !daily) {
    for (const [d, h] of s.hours.slice(0, 7).entries()) {
      if (h) await tap(weekdays[d] + "요일 " + h + "시 가능");
    }
  }
  await tap("기간 전체에 적용");
  if (cal) {
    await tap(importBtn);
    await tap(s.hours.length ? "불가로 적용" : "닫기");
  } else if (daily) {
    await activate(page.getByRole("tab", { name: /불가/ }));
    for (const [d, h] of s.hours.entries()) {
      if (d) await tap(new RegExp("^" + weekdays[d % 7] + " 1[.]" + (d + 4) + ","));
      await tap("오후 " + (h - 12) + "–" + (h - 11) + "시 가능");
    }
  }
  const summary = await page.locator(".summary").innerText();
  const busy = s.hours.filter(Boolean).length;
  assert.ok(summary.includes("가능 " + (s.days * 5 - busy) + " · 애매 0 · 불가 " + busy), summary);
  await submit();
  await page.getByText("모든 응답이 일치해요").waitFor();
  const row = await page.locator(".result p b").nth(Number(cal)).textContent();
  const clicks = row.split("회")[0];
  const ms = Number(await page.locator(".result p").nth(Number(cal)).getAttribute("data-ms"));
  assert.ok(ms > 0);
  return { label: s.label, calendar: cal, clicks: Number(clicks), ms: Math.round(ms) };
};
try {
  await page.goto(url);
  await page.getByRole("heading", { name: "가능한 시간 선택" }).waitFor();
  await page.screenshot({ path: mobile ? "phone.png" : "home.png", fullPage: true });
  await preset("언제든 가능");
  await tap("기간 전체에 적용");
  await tap(importBtn);
  await page.screenshot({ path: mobile ? "phone-preview.png" : "preview.png" });
  await tap("취소");
  assert.match(await page.locator(".summary").innerText(), /가능 70/);
  await tap(importBtn);
  await tap("불가로 적용");
  await tap(importBtn);
  await modal.getByText("변경할 시간이 없어요").waitFor();
  await tap("닫기");
  await tap("오후 6–7시 불가");
  await submit();
  await page.getByRole("alert").waitFor();
  await activate(page.getByRole("tab", { name: /불가/ }));
  await tap("오후 6–7시 가능");
  await submit();
  await page.getByText("모든 응답이 일치해요").waitFor();
  for (const width of [320, 375, 768]) {
    await page.setViewportSize({ width, height: 720 });
    await tap("가상 캘린더");
    await tap(importBtn);
    await modal.waitFor();
    assert.ok(await page.locator("body").evaluate((el) => el.scrollWidth <= window.innerWidth));
    assert.ok(await modal.evaluate((el) => el.scrollWidth <= el.clientWidth));
    if (width === 375) await page.screenshot({ path: "mobile.png" });
    await tap("취소");
  }
  await page.setViewportSize(viewport);
  await tap("처음부터 다시 입력");
  console.log("UI OK: cancel, repeat, override, mismatch, viewport");
  const raw = [];
  for (const i of scenarios.keys()) {
    await select(i);
    for (let j = 0; j <= repeats; j++) {
      for (const cal of j % 2 === 0 ? [false, true] : [true, false]) {
        const record = await run(i, cal);
        if (j) raw.push({ ...record, round: j });
      }
    }
    const median = (cal) => {
      const series = raw.filter((r) => r.label === scenarios[i].label && r.calendar === cal);
      assert.equal(new Set(series.map((r) => r.clicks)).size, 1);
      const times = series.map((r) => r.ms).sort((a, b) => a - b);
      return [
        series[0].clicks,
        (times[Math.floor((times.length - 1) / 2)] + times[Math.floor(times.length / 2)]) / 2,
      ];
    };
    console.log(scenarios[i].label, median(false), median(true));
  }
  assert.deepEqual(errors, []);
  writeFileSync(
    mobile ? "touch.json" : "runs.json",
    JSON.stringify({ browser: browser.version(), raw }, null, 2),
  );
} catch (e) {
  console.error(errors, (await page.locator("body").innerText()).slice(-470));
  throw e;
} finally {
  await browser.close();
}
