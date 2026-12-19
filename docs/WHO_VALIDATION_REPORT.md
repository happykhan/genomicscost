# Reproducing the financial review

See [audit and denominators](WHO_PARITY_AUDIT.md) and [prioritised findings](WHO_DISCREPANCIES.md).
All commands run from the audit checkout. Use Node 24, Python 3.13 or 3.14
and an isolated browser profile. Start with a clean tree. The observations
file is an uncommitted test intermediate. Retain only the generated CSVs.

```sh
npm ci
work=$(mktemp -d)
python3 -m venv "$work/env"
"$work/env/bin/pip" install openpyxl==3.1.5
WHO_OBSERVATIONS="$work/observations.json" npm test
"$work/env/bin/python" audit/matrix.py "$work/observations.json"
git diff --exit-code --stat -- docs/*.csv
npm run lint
npm run build
npx playwright install chromium
npm run test:e2e
```

Local execution: Node 24.18.1, Python 3.14, openpyxl 3.1.5, Vitest 4.1.2,
installed Chrome via Playwright (temporary config selecting `channel: chrome`,
three workers and `baseURL: http://localhost:5194` with Vite on that port).
**603 unit tests passed in ten files, including 32 audit cases. All 35
browser tests passed, including three new financial traces.** Lint, type
checking and production build passed. Existing Vite bundle-size warning
remains. The audit workflow runs the same checks with Playwright Chromium,
including regeneration of the evidence. A passing discrepancy test confirms
reproducibility of a gap; it does not endorse the behaviour.

## Calculation evidence

The Python script reads the original OOXML without saving either file. It
checks positions and formula text in both sources, resolves direct price
lookups, and uses Python arithmetic for financial rows, conditional purchase
need, allocations, subtotals and totals. The external volume, item counts,
labels and selection flags are fixed cached boundaries. Currency controls
in the original arithmetic pass test the base zero rate. The model is specific to the demo's hybrid
configuration. The script does not implement a general Excel evaluator.

Microsoft Excel for Mac 16.78 was installed. The workbook-count AppleEvent
timed out (`-1712`), including the guard on the disposable copy run. No
successful native recalculation is claimed. No macros or link updates were
requested. For a future authorised run with Excel automation working, verify
the source hash and absence of external connections and VBA, close unrelated
workbooks, and use a fresh temporary directory:

```sh
cp reference/fixtures/GCTv2_DEMO_COMPLETED.xlsx "$work/audit-copy.xlsx"
osascript audit/recalculate.applescript "$work/audit-copy.xlsx"
```

The script refuses a different basename or other open workbooks. It requests
macro disablement and no link updates. Compare the resulting copy's caches
against the source separately before drawing conclusions. The installed
openpyxl reader warns about validation and conditional-formatting extensions
when loading. No workbook was rewritten with it. Structured references
were evaluated from the corresponding input columns. Unsupported scientific
dependencies, validation behaviour and formula-engine compatibility remain
outside these arithmetic checks.

Template cached errors: 93 `#DIV/0!` (36 Annex 1, 34 across result sheets,
13 supplies, five equipment, five bioinformatics), four `#N/A` on Annex 4,
and two `#VALUE!` on the supplies sheet. Demo: 36 `#DIV/0!` on Annex 1 and
the two `#VALUE!` headings. The paired demo totals contain no errors.

## Recalculated financial scenarios

The same `matrix.py` command runs `audit/workbook.py` and `audit/extend.py`.
It requires Node on PATH. The restricted interpreter parses the 1,760 financial
expressions with openpyxl tokens, arithmetic and comparison operators,
IF, IFERROR, exact VLOOKUP, COUNTIF, SUM, SUMIF and SUMPRODUCT. It resolves
Table16 references to cells. The unedited run agrees with the financial
caches within tolerance after normalising empty values to zero for comparison.
Flags are checked separately and O27:O28 reproduce the original errors.
These are independent financial recalculations, **not native Excel runs**.

[61 cases](WHO_SCENARIOS.csv) include baseline, 27 financial edits from Vitest,
14 isolated import boundaries, 16 price sensitivities and three detailed
traces. Each starts from the same original. Explicit overrides replace the
selected inputs, including some normally protected price cells. The interpreter
recomputes downstream financial cells and passes updated values to the
production importer in memory. It verifies all 27 hand-derived component
changes and gaps, including zero effects. [Component reconciliations](WHO_COMPONENTS.csv)
check the six annual rows in every case. Workbook and app workflow totals,
and app subgroup totals, reconcile to their respective grand totals.

