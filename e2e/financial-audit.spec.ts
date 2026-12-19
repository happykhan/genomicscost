import { expect, test, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import XLSX from 'xlsx'

async function download(page: Page, name: RegExp) {
  const pending = page.waitForEvent('download')
  await page.getByRole('button', { name }).first().click()
  return readFile(await (await pending).path())
}

async function load(page: Page) {
  await page.goto('/')
  await page.locator('input[accept=".xlsx"]').setInputFiles('reference/fixtures/GCTv2_DEMO_COMPLETED.xlsx')
  await expect(page).toHaveURL('/wizard/1')
  await page.getByRole('button', { name: 'Save project' }).click()
  const original = JSON.parse((await download(page, /Download project file/)).toString())
  await page.reload()
  await page.goto('/')
  await page.getByRole('button', { name: /^Open:/ }).click()
  const loaded = JSON.parse((await download(page, /Download project file/)).toString())
  expect(loaded).toEqual({ ...original, savedAt: expect.any(Number) })
  return loaded
}

async function reimport(page: Page, project: unknown) {
  await page.goto('/')
  await page.locator('input[accept=".json"]').setInputFiles({
    name: 'test.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(project)),
  })
  await expect(page).toHaveURL('/wizard/1')
  await page.getByRole('button', { name: 'Save project' }).click()
  await page.getByRole('button', { name: /^8 / }).click()
  await expect(page).toHaveURL('/wizard/8')
}

test('WHO financial trace: stored project, JSON, results, CSV, Excel, print and comparison', async ({ page }) => {
  const data = await load(page)
  await reimport(page, data)
  const restored = JSON.parse((await download(page, /Download project file/)).toString())
  delete data.savedAt // Local checkpoint metadata is cleared on file import.
  expect(restored).toEqual({ ...data, name: `Copy of ${data.name}`, id: expect.any(String) })
  expect(restored.id).not.toBe(data.id)
  const summary = page.getByRole('row').filter({ hasText: 'Annual total cost' }).first()
  await expect(summary).toContainText('$269,502')
  const csv = (await download(page, /Export CSV/)).toString()
  expect(csv).toContain('TOTAL,269502,100,336.88')
  expect(csv).toContain('Establishment cost (one-off),21475')
  const workbook = XLSX.read(await download(page, /Export Excel/))
  const rows = XLSX.utils.sheet_to_json(workbook.Sheets.Summary, { header: 1 }) as unknown[][]
  expect(rows.find(r => r[0] === 'Annual total cost')).toEqual(['Annual total cost',269502,100,336.88])
  await page.emulateMedia({ media: 'print' })
  await expect(summary).toBeVisible()
  await expect(page.locator('.gx-only-print tr').filter({ hasText: '$2,300' }).first()).toBeVisible()
  const pdf = await page.pdf()
  expect(pdf.slice(0,4).toString()).toBe('%PDF')
  await page.emulateMedia({ media: 'screen' })
  await page.goto('/')
  await page.getByText(/Compare saved estimates/).click()
  const comparison = page.getByRole('region', { name: /Compare saved estimates/ })
  for (const amount of ['269,501.91', '336.88', '21,475.22']) {
    await expect(comparison.getByText(amount, { exact: true })).toHaveCount(2)
  }
})

test('known discrepancy: cloud zero share is preserved in summary but inflated in detail', async ({ page }) => {
  const data = await load(page)
  const cloud = data.bioinformatics.cloudItems[0]
  cloud.samplesThisScenario = 0
  cloud.name = 'Audit cloud'
  data.exchangeRate = 2
  data.currency = 'LOCAL'
  await reimport(page, data)
  await expect(page.getByRole('row').filter({ hasText: 'Annual total cost' }).first()).toContainText('538,691')
  const csv = (await download(page, /Export CSV/)).toString()
  expect(csv).toContain('Audit cloud,500,1,0,1600,250.00')
  const workbook = XLSX.read(await download(page, /Export Excel/))
  const rows = XLSX.utils.sheet_to_json(workbook.Sheets.Bioinformatics, { header: 1 }) as unknown[][]
  expect(rows.find(r => r[0] === 'Audit cloud')).toEqual(['Audit cloud',500,1,800,1600,250])
  expect(rows.find(r => r[0] === 'Total cloud')?.[1]).toBe(0)
  await page.emulateMedia({ media: 'print' })
  await expect(page.locator('.gx-only-print tr').filter({ hasText: 'Audit cloud' })).toContainText('$250')
})

test('known discrepancy: per-sample detail omits whole-unit rounding', async ({ page }) => {
  const data = await load(page)
  // Fixed volumes, illustrative unit price only. The core bills two units.
  data.consumables = [{ name: 'Audit item', unitCostUsd: 100, quantityPerSample: .0015, enabled: true }]
  await reimport(page, data)
  const csv = (await download(page, /Export CSV/)).toString()
  expect(csv).toContain('Audit item,0.0015,100.00,120.00')
  expect(csv).toContain('Consumables,48766,')
  const workbook = XLSX.read(await download(page, /Export Excel/))
  expect(workbook.Sheets.Consumables_C.D2.v).toBe(120)
  expect(workbook.Sheets.Consumables_C.D2.t).toBe('n')
  expect(csv).toContain('TOTAL,269716,100,337.14')
})
