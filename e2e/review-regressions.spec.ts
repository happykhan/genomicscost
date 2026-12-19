import { test, expect } from '@playwright/test'
import XLSX from 'xlsx'
import { readFile } from 'node:fs/promises'

test('invalid JSON structures preserve the draft; reimporting a checkpoint creates an independent copy', async ({ page }) => {
  await page.goto('/wizard/1')
  await page.getByLabel('Project name').fill('Original')
  await page.getByRole('button', { name: 'Save project' }).click()
  const saved = await page.evaluate(() => JSON.parse(localStorage['genomicscost-projects'])[0])
  await page.getByLabel('Project name').fill('Unsaved work')
  await page.getByRole('button', { name: /^8 / }).click()
  const input = page.locator('input[accept=".json"]')
  const upload = (data: unknown) => input.setInputFiles({
    name: 'project.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(data)),
  })
  await upload({ ...saved, personnel: null })
  await expect(page.getByText(/Could not read file/)).toBeVisible()
  await expect(page.getByText(/Draft stored in this tab/)).toBeVisible()
  expect(await page.evaluate(() => JSON.parse(sessionStorage['genomicscost-tab-draft']).name)).toBe('Unsaved work')
  page.once('dialog', dialog => dialog.accept())
  await upload(saved)
  await expect(page.getByLabel('Project name')).toHaveValue('Copy of Original')
  await page.getByRole('button', { name: 'Save project' }).click()
  const ids = await page.evaluate(() => JSON.parse(localStorage['genomicscost-projects']).map((p: { id: string }) => p.id))
  expect(new Set(ids).size).toBe(2)
})

test('CSV and Excel retain the recorded age even beyond equipment lifespan', async ({ page }) => {
  await page.goto('/wizard/1')
  await page.getByRole('button', { name: 'Save project' }).click()
  const saved = await page.evaluate(() => JSON.parse(localStorage['genomicscost-projects'])[0])
  Object.assign(saved.equipment[0], { name: 'Existing asset', ageYears: 14, lifespanYears: 10, status: 'have' })
  await page.goto('/')
  await page.locator('input[accept=".json"]').setInputFiles({
    name: 'project.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(saved)),
  })
  await page.getByRole('button', { name: /^8 / }).click()
  const csv = page.waitForEvent('download')
  await page.getByTestId('csv-btn').click()
  expect(await readFile(await (await csv).path(), 'utf8')).toMatch(/Existing asset,.*?,10,14,/)
  const excel = page.waitForEvent('download')
  await page.getByRole('button', { name: /Export Excel/i }).click()
  const wb = XLSX.read(await readFile(await (await excel).path()))
  expect(wb.Sheets.Equipment.G2.v).toBe(14)
})

test('mobile comparison is keyboard accessible with long translated names', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 })
  await page.goto('/fr')
  await page.getByRole('button', { name: /Démarrer/ }).click()
  await page.getByLabel('Nom du projet').fill('Évaluation'.repeat(12))
  await page.getByRole('button', { name: /Enregistrer/ }).first().click()
  await page.goto('/')
  await page.getByRole('button', { name: /^Dupliquer:/ }).click()
  await page.getByRole('button', { name: /Enregistrer/ }).first().click()
  await page.goto('/')
  await page.getByText(/Comparer les estimations/).click()
  const comparison = page.getByRole('region', { name: /Comparer les estimations/ })
  await comparison.focus()
  await expect(comparison).toBeFocused()
  await expect(comparison.locator('tbody tr')).toHaveCount(2)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360)
})

// Exercise the actual import and downloadable checkpoint, not a synthetic share URL.
test('WHO workbook import survives save, reload and JSON export', async ({ page }) => {
  await page.goto('/')
  await page.locator('input[type=file][accept=".xlsx"]').setInputFiles('reference/fixtures/GCTv2_DEMO_COMPLETED.xlsx')
  await expect(page).toHaveURL('/wizard/1')
  await expect(page.getByRole('note')).toContainText('annual workbook quantities')
  await expect(page.getByRole('button', { name: /Save/i, exact: true })).toBeVisible()
  await page.getByRole('button', { name: /Save/i, exact: true }).click()
  await page.reload()
  await page.goto('/')
  await page.getByRole('button', { name: /Open/i, exact: true }).click()
  const pending = page.waitForEvent('download')
  await page.getByRole('button', { name: /Download project/i }).click()
  const download = await pending
  const data = JSON.parse(await readFile((await download.path())!, 'utf8'))
  expect(data.pathogens.map((p: { samplesPerYear: number }) => p.samplesPerYear)).toEqual([500, 300])
  expect(data.sequencers[0].reagentKitPrice).toBe(1194)
  expect(data.sequencers[0].libPrepCostPerSample).toBeCloseTo(4153 / 96, 8)
  expect(data.facilityPctSequencing).toBe(20)
  expect(data.equipment[0].name).toBe('Illumina MiSeq')
  await page.getByRole('button', { name: /^8 / }).click()
  await expect(page).toHaveURL('/wizard/8')
  await expect(page.getByText(/instead of using Annex 3/)).toBeVisible()
  await expect(page.getByRole('status')).toContainText('Draft estimate')
  await expect(page.getByTestId('csv-btn')).toBeVisible()
  const csvPending = page.waitForEvent('download')
  await page.getByTestId('csv-btn').click()
  const csv = await csvPending
  expect(await readFile((await csv.path())!, 'utf8')).toContain('Salmonella')
  const excelPending = page.waitForEvent('download')
  await page.getByRole('button', { name: /Export Excel/i }).click()
  const excel = await excelPending
  const workbook = XLSX.read(await readFile((await excel.path())!))
  const equipmentRows = XLSX.utils.sheet_to_json(workbook.Sheets.Equipment, { header: 1 }) as unknown[][]
  const miseq = equipmentRows.find(row => row[0] === 'Illumina MiSeq')!
  expect(miseq[8]).toBe(12375)
  expect(miseq[9]).toBe(14850)
  expect(miseq[10]).toBe(27225)
  await page.evaluate(() => { window.print = () => { document.body.dataset.printCalled = 'yes' } })
  await page.getByTestId('print-btn').click()
  await expect(page.locator('body')).toHaveAttribute('data-print-called', 'yes')
})

test('direct result navigation keeps step numbers and flags unpriced inputs', async ({ page }) => {
  await page.goto('/wizard/8')
  await expect(page.getByRole('button', { name: /^1 / })).toBeVisible()
  await expect(page.getByRole('status')).toContainText('Draft estimate')
})
