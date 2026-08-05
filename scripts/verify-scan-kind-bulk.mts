/**
 * Playwright: Select all OCR words → change one row's kind to Barcode →
 * every checked row becomes Barcode.
 */
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { chromium, type Page } from 'playwright'

const BASE = process.env.RAMKO_URL ?? 'http://127.0.0.1:1420'
const ADMIN_SEED = '6254998'
const OUT_DIR = path.resolve('scripts/artifacts/scan-kind-bulk')

async function shot(page: Page, name: string): Promise<string> {
  const file = path.join(OUT_DIR, name)
  await page.screenshot({ path: file, fullPage: true })
  return file
}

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
  return Buffer.from(dataUrl.replace(/^data:image\/png;base64,/, ''), 'base64')
}

async function signInAdmin(page: Page) {
  await page.addInitScript(() => {
    localStorage.clear()
  })
  await page.goto(BASE, { waitUntil: 'networkidle' })
  if (await page.locator('.login-gate, .login-card').count()) {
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
  const shots: string[] = []

  try {
    const page = await browser.newPage()
    await signInAdmin(page)

    await page.getByRole('button', { name: /Scan \/ OCR/i }).click()
    await page.waitForSelector('.scan-dialog', { timeout: 10_000 })

    const png = await makeWordsPng(page)
    await page.locator('.scan-dialog input[type="file"]').setInputFiles({
      name: 'hello-big-world.png',
      mimeType: 'image/png',
      buffer: png,
    })

    await page.waitForSelector('.scan-pick-list .scan-pick-row', {
      timeout: 120_000,
    })
    await page.getByRole('button', { name: /Select all/i }).click()
    await page.waitForSelector('.scan-pick-bulk-hint', { timeout: 5_000 })

    const kindsBefore = await page
      .locator('.scan-pick-kind')
      .evaluateAll((els) =>
        els.map((el) => (el as HTMLSelectElement).value),
      )
    if (!kindsBefore.every((k) => k === 'text')) {
      throw new Error(`Expected all Text before bulk change, got ${kindsBefore}`)
    }

    // Change only the first checked row's kind → should broadcast.
    await page.locator('.scan-pick-kind').first().selectOption('barcode')

    const kindsAfter = await page
      .locator('.scan-pick-kind')
      .evaluateAll((els) =>
        els.map((el) => (el as HTMLSelectElement).value),
      )
    if (kindsAfter.length < 3 || !kindsAfter.every((k) => k === 'barcode')) {
      throw new Error(
        `Expected all Barcode after bulk kind change, got ${JSON.stringify(kindsAfter)}`,
      )
    }

    shots.push(await shot(page, '01-all-checked-barcode.png'))

    await writeFile(
      path.join(OUT_DIR, 'RESULTS.txt'),
      [
        `Verified against ${BASE}`,
        `kinds after: ${JSON.stringify(kindsAfter)}`,
        '',
        ...shots.map((s) => `screenshot: ${s}`),
        '',
        'ALL PASS — kind change applied to all checked rows',
      ].join('\n') + '\n',
    )

    console.log('PASS: bulk kind applies to all checked')
    console.log('kinds:', kindsAfter.join(' | '))
    for (const s of shots) console.log(s)
  } finally {
    await browser.close()
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
