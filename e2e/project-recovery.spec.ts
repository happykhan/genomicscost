import { test, expect, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'

const button = (page: Page, name: string) => page.getByRole('button', {
  name: ['Open', 'Duplicate', 'Remove'].includes(name) ? new RegExp(`^${name}: `) : name, exact: true,
}).first()
const nameField = (page: Page) => page.getByLabel('Project name', { exact: true })

async function start(page: Page) {
  await page.goto('/')
  await button(page, 'Start new estimate').click()
  await nameField(page).fill('Baseline')
}

async function blockWrites(page: Page) {
  await page.evaluate(() => {
    const write = Storage.prototype.setItem
    Storage.prototype.setItem = function (key, value) {
      if (key === 'genomicscost-projects') throw new DOMException('Blocked', 'SecurityError')
      write.call(this, key, value)
    }
  })
}

test('full storage keeps edits downloadable and Save can be retried', async ({ page }) => {
  await start(page)
  await page.evaluate(() => {
    for (let size = 1024 * 1024; size >= 1; size /= 2) {
      try {
        while (true) localStorage.setItem(`fill${localStorage.length}`, 'x'.repeat(size))
      } catch (error) {
        if (!(error instanceof DOMException && error.name === 'QuotaExceededError')) throw error
      }
    }
  })
  await button(page, 'Save project').click()
  const alert = page.getByRole('alert').filter({ hasText: 'Couldn’t save' })
  await expect(alert).toBeVisible()
  await expect(page.getByText('Project saved', { exact: true })).toHaveCount(0)
  await nameField(page).fill('Rescued')
  const download = page.waitForEvent('download')
  await alert.getByRole('button').click()
  expect(JSON.parse(await readFile(await (await download).path(), 'utf8')).name).toBe('Rescued')
  await page.evaluate(() => localStorage.clear())
  await button(page, 'Save project').click()
  await expect(alert).toHaveCount(0)
  await expect(page.getByText(/Last saved in this browser/)).toBeVisible()
})

test('cancelled and blocked removal preserve the saved estimate', async ({ page }) => {
  await start(page)
  await button(page, 'Save project').click()
  await page.goto('/')
  page.once('dialog', d => d.dismiss())
  await button(page, 'Remove').click()
  await expect(button(page, 'Open')).toBeVisible()
  await blockWrites(page)
  page.once('dialog', d => d.accept())
  await button(page, 'Remove').click()
  await expect(page.getByText(/Couldn’t remove/)).toBeVisible()
  await button(page, 'Open').click()
  await expect(nameField(page)).toHaveValue('Baseline')
})

test('reload recovers tab edits while preserving the saved checkpoint', async ({ page }) => {
  await start(page)
  await button(page, 'Save project').click()
  await nameField(page).fill('Revised')
  await expect(page.getByText(/Draft stored in this tab/)).toBeVisible()
  page.on('dialog', d => d.accept())
  await page.reload()
  await expect(nameField(page)).toHaveValue('Revised')
  await page.goto('/')
  await expect(page.getByText('Resume draft: Revised')).toBeVisible()
  await button(page, 'Open').click()
  await expect(nameField(page)).toHaveValue('Baseline')
  expect(await page.evaluate(() => sessionStorage.getItem('genomicscost-tab-draft'))).toBeNull()
})

test('duplicate creates an independent saved scenario for comparison', async ({ page }) => {
  await start(page)
  await button(page, 'Save project').click()
  await page.goto('/')
  await button(page, 'Duplicate').click()
  await expect(nameField(page)).toHaveValue('Copy of Baseline')
  await button(page, 'Save project').click()
  await page.goto('/')
  await page.getByText('Compare saved estimates (USD)').click()
  await expect(page.locator('tbody tr')).toHaveCount(2)
  await expect(page.locator('tbody')).toContainText('Copy of Baseline')
  const rows = page.locator('tbody tr')
  expect(await rows.first().locator('td').allTextContents()).toEqual(await rows.last().locator('td').allTextContents())
  page.once('dialog', d => d.accept())
  await button(page, 'Remove').click()
  await expect(page.getByText('Compare saved estimates (USD)')).toHaveCount(0)
  await page.reload()
  await expect(page.getByText('Baseline', { exact: true })).toBeVisible()
})

test('unavailable session storage keeps edits in memory and protects against replacement', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'sessionStorage', { get() { throw new DOMException('Blocked', 'SecurityError') } })
  })
  await start(page)
  await page.getByRole('link', { name: /Genomics Costing Tool/ }).first().click()
  page.once('dialog', dialog => dialog.dismiss())
  await button(page, 'Start new estimate').click()
  await page.getByText('Resume draft: Baseline').click()
  await expect(nameField(page)).toHaveValue('Baseline')
  await expect(page.getByText('Unsaved changes')).toBeVisible()
  await button(page, 'Save project').click()
  await expect(page.getByText(/Last saved in this browser/)).toBeVisible()
})

