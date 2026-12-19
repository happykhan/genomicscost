# WHO workbook comparison

For `fixtures/GCTv2_DEMO_COMPLETED.xlsx`, import the workbook on the home page
and go directly to Results without changing inputs. The fixture contains 800
samples. Values below are annual USD, rounded for display. `npm test` runs the
cell-level reconciliation in `src/utils/importGct.real.test.ts`.

| Category | Results - USD | Workbook | Web app | App minus workbook |
| --- | --- | ---: | ---: | ---: |
| Reagents, preparation, consumables and incidentals | D12 | 153,053.90 | 150,783.35 | −2,270.55 |
| Equipment | D13 | 82,898.71 | 82,898.71 | 0 |
| Bioinformatics | D14 | 3,339.85 | 3,339.85 | 0 |
| Personnel, training and administrative costs | D15 | 24,800.00 | 25,300.00 | +500.00 |
| Facility and transport | D16 | 6,990.00 | 6,990.00 | 0 |
| Quality management | D17 | 190.00 | 190.00 | 0 |
| Annual total | D18 | 271,272.46 | 269,501.91 | −1,770.55 |
| Cost per sample | C18 | 339.09 | 336.88 | −2.21 |

The workbook includes sequencing subtotals in D12. Adding D10 and D11 again
would double count them. The app records $63,282 for sequencing reagents,
$29,071 for library preparation, $48,566.016 for consumables and $9,864.33112
for incidentals. On the workbook's `Reagents and consumables` sheet, I110
and I111 sum to the same $140,919.016 before incidentals. The workbook uses
the $12,134.88 Annex 3 total in I112, while the app uses 7% of $140,919.016.
This accounts for the entire $2,270.55 gap in that category.

The app applies 10% overhead to $18,000 personnel plus $5,000 training.
`Personnel and training!C41` applies it to personnel alone ($1,800),
so the app adds $500 more. Both rules have been preserved pending review.

Review zero prices before using the results. Imported preparation items with
fixed annual quantities need review after sample volume changes. The app
allocates shared expenses evenly across workflow steps, so workflow subtotals
can differ even for matching category totals. The importer reads cached workbook
values. Excel export is a results report; use the project JSON to resume editing.
