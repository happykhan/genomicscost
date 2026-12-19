import { writeFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import XLSX from 'xlsx'
import { calculateCosts } from '../src/lib/calculations'
import { createDefaultProject } from '../src/lib/defaults'
import { parseGctWorkbook } from '../src/utils/importGct'

// Price and allocation changes only. Workbook formula caches are deliberately
// untouched: expected changes below are independent arithmetic, not stale cells.
const wb = XLSX.readFile('reference/fixtures/GCTv2_DEMO_COMPLETED.xlsx')
const sheets = wb.SheetNames.map(name => wb.Sheets[name])
type Edit = [number, string, number | string | null]
function observe(edits: Edit[] = []) {
  const copy = { ...wb, Sheets: { ...wb.Sheets } }
  for (const [i, cell, value] of edits) {
    const name = wb.SheetNames[i]
    const sheet = copy.Sheets[name] = { ...copy.Sheets[name] }
    if (value === null) delete sheet[cell]
    else sheet[cell] = { t: typeof value === 'string' ? 's' : 'n', v: value }
  }
  const p = { ...createDefaultProject(), ...parseGctWorkbook(copy) }
  return { p, c: calculateCosts(p) }
}
const { p, c } = observe()
const value = (i: number, address: string): number => sheets[i][address].v
const near = (a: number, b: number) => Math.abs(a - b) <= 1e-6 + 1e-10 * Math.abs(b)

it('checks source totals and separates establishment and annual gaps', () => {
  expect(near(0, 0.0000005)).toBe(true)
  expect(near(271272, 271272.01)).toBe(false)
  expect(near(NaN, 0)).toBe(false)
  expect(near(c.establishmentCost - value(8, 'C5'), -316968.838)).toBe(true)
  expect(near(c.potentialPurchases, value(8, 'C6'))).toBe(true)
  expect(near(c.total - value(8, 'D18'), -1770.54888)).toBe(true)
  expect(near(c.costPerSample, c.total / 800)).toBe(true)
  expect(near(Object.values(c.workflowBreakdown).reduce((a,b) => a+b), c.total)).toBe(true)
  if (process.env.WHO_OBSERVATIONS) {
    // Local intermediate only. Exclude random IDs and personal/project metadata.
    const { equipment, personnel, fixedConsumables, qms, facility, transport, bioinformatics } = p
    // Measure marginal contributions in the running implementation. These
    // observations are the comparison side, never the expected workbook values.
    const margins = {
      equipment: equipment.map(item => {
        const costs = calculateCosts({ ...p, equipment: [item] })
        const dep = calculateCosts({ ...p, equipment: [item], maintenancePct: 0 }).equipment
        return { Q: dep, R: costs.equipment - dep, S: costs.equipment, AA: costs.potentialPurchases }
      }),
      personnel: personnel.map(item => calculateCosts({ ...p, personnel: [item] }).personnel),
      fixedConsumables: fixedConsumables.map(item => calculateCosts({ ...p, fixedConsumables: [item] }).consumables),
      qms: qms.map(item => calculateCosts({ ...p, qms: [item] }).qms),
      transport: transport.map(item => calculateCosts({ ...p, transport: [item] }).transport),
      cloudItems: bioinformatics.cloudItems.map(item => calculateCosts({ ...p, bioinformatics: { ...bioinformatics, cloudItems: [item] } }).bioinformaticsCloud),
      inhouseItems: bioinformatics.inhouseItems.map(item => calculateCosts({ ...p, bioinformatics: { ...bioinformatics, inhouseItems: [item] } }).bioinformaticsInhouse),
    }
    writeFileSync(process.env.WHO_OBSERVATIONS, JSON.stringify({
      c, equipment, personnel, fixedConsumables, qms, facility, transport, bioinformatics, margins,
      cases: cases.map(([label, edits, component, referenceDelta, gap]) =>
        ({label, edits, component, referenceDelta, gap})),
    }))
  }
})

it('exposes six allocation differences even though both breakdowns balance', () => {
  const expected = [12723.440612, 2292.308862, 6569.927987, -3061.225263, -33816.361888, 13521.360812]
  Object.values(c.workflowBreakdown).forEach((amount, i) => {
    expect(amount - value(8, `D${21+i}`)).toBeCloseTo(expected[i], 5)
  })
})

// [label, mutations, app component, independently expected workbook change,
//  expected difference in changes (app minus workbook)]
type Scenario = [string, Edit[], 'equipment'|'adminCost'|'training'|'facility'|'transport'|'personnel'|'bioinformaticsCloud'|'bioinformaticsInhouse'|'qms'|'consumables', number, number]
const cases: Scenario[] = [
  ['zero price', [[3,'J5',0]], 'equipment', -27225, 0],
  ['missing price', [[3,'J5',null]], 'equipment', -27225, 0],
  ['fractional price', [[3,'J5',99000.25]], 'equipment', .25 * (.125 + .15), 0],
  ['age past lifetime, annual only', [[3,'M5',12]], 'equipment', 0, 0],
  ['life 4 years', [[3,'L5',4]], 'equipment', 12375, 0],
  ['zero life IFERROR versus ten-year fallback', [[3,'L5',0]], 'equipment', -12375, 9900],
  ['zero allocation', [[3,'P5',0]], 'equipment', -27225, 0],
  ['fractional allocation', [[3,'P5',.3333]], 'equipment', 27225*(.3333-1), 27225*(.33-.3333)],
  ['blank allocation', [[3,'P5',null]], 'equipment', -27225, 27225],
  ['zero owned quantity, purchase flagged', [[3,'I7',0]], 'equipment', -479.69625, 479.69625],
  ['zero overhead', [[4,'B41',0]], 'adminCost', -1800, -500],
  ['20% overhead', [[4,'B41',.2]], 'adminCost', 1800, 500],
  ['missing training', [[4,'E41',null]], 'training', -5000, 5000],
  ['explicit zero training', [[4,'E41',0]], 'training', -5000, 0],
  ['extra fixed purchase at workbook row 25', [[2,'H25','Audit'],[2,'I25',1],[2,'J25',100]], 'consumables', 100, -100],
  ['fractional salary share', [[4,'D5',.105]], 'personnel', 75, 75],
  ['additional monthly line', [[5,'B22','Audit'],[5,'C22',100]], 'facility', 240, -240],
  ['zero facility share', [[5,'G8',0]], 'facility', -6840, 0],
  ['transport 50%', [[5,'H25',.5]], 'transport', 350, 0],
  ['unnamed transport', [[5,'E25',null]], 'transport', 0, -150],
  ['zero cloud denominator', [[6,'E7',0]], 'bioinformaticsCloud', -156.25, 312.5],
  ['zero cloud numerator', [[6,'F7',0]], 'bioinformaticsCloud', -156.25, 0],
  ['last hardware line', [[6,'A68','Audit'],[6,'C68',100],[6,'D68',1],[6,'E68',1],[6,'G68',5]], 'bioinformaticsInhouse', 20, -20],
  ['zero quality share', [[7,'E8',0]], 'qms', -value(7,'F8'), 0],
  ['blank hardware use', [[6,'E43',null]], 'bioinformaticsInhouse', -1405.6, 1405.6],
  ['zero hardware life', [[6,'G43',0]], 'bioinformaticsInhouse', -1405.6, 1405.6],
  ['combined asset changes', [[3,'P5',.5],[3,'J5',40000],[3,'L5',5]], 'equipment', 7000-27225, 0],
]
it.each(cases)('%s: changed input reaches the expected financial component', (_, edits, key, delta, gap) => {
  const next = observe(edits)
  expect(near(next.c[key] - c[key] - delta, gap), `${key}: ${next.c[key]-c[key]-delta}`).toBe(true)
})

it('distinguishes replacement, ownership, maintenance and purchase need', () => {
  const changed = observe([[3,'M5',12],[3,'A5','Buy']])
  expect(near(changed.c.potentialPurchases - c.potentialPurchases, 0)).toBe(true)
  expect(near(changed.c.establishmentCost - c.establishmentCost, 99000)).toBe(true)
  expect(near(changed.c.equipment, c.equipment)).toBe(true)
  const skipped = observe([[3,'A5','Skip']])
  expect(skipped.p.equipment[0].status).toBe('have')
  const revised = calculateCosts({ ...p, maintenancePct: 0 })
  expect(near(c.equipment - revised.equipment, value(3,'Q106'))).toBe(true)
  expect(near(calculateCosts({ ...p, incidentalsPct: 0 }).total, c.total - 9864.33112)).toBe(true)
  expect(near(calculateCosts({ ...p, equipment: p.equipment.map(e => ({...e, status: 'skip'})) }).equipment, 0)).toBe(true)
  expect(near(calculateCosts({ ...p, equipment: p.equipment.map(e => ({...e, status: 'have'})) }).establishmentCost, 10584)).toBe(true)
  expect(near(calculateCosts({ ...p, equipment: p.equipment.map(e => ({...e, status: 'have'})) }).potentialPurchases, 0)).toBe(true)
})

it('tracks FX separately and detects the workbook double conversion in local C7', () => {
  const { p: local, c: result } = observe([[2,'O2',2]])
  expect(local.exchangeRate).toBe(2)
  expect(result.total).toBe(c.total)
  expect(sheets[9].C7.f).toContain('$D$14')
  expect(sheets[9].D14.f).toContain('O2')
  const localTotal = value(8,'D18') * 2
  const header = (value(8,'D18') + value(8,'D14')) * 2
  expect(header-localTotal).toBeCloseTo(6679.7, 6)
  expect(result.total * local.exchangeRate - localTotal).toBeCloseTo(-3541.09776, 6)
})
