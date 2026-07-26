/* One-shot review capture of the Task Tracker app on :8765.
   Screenshots Brand (default) and Light themes, and logs key facts. */
import { chromium } from "playwright";
import path from "node:path";

const OUT = path.resolve("scripts/artifacts/task-tracker-review");
const URL = "http://localhost:8765/";

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 860 } });

const logoResponses: { url: string; status: number }[] = [];
page.on("response", (r) => {
  if (r.url().includes("ramko-logo")) logoResponses.push({ url: r.url(), status: r.status() });
});

await page.goto(URL, { waitUntil: "networkidle" });

// Facts about the default (brand) state
const facts = await page.evaluate(() => {
  const html = document.documentElement;
  const logo = document.querySelector("img.brand-logo") as HTMLImageElement | null;
  const cs = getComputedStyle(html);
  const accent = cs.getPropertyValue("--color-accent").trim();
  const bg = getComputedStyle(document.body).backgroundColor;
  const toggle = Array.from(document.querySelectorAll('[data-action="set-theme"]')).map(
    (b) => (b as HTMLElement).dataset.theme
  );
  return {
    dataTheme: html.getAttribute("data-theme"),
    accent,
    bodyBg: bg,
    logoPresent: !!logo,
    logoVisible: logo ? logo.offsetWidth > 0 && logo.naturalWidth > 0 : false,
    logoNatural: logo ? `${logo.naturalWidth}x${logo.naturalHeight}` : null,
    themeOptions: toggle,
    savedKeyRamko: localStorage.getItem("ramko-theme"),
    savedKeyTaskTracker: localStorage.getItem("task-tracker-theme"),
  };
});
console.log("DEFAULT STATE:", JSON.stringify(facts, null, 2));
console.log("LOGO RESPONSES:", JSON.stringify(logoResponses));

// Add sample data so screenshots show a real UI, not an empty shell
await page.fill("#newPersonName", "Alice");
await page.click('#addPersonForm button[type="submit"]');
await page.fill("#newPersonName", "Bob");
await page.click('#addPersonForm button[type="submit"]');
// Select Alice and add tasks if the form exists
const taskTitle = page.locator("#newTaskTitle");
if (await taskTitle.count()) {
  await taskTitle.fill("Ship weekly report");
  await page.click('#addTaskForm button[type="submit"]').catch(() => {});
  await taskTitle.fill("Review PO backlog").catch(() => {});
  await page.keyboard.press("Enter").catch(() => {});
}
await page.waitForTimeout(300);

await page.screenshot({ path: path.join(OUT, "01-brand-default.png"), fullPage: true });

// Switch to Light
await page.click('[data-action="set-theme"][data-theme="light"]');
await page.waitForTimeout(300);
const lightFacts = await page.evaluate(() => ({
  dataTheme: document.documentElement.getAttribute("data-theme"),
  accent: getComputedStyle(document.documentElement).getPropertyValue("--color-accent").trim(),
  savedTaskTracker: localStorage.getItem("task-tracker-theme"),
  savedRamko: localStorage.getItem("ramko-theme"),
}));
console.log("LIGHT STATE:", JSON.stringify(lightFacts, null, 2));
await page.screenshot({ path: path.join(OUT, "02-light.png"), fullPage: true });

// Reload — does the light preference persist?
await page.reload({ waitUntil: "networkidle" });
const afterReload = await page.evaluate(() => document.documentElement.getAttribute("data-theme"));
console.log("THEME AFTER RELOAD:", afterReload);

// Header close-up in brand
await page.click('[data-action="set-theme"][data-theme="brand"]');
await page.waitForTimeout(300);
const header = page.locator("header.topbar");
await header.screenshot({ path: path.join(OUT, "03-header-brand.png") });

await browser.close();
console.log("DONE");