test('a stale tab retains other saves and an unreadable archive is never overwritten', async ({ page, context }) => {
  await start(page)
  const other = await context.newPage()
  await start(other)
  await nameField(other).fill('Another project')
  await button(other, 'Save project').click()
  await button(page, 'Save project').click()
  await page.goto('/')
  await expect(page.getByText('Another project', { exact: true }).filter({ visible: true })).toBeVisible()
  await button(page, 'Open').click()
  await page.evaluate(() => localStorage.setItem('genomicscost-projects', 'broken'))
  await button(page, 'Save project').click()
  await expect(page.getByRole('alert').filter({ hasText: 'Couldn’t save' })).toBeVisible()
  expect(await page.evaluate(() => localStorage.getItem('genomicscost-projects'))).toBe('broken')
})

test('results save reports blocked storage without losing results', async ({ page }) => {
  await page.goto('/wizard/8')
  await blockWrites(page)
  await button(page, 'Save project').click()
  await expect(page.getByRole('alert').filter({ hasText: 'Couldn’t save' })).toBeVisible()
  await page.getByText('How are costs calculated?').click()
  await expect(page.getByText(/Equipment age is for reference/)).toBeVisible()
})

test('wizard provides checkpoints throughout and supports equipment and consumables feedback', async ({ page }) => {
  await start(page)
  for (let step = 1; step <= 8; step++) {
    await expect(button(page, 'Save project')).toBeVisible()
    await expect(button(page, 'Download project file')).toBeVisible()
    if (step === 2) {
      await button(page, 'ONT').click()
      const kit = page.getByLabel('Reagent kit', { exact: true })
      const option = kit.locator('option').filter({ hasText: /MinION or GridION/i }).first()
      await kit.selectOption(await option.getAttribute('value') as string)
      await page.getByLabel('Average read length (bp)').fill('5000')
      const price = page.getByLabel('Barcode pack cost (USD)')
      await price.fill('0')
      await price.blur()
      await price.click()
      await page.keyboard.type('4')
      await expect(price).toHaveValue('4')
    }
    if (step === 3) {
      await expect(page.getByText(/Items purchased in fixed annual quantities/)).toBeVisible()
      await expect(page.getByText(/Items consumed in proportion/)).toBeVisible()
    }
    if (step === 4) {
      const instrument = page.locator('select').filter({ has: page.locator('option[value="ONT MinION Mk1B"]') }).first()
      await expect(instrument).toHaveValue('ONT MinION Mk1B')
      await instrument.selectOption('ONT GridION (Project Pack)')
      await expect(instrument).toHaveValue('ONT GridION (Project Pack)')
      const row = page.locator('tr').filter({ has: page.locator('input[title="PCR workstation"]') })
      await row.getByRole('button', { name: 'Have' }).click()
      await row.getByRole('spinbutton').first().fill('1')
      await expect(row.getByText(/You may need 2 units/)).toBeVisible()
    }
    if (step < 8) await button(page, 'Next →').click()
  }
})
