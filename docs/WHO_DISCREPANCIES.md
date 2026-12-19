# Financial findings and remediation order

Amounts are USD, app minus workbook, unless labelled otherwise. P0 blocks
spreadsheet-equivalence claims; P1 requires correction or an explicit
limitation before financial reliance; P2 is follow-up. Cases below are
independent. Avoid adding a subtotal, its parent and its per-sample expression.
Reproduction commands are in [validation](WHO_VALIDATION_REPORT.md).
Tests pin current differences so a change requires checking the expected
result again. Numbers headed “stress” are constructed cases, not forecasts.

## D01 · P0 · Incidentals policy · high confidence

`Reagents and consumables!I110:I112` contains 98,494 + 42,425.016 + 12,134.88.
The last value comes from `Annex3_Reagents and Consumables!K146:L146`
(7,182.29 + 4,952.59). The app's `[63282, 29071, 48566.016]` sums to the
same 140,919.016 before incidentals. `calculateCosts` applies 7%, producing
9,864.33112, **−2,270.54888**. The manual's 7% guidance and the existing
acceptance test support the app convention. The workbook uses item sums.
Decide which policy governs and label it explicitly; a constant adjustment
would fail on other inputs. Reproduce with the matrix and
`src/utils/importGct.real.test.ts`. Setting app incidentals to zero removes
9,864.33112 without changing the workbook.

## D02 · P0 · Administrative base · high confidence

`Personnel and training!C41` multiplies 18,000 of attributed salaries by
10% to give 1,800. The app also applies the rate to 5,000 training, giving
2,300. **+500** reaches E45, Results D15 and both annual totals. The
code comment calling this workbook behaviour is misleading. At 20% the
gap is +1,000; at zero it vanishes. Reproduce with the overhead tests in
`audit/financial.test.ts`. Obtain approval for the base; then change tests
and calculation together if required. D01 and D02 account for the annual
difference with no residual in this example.

## D03 · P0 · Capital, replacement and ownership · high confidence

`Results - USD!C5` uses recommended equipment quantities
(`Equipment!Q103`, 327,703.812) plus hybrid bioinformatics B83
(10,584 hardware + 156.25 cloud). The app uses quantities marked for
purchase (10,891.224) plus allocated hardware (10,584): **−316,968.838**.
The equipment definition contributes −316,812.588, cloud −156.25.
The workbook includes an annual cloud amount in establishment; resolve
whether this is appropriate. Keep initial establishment, incremental cash
outlay and shortfall as separate labels. This difference is outside annual cost.

`Equipment!A5:A43` flags purchase needs based on AA/AB, not ownership.
The importer treats positive quantities with a blank flag as owned and
`Buy` as purchase of the recorded quantity. With I7=0 and Buy, the importer
substitutes one, adding **479.69625 annual** at the existing price and share.
Positive quantities with an explicit synthetic Skip are reclassified as owned.
An explicit app Skip does remove the charge. Test both paths independently.

Q104 and app potential purchases agree at 10,790.172 only on this example.
Moving the first asset past its life (M5=12, A5=Buy in the synthetic copy)
adds **99,000** to workbook replacement need under AA5, while app shortfall
remains unchanged and app establishment increases by 99,000. The app checks
only buy rows below catalogue recommendation. Changing all statuses to owned
eliminates its shortfall and leaves 10,584 establishment. Age has zero effect
on annual straight-line depreciation in both models. Reproduce with the
ownership, age and quantity tests. Preserve recorded quantities and import
purchase recommendations separately before interpreting this as a budget.

## D04 · P1 · Workflow allocation · high confidence

`Results - USD!D21:D26` splits equipment and supply rows by checked columns,
then shares the other overheads. The app pools all annual equipment equally,
allocates supplies by checked workflow (equal fallback), and sends primary
purchase categories directly to their assigned steps. Shared-cost treatment
is documented in PR 15. Rows also inherit D01 and D02. The sums reconcile
within each implementation. Equal grand totals would still not imply equal
allocations. See the six-delta Vitest case and independent SUMIF reconstruction.

| USD row | Workbook | App | Difference |
|---|---:|---:|---:|
| D21 | 21,414.05 | 34,137.49 | +12,723.44 |
| D22 | 24,701.04 | 26,993.34 | +2,292.31 |
| D23 | 33,105.56 | 39,675.48 | +6,569.93 |
| D24 | 62,014.19 | 58,952.96 | −3,061.23 |
| D25 | 119,345.30 | 85,528.94 | −33,816.36 |
| D26 | 10,692.33 | 24,213.69 | +13,521.36 |

Preserve source equipment allocation fields or explicitly qualify this view
as an alternative split. The ledger uses full precision before display.

## D05 · P1 · Defaults, blanks and percentage precision

Stress cases below use a fresh in-memory workbook object per test. The
comparison is to direct financial arithmetic on the changed inputs. Excel
validation may restrict entry of some stress values. Formula replacements
simulate imports with different cached prices. Reproduce each case by label
in `audit/financial.test.ts`. High confidence in importer behaviour; actual
frequency in users' workbooks is unknown.

| Changed input | Component gap | Cause or action |
|---|---:|---|
| Equipment L5=0 | +9,900 | Workbook IFERROR zero depreciation; importer substitutes ten years |
| Equipment P5 blank | +27,225 | Missing share becomes 100% |
| Equipment P5=0.3333 | −89.8425 | 33.33% rounded to 33% |
| Personnel D5=0.105 | +75 salary | 10.5% rounded to 11%; overhead compounds this |
| Personnel E41 blank | +5,000 training | Import default; +500 additional app overhead vs explicit zero |
| Bioinformatics E7=0 | +312.50 | Workbook IFERROR zero; app falls back to 800 denominator |
| Bioinformatics E43 blank | +1,405.60 | Empty share defaults to full use |
| Bioinformatics G43=0 | +1,405.60 | Zero life defaults to five years |

