/**
 * Playwright: place two text objects, multi-select both, and prove every
 * Edit-selected control (Bold, Font, Text content) writes to BOTH of them.
 * Screenshots land in scripts/artifacts/multiselect-inspector/.
 */
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { chromium, type Page } from 'playwright'

const BASE = process.env.RAMKO_URL ?? 'http://127.0.0.1:1420'
const ADMIN_SEED = '6254998'
const OUT_DIR = path.resolve(
  process.env.RAMKO_ARTIFACTS ?? 'scripts/artifacts/multiselect-inspector',
)

type TextEl = {
  id: string
  type: string
  value: string
  bold?: boolean
  fontFamily: string
  fontSize: number
}

async function shot(page: Page, name: string): Promise<string> {
  const file = path.join(OUT_DIR, name)
  await page.screenshot({ path: file, fullPage: true })
  return file
}

async function signInAdmin(page: Page) {
  await page.addInitScript(() => localStorage.clear())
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

/** Text elements as persisted by the app (autosave debounce is 150 ms). */
async function textElements(page: Page): Promise<TextEl[]> {
  await page.waitForTimeout(350)
  return page.evaluate(() => {
    const raw = localStorage.getItem('ramko-track-working-doc-v1')
    if (!raw) return []
    const doc = JSON.parse(raw) as { elements: TextEl[] }
    return doc.elements.filter((e) => e.type === 'text')
  })
}

function fail(msg: string): never {
  throw new Error(msg)
}

/** Place the current selection so both words are visible on the label. */
async function setXY(page: Page, x: number, y: number) {
  const geo = page.locator('.edit-selected .geo-details')
  if (!(await geo.evaluate((el) => (el as HTMLDetailsElement).open))) {
    await geo.locator('summary').click()
  }
  await geo.locator('.field-stack', { hasText: 'X (mm)' }).locator('input').fill(String(x))
  await geo.locator('.field-stack', { hasText: 'Y (mm)' }).locator('input').fill(String(y))
}

async function main() {
  await mkdir(OUT_DIR, { recursive: true })
  const browser = await chromium.launch({ headless: true })
  const results: string[] = []

  try {
    const ctx = await browser.newContext({
      viewport: { width: 1600, height: 1000 },
    })
    const page = await ctx.newPage()
    await signInAdmin(page)

    const blank = page.getByRole('button', { name: /Blank 4×2|blank-4x2/i })
    if (await blank.count()) {
      await blank.first().click()
      await page.waitForTimeout(400)
    }

    const addText = page.locator('.layers-panel .add-row button', {
      hasText: /^Text$/,
    })
    const textArea = page.locator('[data-testid="text-value"]')

    // Two text objects with different content and bold state, stacked apart so
    // the canvas shows both.
    await addText.click()
    await textArea.fill('INPUT')
    await page.locator('.edit-selected .check', { hasText: 'Bold' })
      .locator('input')
      .check()
    await setXY(page, 8, 10)
    await addText.click()
    await textArea.fill('WORDS')
    await setXY(page, 8, 28)
    await page.waitForTimeout(300)

    let els = await textElements(page)
    if (els.length !== 2) fail(`expected 2 text elements, got ${els.length}`)
    const [a, b] = els
    if (a.value !== 'INPUT' || b.value !== 'WORDS')
      fail(`setup values wrong: ${JSON.stringify(els.map((e) => e.value))}`)
    if (!a.bold || b.bold)
      fail(`setup bold wrong: ${JSON.stringify(els.map((e) => e.bold))}`)
    results.push(await shot(page, '01-two-text-objects.png'))

    // Multi-select: click one layer row, Shift+click the other.
    const rows = page.locator('.layer-list .layer-item')
    await rows.nth(0).click()
    await rows.nth(1).click({ modifiers: ['Shift'] })
    await page.waitForTimeout(250)

    const header = await page.locator('.edit-kind').innerText()
    if (!/2 selected/i.test(header))
      fail(`inspector header did not report a multi-selection: ${header}`)
    if (!(await page.locator('.edit-multi-hint').count()))
      fail('missing "applies to all selected" hint')

    // Differing values ⇒ blank field with a Mixed placeholder, and the Bold
    // box is indeterminate rather than lying about one of the two.
    if ((await textArea.inputValue()) !== '')
      fail('Text field should be blank when the selection disagrees')
    const ph = await textArea.getAttribute('placeholder')
    if (!ph || !/mixed/i.test(ph)) fail(`expected a Mixed placeholder, got ${ph}`)
    const boldBox = page.locator('[data-testid="text-bold"]')
    if ((await boldBox.getAttribute('data-mixed')) !== 'true')
      fail('Bold checkbox should be indeterminate for a mixed selection')
    results.push(await shot(page, '02-both-selected-mixed.png'))

    // 1. Bold → both.
    await boldBox.click()
    els = await textElements(page)
    if (!els.every((e) => e.bold === true))
      fail(`Bold did not apply to all: ${JSON.stringify(els.map((e) => e.bold))}`)
    results.push(await shot(page, '03-bold-both.png'))

    // 2. Font → both.
    await page.locator('.edit-selected .font-picker-trigger').click()
    await page.waitForSelector('.font-picker-popup', { timeout: 5_000 })
    await page.locator('.font-picker-option', { hasText: 'Georgia' }).first().click()
    els = await textElements(page)
    const fonts = [...new Set(els.map((e) => e.fontFamily))]
    if (fonts.length !== 1 || !/georgia/i.test(fonts[0]!))
      fail(`Font did not apply to all: ${JSON.stringify(fonts)}`)
    results.push(await shot(page, '04-font-both.png'))

    // 3. Size → both.
    await page.locator('.edit-selected .field-stack', { hasText: 'Size (mm)' })
      .locator('input')
      .fill('7')
    els = await textElements(page)
    if (!els.every((e) => Math.abs(e.fontSize - 7) < 0.01))
      fail(`Size did not apply to all: ${JSON.stringify(els.map((e) => e.fontSize))}`)

    // 4. Text content → both.
    await textArea.fill('FOO')
    els = await textElements(page)
    if (!els.every((e) => e.value === 'FOO'))
      fail(`Text did not apply to all: ${JSON.stringify(els.map((e) => e.value))}`)
    results.push(await shot(page, '05-text-foo-both.png'))

    // Single selection must still edit only itself.
    await rows.nth(0).click()
    await textArea.fill('SOLO')
    els = await textElements(page)
    const solo = els.filter((e) => e.value === 'SOLO')
    if (solo.length !== 1)
      fail(`single-select edit leaked: ${JSON.stringify(els.map((e) => e.value))}`)
    results.push(await shot(page, '06-single-select-still-scoped.png'))

    // A multi-element write is ONE history step: re-select both, clear Bold on
    // the pair, and a single undo must bring both back.
    await rows.nth(0).click()
    await rows.nth(1).click({ modifiers: ['Shift'] })
    await page.waitForTimeout(200)
    await boldBox.click()
    els = await textElements(page)
    if (els.some((e) => e.bold))
      fail(`un-bold did not apply to all: ${JSON.stringify(els.map((e) => e.bold))}`)
    // Undo is ignored while a field has focus — click inert chrome first.
    await page.locator('.edit-selected h2').click()
    await page.keyboard.press('Meta+z')
    els = await textElements(page)
    if (!els.every((e) => e.bold === true))
      fail(
        `one undo should restore the whole multi-edit: ${JSON.stringify(els.map((e) => e.bold))}`,
      )
    results.push(await shot(page, '07-single-undo-restores-both.png'))

    const summary = [
      `Verified against ${BASE}`,
      `inspector header: ${header}`,
      'Bold → both bold',
      `Font → ${fonts[0]}`,
      'Size → both 7 mm',
      'Text → both "FOO"',
      'Single selection still edits one object',
      'One undo restores a whole multi-element edit',
      '',
      ...results.map((r) => `screenshot: ${r}`),
      '',
      'ALL PASS — multi-select inspector broadcasts to every selected object',
    ].join('\n')
    await writeFile(path.join(OUT_DIR, 'RESULTS.txt'), summary + '\n')

    console.log('PASS: multi-select inspector')
    console.log(summary)
  } finally {
    await browser.close()
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
