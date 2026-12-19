# WHO second-edition financial parity audit

**Release recommendation: withhold a claim of spreadsheet equivalence.** The
demo understates annual cost by $1,770.55 (0.653%). The two establishment
figures answer different questions. Comparing them as if they were the same
budget would leave a gap of $316,968.84. Import and reporting defects can
also affect edited projects. Resolve the priority items in the
[finding ledger](WHO_DISCREPANCIES.md) before relying on the app as a
replacement for the workbook.

## What was compared

The release candidate is [PR 15](https://github.com/happykhan/genomicscost/pull/15),
`dcc6570c8395c2e012bbe2b7f0f41c151adb22ee`. Main was
`33f1a7b1e8c6521658e28451dae864af03a7716b`. The calculation library, workbook
importer, catalogue and reference files are identical on both commits.
PR 15 changes persistence, migration validation, duplicate handling, UI and
age reporting. In particular main clips equipment age in reports. Storage and
browser observations below apply to PR 15. This audit adds no production code.

Financial scope starts at supplied counts, prices, asset lives and shares.
Scientific and workflow quantities remain fixed. The workbook's two existing
volume inputs total 800; annual per-sample comparisons divide by 800. Fixed
purchase quantities enter from `Reagents and consumables!I5:I26,I29:I105`
in units per year, equipment counts from `Equipment!I5:I99` in units, and
allocated cloud usage from `Bioinformatics!E7:F21`. Calculations upstream of
these inputs are outside this review. Changing them could change costs.

### Annual USD reconciliation

| Results - USD | Workbook | App | App minus workbook |
|---|---:|---:|---:|
| D12 supplies including incidentals | 153,053.896 | 150,783.34712 | −2,270.54888 |
| D13 equipment | 82,898.71375 | 82,898.71375 | 0 |
| D14 bioinformatics | 3,339.85 | 3,339.85 | 0 |
| D15 personnel, training and admin | 24,800 | 25,300 | +500 |
| D16 facility and transport | 6,990 | 6,990 | 0 |
| D17 quality management | 190 | 190 | 0 |
| D18 annual | 271,272.45975 | 269,501.91087 | −1,770.54888 |
| C18 per sample | 339.0905746875 | 336.8773885875 | −2.2131861 |
| C5 establishment, one-off | 338,444.062 | 21,475.224 | −316,968.838 |
| C6 potential purchases | 10,790.172 | 10,790.172 | 0 |

The annual gap is fully reconciled for this fixture. Capital and shortfall
are separate outputs. D10:D11 are subtotals already included in D12.
Neither they nor alternative allocations should be added to the annual gap.

## Coverage and confidence

The [matrix](WHO_FORMULA_MATRIX.csv) contains one record per formula address.
Both workbooks have the same 4,581 formula addresses and formula text across
16 sheets, including six hidden sheets. They share 755 distinct within-sheet
formula groups after relative references are translated to a common origin
with absolute anchors preserved. This grouping measures syntax, not algebraic
equivalence. Groups can span classifications. IDs use the one-based worksheet
position and cell, for example `S09-D18`.

| Denominator | Cells | Groups |
|---|---:|---:|
| All formula cells in either workbook, counted once | 4,581 | 755 |
| Financial rules and financial intermediates | 1,760 | 127 |
| Workbook-side numeric checks, including zero-rate controls | 1,719 (97.67%) | 125 represented |
| Original baseline pairs | 346 (19.66%) | 53 represented (41.73%) |
| Financial interpreter, including text, blanks and errors | 1,760 (100%) | 127 (100%) |
| Paired in at least one case, including isolated and derived values | **1,713 (97.33%)** | **120 represented (94.49%)** |

Of the 346 original baseline pairs, 308 agree exactly, 10 differ only within tolerance
and 28 differ materially. Sixty pairs have a zero expectation. The 28 cells
include repeated totals and per-sample representations: 18 reflect documented
policy or allocation differences and 10 include the overhead defect. They are
not 28 independent bugs. No group is certified equivalent for arbitrary inputs.

The extended matrix keeps those pairs, adds 401 observations on the demo
with FX 2 and 966 on a populated stress ledger with FX 2. It selects the
first available probe, preferring a nonzero reference over zero. The cases
must not be summed across rows. Of those 1,713 selected pairs, **1,480
agree exactly, 52 within tolerance and 181 differ** (150 documented rule
differences, 30 application defect effects and one suspected spreadsheet
defect). Across every probe and baseline pair, 198 distinct addresses differ
in at least one case. See [all 3,033 additional observations](WHO_PROBES.csv)
for effects hidden by the selection, including populated-only differences.

All 35 USD and 35 local result cells have comparisons. Of 358 local formulas,
353 are paired. `Evidence` identifies the method: these include isolated
calculator runs, toggles, regrouped fields, 39 imported flags and 16 explicitly
derived conversions or ratios. For example, local C6 uses USD shortfall times
the imported rate because Step 8 lacks a local shortfall display. This is
coverage of financial comparisons, not 1,713 independently displayed fields.

**47 cells remain unpaired.** The matrix gives each address a disposition:

- 28 Annex 3 K/L132:145 item amounts have no app item ledger. Fourteen $1
  price changes independently move both columns and the workbook total,
  leaving app incidentals unchanged (D01).
- Six I:K113–114 initial and repeat expenditure splits have only combined
  app totals. Compare row 115 or introduce separate reporting.
- Nine cells (K/L/O25:26 in supplies and F/I/K68 in hardware) lose the entire
  input record on import. Isolated edits verify the omission (D06).
- Two inactive Annex 1 price constants K52 and K66 have no selected import.
  Changing either by $1 has no annual effect. A different externally supplied
  selection would be needed to check them.
- Two supplies conversions O27:O28 return `#VALUE!` on headings (D08).

The first three groups are classified as missing implementations. This
describes the absent workbook breakdown or record, without assuming that
every missing intermediate should become a new feature.

The remaining 2,821 excluded formulas comprise 1,573 language/display
dependencies, 1,180 lookup or quantity dependencies, 67 external quantity
formulas and one unlinked helper. They retain IDs, group IDs and sheet
references. See [sheet inventory](WHO_SHEETS.csv) for scope counts, tables,
visibility and cross-sheet references. The [input inventory](WHO_INPUTS.csv)
separates literal cells and editable blanks from formulas. There are 3,911
locked populated cells, 549 editable populated cells and 1,697 editable
blanks. 203 input positions differ from the template. Protection is a hint
about editability; text values and out-of-scope inputs are withheld.

Confidence is high for the observed demo totals and tested financial paths,
limited for other workbook versions, currencies and sparse or custom records.
Native Excel automation did not complete. The [validation report](WHO_VALIDATION_REPORT.md)
explains the independent arithmetic, eligibility rules and reproducibility.

## Provenance

The repository [reference record](../reference/README.md) identifies
`WHO-GCT-B09722-eng-2nd-edition.xlsx` as the WHO second edition (2026).
The bundled [manual](../reference/WHO-GCT-user-manual-2nd-edition.pdf)
identifies WHO, Geneva, 2026 and electronic ISBN 978-92-4-011884-3.
[WHO record](https://iris.who.int/handle/10665/384933). Its incidental-cost
guidance specifies 7%, while the bundled workbook uses an Annex 3 total.
The completed example is a modified fixture, not a separately authenticated
WHO publication. File identity is pinned to repository bytes; no publisher
signature or independently downloaded comparison file was available here.

| File under `reference/` | SHA-256 | Workbook metadata (UTC) |
|---|---|---|
| WHO-GCT-B09722-eng-2nd-edition.xlsx | `d91bc6e5f7f67d9c1cadc7692489e3b3cd7ce766a9e8506dde43bda2efae983e` | modified 2026-03-19 14:18:59 |
| fixtures/GCTv2_DEMO_COMPLETED.xlsx | `60e8b48150d5c9e9184f48194967e612edc4e938f183d1bd7877f1ea49f4005a` | modified 2026-04-20 20:41:50 |
| WHO-GCT-user-manual-2nd-edition.pdf | `8b6c8214c826b40fef2c377467be79b4b4df0064561e282282d249a5c92cadb3` | PDF |

Both workbooks record creation 2015-06-05 18:17:20 and `calcId=191028`;
no explicit calculation mode, iterative settings or precision overrides.
One hidden sheet-local name, `_xlnm._FilterDatabase`, refers to
`'Reagents and consumables'!$F$105:$K$105`. No external workbook link parts,
VBA projects or connection definitions were found. Table16 uses structured
references; its transport allocation was checked from its underlying columns.
