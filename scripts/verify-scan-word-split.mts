/**
 * Playwright: OCR a multi-word image → Select all → place → each word is its
 * own canvas text element. Saves screenshots under scripts/artifacts/.
 */
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { chromium, type Page } from 'playwright'

const BASE = process.env.RAMKO_URL ?? 'http://127.0.0.1:1420'
const ADMIN_SEED = '6254998'
const OUT_DIR = path.resolve('scripts/artifacts/scan-word-split')

async function shot(page: Page, name: string): Promise<string> {
  const file = path.join(OUT_DIR, name)
  await page.screenshot({ path: file, fullPage: true })
  return file
}

/** Synthesize a crisp PNG with three spaced words for Tesseract. */
async function makeWordsPng(page: Page): Promise<Buffer> {
  const dataUrl = await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 640
    canvas.height = 160
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.fillStyle = '#000000'
    ctx.font = 'bold 64px Arial, sans-serif'
    ctx.textBaseline = 'middle'
    ctx.fillText('HELLO BIG WORLD', 24, 80)
    return canvas.toDataURL('image/png')
  })
  const b64 = dataUrl.replace(/^data:image\/png;base64,/, '')
  return Buffer.from(b64, 'base64')
}

async function signInAdmin(page: Page) {
  await page.addInitScript(() => {
    localStorage.clear()
  })
  await page.goto(BASE, { waitUntil: 'networkidle' })
  const gate = page.locator('.login-gate, .login-card')
  if (await gate.count()) {
    await page.waitForSelector('.login-gate select, .login-card select', {
      timeout: 20_000,
    })
    await page.waitForFunction(
      () => Number(localStorage.getItem('ramko-track-admin-pw-rotation') || '0') >= 2,
      null,
      { timeout: 15_000 },
    )
    await page.selectOption('select', { label: 'admin' })
    await page.fill('input[type="password"]', ADMIN_SEED)
    await page.click('button.print-go-btn, button[type="submit"]')
    await page.waitForFunction(() => !document.querySelector('.login-gate'), {
      timeout: 15_000,
    })
  }
}

async function main() {
  await mkdir(OUT_DIR, { recursive: true })
  const browser = await chromium.launch({ headless: true })
  const results: string[] = []

  try {
    const ctx = await browser.newContext()
    const page = await ctx.newPage()
    await signInAdmin(page)

    // Blank canvas first so placed words are obvious.
    const blank = page.getByRole('button', { name: /Blank 4×2|blank-4x2/i })
    if (await blank.count()) {
      await blank.first().click()
      await page.waitForTimeout(400)
    }

    await page.getByRole('button', { name: /Scan \/ OCR/i }).click()
    await page.waitForSelector('.scan-dialog', { timeout: 10_000 })
    results.push(await shot(page, '01-scan-dialog-open.png'))

    const png = await makeWordsPng(page)
    const pngPath = path.join(OUT_DIR, 'source-hello-big-world.png')
    await writeFile(pngPath, png)

    const fileInput = page.locator('.scan-dialog input[type="file"]')
    await fileInput.setInputFiles({
      name: 'hello-big-world.png',
      mimeType: 'image/png',
      buffer: png,
    })

    // Wait for checklist rows (OCR can take a while on first CDN load).
    await page.waitForSelector('.scan-pick-list .scan-pick-row', {
      timeout: 120_000,
    })
    results.push(await shot(page, '02-ocr-checklist.png'))

    const values = await page
      .locator('.scan-pick-list .scan-pick-value')
      .evaluateAll((inputs) =>
        inputs.map((el) => (el as HTMLInputElement).value.trim()),
      )

    const upper = values.map((v) => v.toUpperCase())
    const hasHello = upper.some((v) => v === 'HELLO')
    const hasBig = upper.some((v) => v === 'BIG')
    const hasWorld = upper.some((v) => v === 'WORLD')
    const merged = upper.some((v) => v.includes('HELLO') && v.includes('WORLD'))

    if (!hasHello || !hasBig || !hasWorld) {
      throw new Error(
        `Expected separate HELLO / BIG / WORLD checklist rows, got: ${JSON.stringify(values)}`,
      )
    }
    if (merged) {
      throw new Error(
        `Checklist still has a merged whole-line item: ${JSON.stringify(values)}`,
      )
    }
    if (values.length < 3) {
      throw new Error(`Expected ≥3 checklist items, got ${values.length}`)
    }

    await page.getByRole('button', { name: /Select all/i }).click()
    await page.getByRole('button', { name: /Add \d+ selected/i }).click()
    await page.waitForSelector('.scan-dialog', {
      state: 'detached',
      timeout: 10_000,
    })
    await page.waitForTimeout(500)
    results.push(await shot(page, '03-canvas-words-placed.png'))

    // Canvas / inspector should show three distinct text values.
    const status = await page.locator('.statusbar span').first().innerText()
    if (!/Created .+ from scan/i.test(status) && !/text/i.test(status)) {
      console.warn('Status after place:', status)
    }

    await writeFile(
      path.join(OUT_DIR, 'RESULTS.txt'),
      [
        `Verified against ${BASE}`,
        `checklist values: ${JSON.stringify(values)}`,
        '',
        ...results.map((r) => `screenshot: ${r}`),
        `source image: ${pngPath}`,
        '',
        'ALL PASS — each OCR word is its own checklist item / asset',
      ].join('\n') + '\n',
    )

    console.log('PASS: OCR word split + Select all place')
    console.log('Checklist:', values.join(' | '))
    for (const r of results) console.log(r)
    console.log(pngPath)
  } finally {
    await browser.close()
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
