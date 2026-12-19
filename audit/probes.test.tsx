import { readFileSync, writeFileSync } from 'node:fs'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { expect, it, vi } from 'vitest'
import XLSX from 'xlsx'
import Step8 from '../src/pages/wizard/Step8'
import type { Project, CostBreakdown } from '../src/types'
import { calculateCosts, WORKFLOW_STEPS } from '../src/lib/calculations'
import { getEffectiveCatalogue } from '../src/lib/catalogue'
import { createDefaultProject } from '../src/lib/defaults'
import { parseGctWorkbook } from '../src/utils/importGct'

// No replacement calculation code. Capture the numeric arguments immediately
// before the production presentation layer rounds them for display.
const state = vi.hoisted(() => ({
  project: {} as Project, costs: {} as CostBreakdown, amounts: [] as number[],
}))
vi.mock('../src/store/ProjectContext', () => ({useProject: () => state}))
vi.mock('../src/lib/format', async importOriginal => {
  const real = await importOriginal<typeof import('../src/lib/format')>()
  return {...real, fmtCurrency: (n: number, digits?: number) => {
    state.amounts.push(n)
    return real.fmtCurrency(n,digits)
  }}
})
vi.mock('../src/components/ThroughputCurve', () => ({default: () => null}))
vi.mock('../src/components/DonutChart', () => ({default: () => null}))
vi.mock('../src/components/BreakevenChart', () => ({default: () => null}))
vi.mock('../src/components/SequencerCompare', () => ({default: () => null}))

type Edit = [number, string, string | number | null]
const wb = XLSX.readFile('reference/fixtures/GCTv2_DEMO_COMPLETED.xlsx')
function project(edits: Edit[]) {
  const sheets = wb.SheetNames.map(name => ({...wb.Sheets[name]}))
  for (const [i, key, value] of edits) {
    if (value === null) delete sheets[i][key]
    else sheets[i][key] = {v:value,t: typeof value === 'number' ? 'n' : 's'}
  }
  const Sheets = Object.fromEntries(wb.SheetNames.map((name,i) => [name,sheets[i]]))
  return {p:{...createDefaultProject(), ...parseGctWorkbook({...wb,Sheets})}, sheets}
}

function render(p: Project, c: CostBreakdown) {
  state.project = p
  state.costs = c
  state.amounts = []
  renderToStaticMarkup(<MemoryRouter><Step8 /></MemoryRouter>)
  return state.amounts
}

function fx(p: Project, c: CostBreakdown) {
  const amounts = render(p,c)
  const take = () => {
    const next = amounts.shift()
    if (!Number.isFinite(next)) throw Error('Missing Step 8 output')
    return next!
  }
  const result: Record<string,number> = {C18:take()}
  const components = ['sequencingReagents','libraryPrep','consumables','incidentals','equipment',
    'personnel','training','adminCost','facility','transport','bioinformatics','qms'] as const
  for (const field of components) {
    if (c[field]>0) result[field] = take()
    if (field==='bioinformatics' && c.bioinformaticsCloud>0 && c.bioinformaticsInhouse>0) {
      result.cloud = take()
      result.hardware = take()
    }
  }
  result.D18 = take()
  result.C7 = result.D18
  for(let i=21;i<=27;i++) {
    result[`D${i}`] = take()
    take() // USD per sample
    result[`C${i}`] = take()
  }
  if (c.total>0) { take(); take() } // two USD chart captions
  c.perPathogenBreakdown.forEach(()=>take())
  if (c.establishmentCost > 0) result.C5 = take()
  return result
}