`trace-demo` and `trace-fractional` set rates 2 and 143.5. `trace-populated`
uses FX 2 and fills financial slots, including duplicate labels, equipment,
allocation percentages, salaries and custom prices. It supplies synthetic
purchase counts and financial shares; upstream scientific parameters and
the two external volumes are fixed. See `populated()` for exact edits.
The generator invokes Vitest again (two tests, one repeated from the main
suite) to capture [the probes](WHO_PROBES.csv). `audit/probes.test.tsx` renders
Step 8 with a provided project context and chart stubs, recording values
entering the currency formatter. It also isolates individual imported records,
changes maintenance and ownership for controlled comparisons, and reconstructs
some ratios from app fields. An isolated charge is evidence for that component;
it does not establish the existence of a dedicated report line. Blank flags
are displayed as `(blank)` in the matrix. Price constants and omitted records
have separate sensitivity checks. CI compares every generated CSV with git.

## Controls, classifications and traceability

- Expected values are independent of application functions. `observe` calls
  the importer and cost engine only for the actual side. Single-item reruns
  isolate marginal contributions. Unit price matches require a unique label.
  Distinct actual fields and calculated component combinations are identified
  in `audit/matrix.py`. Empty Excel numeric results are treated as zero for
  arithmetic only; `Cache type` preserves the cell type. No algebraic parity
  is inferred from equal fixture values.
- Tolerance is `abs(app - expected) <= 0.000001 + 1e-10 * abs(expected)`.
  Percent differences use the expected amount and are undefined at zero.
  Positive control: 0.0000005 is tolerated at zero. Negative controls: a one
  cent drift near the grand total and nonfinite input fail comparison. The
  browser tests check the precision actually displayed. Workbook errors,
  uncovered rows and policy differences are outside the tolerance rule.
- `audit/financial.test.ts` changes cloned SheetJS input objects. Workbook
  expected deltas come from separate arithmetic using the original cell
  rules; the initial Vitest cases leave caches unchanged. The second pass
  independently recalculates them as described above.
  Cases cover zero/blank/missing prices and shares, fractional prices,
  depreciation and asset life, ownership, maintenance, combined changes,
  overhead, freight, cloud allocation, quality, FX and boundary rows. Tests
  of otherwise protected formula cells model file-import stress rather
  than ordinary Excel editing. An unchanged effect can be the defect.
- `e2e/financial-audit.spec.ts` compares full JSON objects before and after
  storage and file reload, excluding checkpoint timestamp and deliberate
  identity changes. It checks displayed annual USD, summary numbers in
  CSV/XLSX, print media and PDF production, and both saved comparison rows.
  It reproduces the cloud-zero and fractional-detail failures. PDF assertions
  cover print DOM and PDF generation, not visual pagination.
- `WHO_FORMULA_MATRIX.csv` escapes formula-like text with a leading
  apostrophe. `Case` identifies the selected comparison; cache columns always
  refer to the unmodified demo. Unpaired actual fields remain empty.
  `WHO_INPUTS.csv` includes addresses and types of manual and constant inputs;
  locked versus editable follows workbook cell protection. `WHO_SHEETS.csv`
  lists structured tables and explicit sheet references; indirect lookup
  effects still require reviewing the workbook. No private project data is
  needed. Sources are the two repository fixtures.

## Reverse mapping from the app

| Application output or assumption | Workbook comparison / limit |
|---|---|
| Annual purchases, preparation and fixed supplies | K5:K26 and K29:K105, regroup at I115; see D06 |
| User-added per-sample consumables and separate optional price lines | No identical demo line; D07 checks summary against detail. Unpopulated options need a priced counterpart |
| Equipment and maintenance | K:N through S, Q105:Q108; 15% baseline, configurable app override tested at 0% |
| Capital and potential purchases | Equipment Q103:Q104 and Results C5:C6; different semantics in D03 |
| Salary, training, administration | E5:E36, E41, C41, E45; D02 |
| Facility, shipping and quality | Facility G9/G45/I48 and quality F24; D05–D06 |
| Cloud, hardware, combined services | G23/I70/B84, hybrid fixture only; D05/D07 |
| Incidentals | Supplies I112 and Annex 3 K146:L146; D01 |
| Annual, per-sample, local and workflow | USD and local C5:D27; D04/D08. App uses assigned volume when available; the demo denominators agree |
| Per-project subgroup breakdown | App allocates shared costs by share of total volume and direct costs by assignments. No equivalent standalone workbook category. Existing fixture asserts subgroup totals sum to annual |
| Saved comparison, downloadable reports and print | Reformat existing results. Comparison is USD only. CSV and Excel export results, not a workbook formula or input round trip. JSON carries editable project state |

The baseline SKU prices are the workbook's imported values. This audit
does not assert current market prices, full built-in catalogue equivalence,
or coverage of arbitrary local catalogue overrides. Resolve those separately
using dated price lists. No production formulas or financial assumptions
were changed by this review.
