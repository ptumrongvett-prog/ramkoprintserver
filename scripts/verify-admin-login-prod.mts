/**
 * Playwright verification against live Firebase hosting.
 * Proves admin / 6254998 works for unknown prior hashes, clean slate,
 * matt / 626262, and Forgot-password restore.
 */
import { mkdir, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import path from 'node:path'
import { chromium, type Page } from 'playwright'

const PROD = 'https://a1-ramko-ai-agent.web.app'
const ADMIN_SEED = '6254998'
const OUT_DIR = path.resolve('scripts/artifacts/admin-login-verify')

function sha256Hex(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex')
}

async function shot(page: Page, name: string): Promise<string> {
  const file = path.join(OUT_DIR, name)
  await page.screenshot({ path: file, fullPage: true })
  return file
}

async function waitForLogin(page: Page) {
  await page.waitForSelector('.login-gate select, .login-card select', {
    timeout: 30_000,
  })
}

/** ensureSeedUsers is async — wait until the rotation stamp is written. */
async function waitForAdminRotation(page: Page) {
  await page.waitForFunction(
    () => {
      const v = Number(localStorage.getItem('ramko-track-admin-pw-rotation') || '0')
      return Number.isFinite(v) && v >= 2
    },
    null,
    { timeout: 15_000 },
  )
}

async function signIn(page: Page, user: string, password: string) {
  await page.selectOption('select', { label: user })
  await page.fill('input[type="password"]', password)
  await page.click('button.print-go-btn, button[type="submit"]')
}

async function assertSignedIn(page: Page) {
  await page.waitForFunction(
    () => !document.querySelector('.login-gate'),
    null,
    { timeout: 15_000 },
  )
  const err = await page.locator('.login-error').count()
  if (err > 0) {
    throw new Error(`Still on login with error: ${await page.locator('.login-error').innerText()}`)
  }
}

async function seedUnknownAdmin(page: Page) {
  const unknownHash = sha256Hex('john-arbitrary-unknown-pass-42')
  const mattHash = sha256Hex('626262')
  const peterHash = sha256Hex('7391')
  const pearHash = sha256Hex('8642')
  await page.addInitScript(
    ({ users, unknownHash: _h }) => {
      localStorage.clear()
      localStorage.setItem('ramko-track-lock-enabled', '1')
      localStorage.setItem('ramko-track-users-v3', JSON.stringify(users))
      // Intentionally omit ramko-track-admin-pw-rotation so rotation applies.
      void _h
    },
    {
      unknownHash,
      users: [
        {
          id: 'u_admin',
          name: 'admin',
          pinHash: unknownHash,
          role: 'admin',
          mustChangePin: false,
        },
        {
          id: 'u_matt',
          name: 'matt',
          pinHash: mattHash,
          role: 'designer',
          mustChangePin: false,
        },
        {
          id: 'u_peter',
          name: 'peter',
          pinHash: peterHash,
          role: 'designer',
          mustChangePin: true,
        },
        {
          id: 'u_pear',
          name: 'pear',
          pinHash: pearHash,
          role: 'designer',
          mustChangePin: true,
        },
      ],
    },
  )
}

async function main() {
  await mkdir(OUT_DIR, { recursive: true })
  const browser = await chromium.launch({ headless: true })
  const results: string[] = []

  try {
    // 1) Unknown prior admin hash → admin / 6254998
    {
      const ctx = await browser.newContext()
      const page = await ctx.newPage()
      await seedUnknownAdmin(page)
      await page.goto(PROD, { waitUntil: 'networkidle' })
      await waitForLogin(page)
      await waitForAdminRotation(page)
      const uiVersion = await page.evaluate(() =>
        document.documentElement.getAttribute('data-ui-version'),
      )
      if (uiVersion !== '10') {
        throw new Error(`Expected data-ui-version=10 after boot, got ${uiVersion}`)
      }
      results.push(await shot(page, '01-unknown-hash-login-screen.png'))
      await signIn(page, 'admin', ADMIN_SEED)
      await assertSignedIn(page)
      results.push(await shot(page, '02-unknown-hash-admin-signed-in.png'))
      const rotation = await page.evaluate(() =>
        localStorage.getItem('ramko-track-admin-pw-rotation'),
      )
      if (rotation !== '1') {
        throw new Error(`Expected rotation stamp 1, got ${rotation}`)
      }
      await ctx.close()
      console.log('PASS: unknown prior hash → admin / 6254998')
    }

    // 2) Clean slate
    {
      const ctx = await browser.newContext()
      const page = await ctx.newPage()
      await page.addInitScript(() => localStorage.clear())
      await page.goto(PROD, { waitUntil: 'networkidle' })
      await waitForLogin(page)
      await waitForAdminRotation(page)
      results.push(await shot(page, '03-clean-slate-login-screen.png'))
      await signIn(page, 'admin', ADMIN_SEED)
      await assertSignedIn(page)
      results.push(await shot(page, '04-clean-slate-admin-signed-in.png'))
      await ctx.close()
      console.log('PASS: clean slate → admin / 6254998')
    }

    // 3) matt / 626262 after unknown-hash rotation
    {
      const ctx = await browser.newContext()
      const page = await ctx.newPage()
      await seedUnknownAdmin(page)
      await page.goto(PROD, { waitUntil: 'networkidle' })
      await waitForLogin(page)
      await waitForAdminRotation(page)
      await signIn(page, 'matt', '626262')
      // matt may land on must-change if somehow flagged; seed has mustChangePin false
      await page.waitForFunction(
        () =>
          !document.querySelector('.login-gate') ||
          Boolean(document.querySelector('h1')?.textContent?.includes('Choose')),
        null,
        { timeout: 15_000 },
      )
      const onChoose = await page.locator('h1', { hasText: 'Choose your password' }).count()
      if (onChoose > 0) {
        throw new Error('matt unexpectedly asked to change password')
      }
      results.push(await shot(page, '05-matt-signed-in.png'))
      await ctx.close()
      console.log('PASS: matt / 626262')
    }

    // 4) Forgot password restore → admin / 6254998
    {
      const ctx = await browser.newContext()
      const page = await ctx.newPage()
      await seedUnknownAdmin(page)
      await page.goto(PROD, { waitUntil: 'networkidle' })
      await waitForLogin(page)
      await waitForAdminRotation(page)
      await page.getByRole('button', { name: /Forgot password/i }).click()
      await page.getByRole('button', { name: /Yes, restore defaults/i }).click()
      await page.waitForSelector('text=Default accounts restored', {
        timeout: 15_000,
      })
      results.push(await shot(page, '06-after-forgot-password-restore.png'))
      await signIn(page, 'admin', ADMIN_SEED)
      await assertSignedIn(page)
      results.push(await shot(page, '07-forgot-password-admin-signed-in.png'))
      await ctx.close()
      console.log('PASS: Forgot password restore → admin / 6254998')
    }

    await writeFile(
      path.join(OUT_DIR, 'RESULTS.txt'),
      [
        `Verified against ${PROD}`,
        `data-ui-version=10`,
        `admin seed=${ADMIN_SEED}`,
        '',
        ...results.map((r) => `screenshot: ${r}`),
        '',
        'ALL PASS',
      ].join('\n') + '\n',
    )
    console.log('\nScreenshots:')
    for (const r of results) console.log(r)
  } finally {
    await browser.close()
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
