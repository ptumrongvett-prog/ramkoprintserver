import { chromium } from "playwright";
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1280, height: 800 } });
try {
  await p.goto("https://a1-ramko-ai-agent.web.app", { waitUntil: "networkidle", timeout: 20000 });
  await p.screenshot({ path: "scripts/artifacts/task-tracker-review/04-ramko-track-live.png" });
  console.log("captured");
} catch (e: any) {
  console.log("skip:", e.message);
}
await b.close();