function trace(edits: Edit[]) {
  const {p,sheets} = project(edits)
  const c = calculateCosts(p)
  const output: Record<string,[number|string,string]> = {}
  function put(sheet:number, key:string, x:number|string, how:string) {
    if(typeof x==='number' && !Number.isFinite(x)) throw Error(`${sheet}:${key}`)
    output[`${sheet}:${key}`]=[x,how]
  }
  const local = p.exchangeRate!==1
  if(local) {
    const report = fx(p,c)
    for(const k of ['C5','C7','C18','D18',...Array.from({length:7},(_,j)=>[`C${21+j}`,`D${21+j}`]).flat()])
      put(9,k,report[k],'Step8 raw local display')
    for(const [key, fields] of Object.entries({
      D12:['sequencingReagents','libraryPrep','consumables','incidentals'],
      D13:['equipment'],D14:['bioinformatics'],D15:['personnel','training','adminCost'],
      D16:['facility','transport'],D17:['qms'],
    })) put(9,key,fields.reduce((sum,f)=>sum+(report[f]??0),0), fields.length===1?'Step8 raw category':'sum of Step8 local categories')
    for(let r=12;r<=17;r++) put(9,'C'+r,Number(output['9:D'+r][0])/p.pathogens.reduce((n,a)=>n+a.samplesPerYear,0),'derived: local category / imported volume')
    put(9,'C6',c.potentialPurchases*p.exchangeRate,'derived: USD shortfall × imported rate; no local display')
    for(const [j,step] of WORKFLOW_STEPS.entries()){
      expect(report['D'+(21+j)]).toBeCloseTo(c.workflowBreakdown[step]*p.exchangeRate,6)
    }
    expect(report.D18).toBeCloseTo(c.total*p.exchangeRate,6)
  }
  const empty:Project = {...p, equipment:[], personnel:[], facility:[], transport:[], qms:[],
    consumables:[], fixedConsumables:[], adminCostPct:0, trainingGroupCostUsd:0, incidentalsPct:0,
    bioinformatics:{...p.bioinformatics,cloudItems:[],inhouseItems:[]},
    sequencers:p.sequencers.map(s=>({...s,reagentKitPrice:0,libPrepCostPerSample:0,barcodePackCostUsd:0}))}
  const isolated = (patch:Partial<Project>)=>calculateCosts({...empty,...patch})
  const lineFX = (sheet:number, key:string, cost:CostBreakdown, component:string) => {
    if (!local) return
    const report=fx(empty,cost)
    if (component in report) put(sheet,key,report[component],`Step8 isolated ${component}`)
  }
  // Bind duplicate labels by source order, never by the first matching name.
  function rows(i:number, col:string, first:number,last:number) {
    return Array.from({length:last-first+1},(_,j)=>first+j)
      .filter(r=>String(sheets[i][col+r]?.v??'').trim())
  }
  function split(i:number,r:number,key:string,line:CostBreakdown) {
    const flag=['B','C','D','E','F'].findIndex(col=>sheets[i][col+r]?.v==='Yes')
    if(flag>=0) put(i,key+r,line.workflowBreakdown[WORKFLOW_STEPS[flag]],'isolated share for first flagged workflow')
  }
  const eqRows=rows(3,'G',5,99)
  expect(eqRows).toHaveLength(p.equipment.length)
  p.equipment.forEach((item,j)=>{
    const r=eqRows[j]
    expect(item.name.trim()).toBe(String(sheets[3]['G'+r].v).trim())
    const line=isolated({equipment:[item]})
    const buy=isolated({equipment:[{...item,status:'buy'}]})
    const gross=isolated({equipment:[{...item,pctSequencing:100}]})
    const dep=isolated({equipment:[{...item,pctSequencing:100}],maintenancePct:0})
    const allocated=isolated({equipment:[item],maintenancePct:0})
    put(3,'K'+r,buy.establishmentCost,'buy-only capital probe')
    put(3,'N'+r,dep.equipment,'full-use depreciation probe')
    put(3,'O'+r,gross.equipment-dep.equipment,'maintenance toggle at full use')
    put(3,'Q'+r,allocated.equipment,'isolated allocated depreciation')
    put(3,'R'+r,line.equipment-allocated.equipment,'allocated maintenance toggle')
    put(3,'S'+r,line.equipment,'isolated annual equipment')
    split(3,r,'T',line)
    lineFX(3,'V'+r,line,'equipment')
    if(r<=43) {
      put(3,'A'+r,item.status==='buy'?'Buy':'','imported buy flag')
      put(3,'AA'+r,line.potentialPurchases,'isolated shortfall')
      if(item.unitCostUsd>0) put(3,'AB'+r,line.potentialPurchases/item.unitCostUsd,'shortfall divided by imported price')
    }
  })
  const annualDep=calculateCosts({...p,maintenancePct:0}).equipment
  put(3,'Q103',isolated({equipment:p.equipment}).establishmentCost,'app purchase outlay vs recommended capital')
  put(3,'Q105',annualDep,'maintenance off')
  put(3,'Q106',c.equipment-annualDep,'maintenance toggle')
  const fixedRows=[...rows(2,'H',29,106),...rows(2,'H',7,14),...rows(2,'H',17,24)]
  expect(fixedRows).toHaveLength(p.fixedConsumables.length)
  const purchases = [0,0]
  p.fixedConsumables.forEach((item,j)=>{
    const r=fixedRows[j]
    expect(item.name.trim()).toBe(String(sheets[2]['H'+r].v).trim())
    const line=isolated({fixedConsumables:[item]})
    put(2,'J'+r,item.unitCostUsd,'imported price')
    put(2,'K'+r,line.consumables,'isolated fixed charge')
    split(2,r,'L',line)
    lineFX(2,'O'+r,line,'consumables')
    if (r<25) purchases[Number(r>14)]+=line.consumables
  })
  const common=p.fixedConsumables.filter((_,j)=>fixedRows[j]>=29)
  put(2,'I111',isolated({fixedConsumables:common}).consumables,'isolated common fixed charges')
  const commonCosts=isolated({fixedConsumables:common})
  const primary = c.perSequencerReagents
  primary.forEach((seq,j)=>{
    const r=5+j*10, col=j?'K':'J'
    const base=seq.reagents+seq.libraryPrep
    const perSlot=isolated({sequencers:[p.sequencers[j]]})
    put(2,'J'+r,p.sequencers[j].reagentKitPrice,'imported purchase price')
    const config=p.sequencers[j]
    const size=config.libPrepKitName==='Other library preparation kit'?config.customLibPrepBarcodesPerPack:
      getEffectiveCatalogue().library_prep_kits.find(a=>a.name===config.libPrepKitName)?.pack_size
    if(size) put(2,'J'+(r+1),(config.libPrepCostPerSample??0)*size,'derived: reverse imported price per unit using catalogue pack size')
    for(const [offset,component] of [[0,'sequencingReagents'],[1,'libraryPrep']] as const){
      const line=isolated({sequencers:[{...p.sequencers[j],...(offset?{reagentKitPrice:0}:{libPrepCostPerSample:0})}]})
      split(2,r+offset,'L',line)
      lineFX(2,'O'+(r+offset),line,component)
      put(2,'K'+(r+offset),line[component],'isolated primary annual charge')
      if(local && !line[component]) put(2,'O'+(r+offset),fx(empty,line).D18,'Step8 isolated zero total')
    }
    put(2,col+'110',base+purchases[j],'regroup imported supplements')
    put(2,col+'111',commonCosts.perPathogenBreakdown[j].consumables,'app subgroup share of common fixed costs')
    put(2,col+'112',c.perPathogenBreakdown[j].incidentals,'app subgroup incidental allocation')
    const subgroup=c.perPathogenBreakdown[j]
    const annex=j?'L':'K'
    put(12,annex+'146',subgroup.incidentals,'subgroup incidentals vs itemized Annex subtotal')
    put(12,annex+'147',subgroup.incidentals/subgroup.samples,'derived: subgroup incidentals / imported subgroup volume')
    const supply=base+subgroup.consumables+subgroup.incidentals
    put(2,col+'115',supply,'derived: native subgroup supplies including shared supplements')
    put(2,col+'116',supply/subgroup.samples,'derived: subgroup supplies / imported subgroup volume')
    put(8,'D'+(10+j),base,'native instrument subtotal without supplements')
    put(8,'C'+(10+j),perSlot.costPerSample,'isolated instrument per assigned sample')
    if(local) {
      const report=fx(empty,perSlot)
      put(9,'C'+(10+j),report.C18,'isolated instrument local cost/sample')
      put(9,'D'+(10+j),report.D18,'isolated instrument local total')
    }
  })
  put(2,'I110',c.sequencingReagents+c.libraryPrep+purchases[0]+purchases[1],'regroup imported supplements')
  for(const [i,col,first,last,items] of [
    [4,'B',5,36,p.personnel],[5,'E',25,43,p.transport],[6,'A',7,21,p.bioinformatics.cloudItems],
    [6,'A',28,67,p.bioinformatics.inhouseItems],[7,'B',5,20,p.qms],
  ] as const) {
    const indices=rows(i,col,first,last)
    expect(indices.length).toBe(items.length)
    for(const [j,r] of indices.entries()) {
      if(i===4) {
        const line=isolated({personnel:[p.personnel[j]]})
        put(i,'E'+r,line.personnel,'isolated salary')
        put(i,'F'+r,line.costPerSample,'isolated salary per sample')
        lineFX(i,'I'+r,line,'personnel')
      } else if(i===5) {
        const item=p.transport[j]
        put(i,'I'+r,isolated({transport:[item]}).costPerSample,'isolated freight per sample')
        lineFX(i,'K'+r,isolated({transport:[{...item,pctSequencing:100}]}),'transport')
      } else if(i===7) {
        const line=isolated({qms:[p.qms[j]]})
        put(i,'F'+r,line.qms,'isolated quality cost')
        put(i,'G'+r,line.costPerSample,'isolated quality cost per sample')
        lineFX(i,'K'+r,line,'qms')
      } else if(first===7) {
        const line=isolated({bioinformatics:{...empty.bioinformatics,cloudItems:[p.bioinformatics.cloudItems[j]]}})
        put(i,'G'+r,line.bioinformaticsCloud,'isolated cloud')
        lineFX(i,'K'+r,line,'bioinformatics')
      } else {
        const line=isolated({bioinformatics:{...empty.bioinformatics,inhouseItems:[p.bioinformatics.inhouseItems[j]]}})
        put(i,'F'+r,line.establishmentCost,'isolated hardware capital')
        put(i,'I'+r,line.bioinformaticsInhouse,'isolated hardware depreciation')
        lineFX(i,'K'+r,line,'C5')
      }
    }
  }
  const cloud=isolated({bioinformatics:{...p.bioinformatics,inhouseItems:[]}})
  const hw=isolated({bioinformatics:{...p.bioinformatics,cloudItems:[]}})
  for(const k of ['G24','B76']) put(6,k,cloud.costPerSample,'isolated cloud per sample')
  for(const k of ['F71','B81']) put(6,k,hw.costPerSample,'isolated hardware per sample')
  for(const k of ['F70','B79','B83']) put(6,k,hw.establishmentCost,'hardware outlay, cloud excluded')
  put(6,'B85',isolated({bioinformatics:p.bioinformatics}).costPerSample,'combined IT per sample')
  const facility=isolated({facility:p.facility})
  if(local) put(5,'K7',fx({...empty,facilityPctSequencing:100},isolated({facility:p.facility,facilityPctSequencing:100})).D18/12,'derived: full-use local facility charge / 12')
  lineFX(5,'K9',facility,'facility')
  lineFX(5,'K10',facility,'C18')
  lineFX(5,'K45',isolated({transport:p.transport}),'transport')
  return output
}

it('captures both non-unit Step 8 rates before display rounding',()=>{
  for(const rate of [2,143.5]){
    const {p}=project([[2,'O2',rate]])
    const c=calculateCosts(p)
    const raw=fx(p,c)
    expect(raw.D18).toBeCloseTo(c.total*rate,6)
    expect(raw.C5).toBeCloseTo(c.establishmentCost*rate,6)
    expect(raw.C18).toBeCloseTo(c.costPerSample*rate,6)
    expect(raw.D27).toBeCloseTo(raw.D18,6)
  }
})

if(process.env.WHO_PROBES) it('observes recalculated workbook copies and populated rows',()=>{
  const path=process.env.WHO_PROBES!
  const input:Record<string,Edit[]>=JSON.parse(readFileSync(path,'utf8'))
  const result=Object.fromEntries(Object.entries(input).map(([name,edits])=>{
    const {p}=project(edits)
    return [name,{costs:calculateCosts(p),lines:name.startsWith('trace-')?trace(edits):{}}]
  }))
  writeFileSync(path+'.out',JSON.stringify(result))
},90000)