Preserve input precision. Validate missing and zero values separately and
surface required decisions instead of silently filling financial amounts.
Explicit zero prices, training, facility share, equipment share and quality
share have controls. Only the component shown is isolated in each test.

## D06 · P1 · Import range and classification gaps

The app puts **6,141** of supplementary purchases in fixed consumables.
Workbook D10 includes 98,494 while the first app instrument subtotal is
92,353. The offset is in consumables, with zero net change before incidentals.
The second instrument subtotal is zero. Do not compare the first subtotals
without that reclassification. Matrix K5:K26 preserves the underlying lines.

In the stress suite, add one priced record to each editable range:

| Workbook record | Lost amount | Evidence |
|---|---:|---|
| Reagents rows 25 and 26 individually, quantity 1, price 100 | 100 each before incidentals | J110 and K110 include K25 and K26 respectively. The import loop ends at row 24 |
| Facility rows 22 through 32 individually, labelled, 100/month | 240 annual each | G7 sums to C32; importer stops at row 21; demo allocation is 20% |
| Bioinformatics A68 labelled, C68=100, D68=1, E68=1, G68=5 | 20 annual | I70 includes I68; importer ends at row 67 |
| Transport E25 cleared, G25 and H25 retained | 150 annual | Workbook SUMPRODUCT includes the record, importer requires label |

High confidence for tested slots. Align import boundaries with source sums,
warn on unlabelled costs and separately test the remaining custom rows.
The workbook script checks all formula addresses; custom slots with no
observed app counterpart remain unpaired.

## D07 · P1 · Financial reports disagree with their summaries

Chrome reproduction: `e2e/financial-audit.spec.ts`. High confidence.

- Set cloud scenario attribution to zero in the demo JSON. The summary
  correctly reports zero cloud expenditure. CSV, XLSX and the print detail
  use a truthiness fallback, billing **250** on that line. XLSX replaces
  the zero numerator with 800. CSV retains the zero beside the wrong amount.
- A synthetic financial line at 100/unit and a fixed 1.2-unit annual demand
  contributes 200 under core whole-unit rounding. CSV and Excel detail show
  120, **−80**. There is no equivalent editable per-sample line in this workbook
  comparison. The defect is internal consistency. Use the same financial
  breakdown and denominator in the core and each report.
- Annual CSV/XLSX summary rounds to 269,502; per-sample export is 336.88.
  The UI shows whole dollars for some values, while comparison retains cents.
  These are display differences. Export raw precision or label rounding;
  summing rounded detail need not recover the total.

## D08 · P1 · Local currency and workbook error cells

`Results - local currency!C7` includes already converted D14 and multiplies
the entire sum by O2 again. At rate 2 this adds **6,679.70 local** relative to
the correctly converted D18 (542,544.9195). This is a potential spreadsheet
defect derived from formula text and tested independently. The app's annual
total converts once to 539,003.82174, **−3,541.09776** versus local D18 from
D01/D02. The base workbook rate is blank, suppressing the difference. Positive
rate import sets currency code LOCAL for review. Test other rates in native
Excel before reporting upstream. `Reagents and consumables!O27:O28` multiply
text headings, yielding cached `#VALUE!` in both files. No demonstrated
effect on D18. The matrix asserts two such error cells.

## D09 · P2 · Claims, controls and pending evidence

The About text (`about_what_body`) and some legacy test comments claim the
same calculations. Qualify those statements after policy review. Prioritise
fresh Excel runs, non-unit FX, other workbook languages, sparse named lines,
unmatched allocations and non-default pricing. No estimate of total risk
across projects is supportable from one edited fixture. Re-test each case
after approved changes; retain the signed differences until then.

## D10 · P1 · Supplement flags and subgroup reconciliation

In `trace-populated`, each of rows 7:14 and 17:24 carries $408 and two
financial allocation flags (B and C). The workbook gives $204 per selected
step. `parseGctWorkbook` assigns all 16 supplements to a single step
(`src/utils/importGct.ts:583`). The first selected step receives zero in
each isolated app run. This shifts $3,264 away from each of the two
selected steps, $6,528 in total, with no annual impact. Preserve the flags
or document the override. High confidence for this constructed case.

In the original demo, J111/K111 allocate common charges with repeat-adjusted
weights. The app splits fixed consumables by raw volume. Isolating only
common costs moves $287.17 from the first subgroup to the second. The app
also pools $6,141 of supplements, moving 300/800 × $6,141 = $2,302.875 to
the second subgroup. Subgroup incidentals differ by +$1,407.18 and
−$3,677.73. The resulting J115/K115 supply gaps are −$1,182.86 and
−$1,087.68 at display precision, summing before rounding to −$2,270.54888.
This pairing assumes the demo's one-to-one assignment. Confirm allocation
policy before comparing more complex projects.

## Combined stress reconciliation

The [component table](WHO_COMPONENTS.csv) shows the populated case annual
gap of **−$5,066.986**: supplies −$4,762.386 (including $145.10 omitted
purchases), hardware −$85.20, personnel +$500 and facility −$719.40.
Equipment and quality agree. Workbook $306,219.75174375; app $301,152.76574375.
At FX 143.5 on the original demo, workbook C7 exceeds D18 by
68,295,757.6875 local units. Step 8 reports 38,673,524.209845 against
D18 of 38,927,597.974125. These are synthetic sensitivity checks.
