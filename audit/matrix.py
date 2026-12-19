"""Read-only financial audit. From repo root: python audit/matrix.py observations.json."""

import csv
import hashlib
import json
import re
import sys
import zipfile
from collections import Counter, defaultdict
from pathlib import Path
from xml.etree import ElementTree as ET

import openpyxl
from extend import annotate, extend
from openpyxl.formula.tokenizer import Tokenizer
from openpyxl.formula.translate import Translator

ROOT = Path("docs")
ROOT.mkdir(exist_ok=True)
FILES = [
    "reference/WHO-GCT-B09722-eng-2nd-edition.xlsx",
    "reference/fixtures/GCTv2_DEMO_COMPLETED.xlsx",
]
obs = json.loads(Path(sys.argv[1]).read_text())
app = obs["c"]
books = [openpyxl.load_workbook(f) for f in FILES]
cache = openpyxl.load_workbook(FILES[1], data_only=True).worksheets
assert books[0].sheetnames == books[1].sheetnames
names = books[1].sheetnames


def safe(s):
    return (
        "'" + s
        if isinstance(s, str) and s.lstrip().startswith(("=", "+", "-", "@"))
        else s
    )


def write(name, header, rows):
    with (ROOT / name).open("w", newline="", encoding="utf8") as f:
        out = csv.writer(f, lineterminator="\n")
        out.writerow(header.split("|"))
        for row in rows:
            assert len(row) == len(header.split("|"))
            out.writerow(map(safe, row))


def val(i, addr):
    return cache[i][addr].value


def num(i, addr):
    x = val(i, addr)
    if x is None or x == "":
        return 0
    assert isinstance(x, (int, float)), (i, addr, x)
    return x


def near(x, y):
    return abs(x - y) <= 1e-6 + abs(y) * 1e-10


# Independent USD arithmetic on fixed, cached input quantities. Do not use
# application totals or outputs to build the workbook expectation.
expected, actual = {}, {}


def put(i, addr, amount, observed=None):
    cached = num(i, addr)
    assert near(amount, cached), (names[i], addr, amount, cached)
    expected[i, addr] = amount
    if observed is not None:
        actual[i, addr] = observed


def marginal(i, key, col, r, field, component=None):
    label = str(val(i, f"{col}{r}") or "").strip()
    items = obs.get(key, obs["bioinformatics"].get(key))
    matches = [
        n for n, item in enumerate(items) if item[field].strip() == label and label
    ]
    if len(matches) != 1:
        return None
    result = obs["margins"][key][matches[0]]
    return result[component] if component else result


def total(i, col, first, last):
    return sum(expected[i, f"{col}{r}"] for r in range(first, last + 1))


volume = num(1, "F32")
assert volume == 800
workflow = [0.0] * 6
for i, col, split, rows in [
    (2, "K", "L", [*range(5, 27), *range(29, 106)]),
    (3, "S", "T", range(5, 100)),
]:
    for r in rows:

        def n(c, i=i, r=r):
            return num(i, f"{c}{r}")

        base = n("I") * n("J")
        if i == 2:
            observed = marginal(i, "fixedConsumables", "H", r, "name")
            if r in (5, 6, 15, 16):
                observed = app["perSequencerReagents"][int(r >= 15)][
                    "reagents" if r in (5, 15) else "libraryPrep"
                ]
            put(i, f"K{r}", base, observed)
        else:
            dep = base / n("L") if n("L") else 0
            maint = base * 0.15
            annual = (dep + maint) * n("P")
            values = {
                "K": base,
                "N": dep,
                "O": maint,
                "Q": dep * n("P"),
                "R": maint * n("P"),
                "S": annual,
            }
            if r <= 43:
                buy = n("H") if n("M") >= n("L") else max(0, n("H") - n("I"))
                values.update(AA=buy * n("J"), AB=buy)
            for c, amount in values.items():
                observed = (
                    marginal(i, "equipment", "G", r, "name", c)
                    if c in ("Q", "R", "S", "AA")
                    else None
                )
                put(i, f"{c}{r}", amount, observed)
        flags = [j for j, c in enumerate("BCDEF") if val(i, f"{c}{r}") == "Yes"]
        portion = expected[i, f"{col}{r}"] / len(flags) if flags else 0
        if cache[i][f"{split}{r}"].value is not None:
            put(i, f"{split}{r}", portion)
        for j in flags:
            workflow[j] += portion

capital = sum(num(3, f"H{r}") * num(3, f"J{r}") for r in range(5, 44))
need = total(3, "AA", 5, 43)
eq = total(3, "S", 5, 99)
for r, x, y in [
    (103, capital, None),
    (104, need, app["potentialPurchases"]),
    (105, total(3, "Q", 5, 99), None),
    (106, total(3, "R", 5, 99), None),
    (107, eq, app["equipment"]),
    (108, eq / volume, app["equipment"] / volume),
]:
    put(3, f"Q{r}", x, y)

for r in range(5, 37):
    wage = num(4, f"C{r}") * num(4, f"D{r}")
    put(4, f"E{r}", wage, marginal(4, "personnel", "B", r, "role"))
    put(4, f"F{r}", wage / volume)
salary = total(4, "E", 5, 36)
admin = salary * num(4, "B41")
staff = salary + admin + num(4, "E41")
staff_app = app["personnel"] + app["training"] + app["adminCost"]
put(4, "C41", admin, app["adminCost"])
put(4, "E45", staff, staff_app)
put(4, "F45", staff / volume, staff_app / volume)
monthly = sum(num(5, f"C{r}") for r in range(7, 33))
rent = monthly * num(5, "G8") * 12
put(5, "G7", monthly, sum(f["monthlyCostUsd"] for f in obs["facility"]))
put(5, "G9", rent, app["facility"])
put(5, "G10", rent / volume, app["facility"] / volume)
freight = 0
for r in range(25, 44):
    x = num(5, f"G{r}") * num(5, f"H{r}")
    freight += x
    put(5, f"I{r}", x / volume)
building = rent + freight
building_app = app["facility"] + app["transport"]
for a, x, y in [
    ("G45", freight, app["transport"]),
    ("I45", freight / volume, app["transport"] / volume),
    ("I48", building, building_app),
    ("I49", building / volume, building_app / volume),
]:
    put(5, a, x, y)
for r in range(7, 22):
    amount = num(6, f"C{r}") * num(6, f"D{r}") * num(6, f"F{r}")
    denom = num(6, f"E{r}")
    put(
        6,
        f"G{r}",
        amount / denom if denom else 0,
        marginal(6, "cloudItems", "A", r, "name"),
    )
for r in range(28, 69):
    x = num(6, f"C{r}") * num(6, f"D{r}") * num(6, f"E{r}")
    life = num(6, f"G{r}")
    put(6, f"F{r}", x)
    put(
        6, f"I{r}", x / life if life else 0, marginal(6, "inhouseItems", "A", r, "name")
    )
cloud, hardware, server = (
    total(6, "G", 7, 21),
    total(6, "F", 28, 68),
    total(6, "I", 28, 68),
)
assert obs["bioinformatics"]["type"] == "hybrid"
bio = cloud + server
for addr, x, key in [
    ("G23 B75", cloud, "bioinformaticsCloud"),
    ("G24 B76", cloud / volume, None),
    ("F70 B79", hardware, None),
    ("I70 B80", server, "bioinformaticsInhouse"),
    ("F71 B81", server / volume, None),
    ("B83", cloud + hardware, None),
    ("B84", bio, "bioinformatics"),
    ("B85", bio / volume, None),
]:
    for a in addr.split():
        put(6, a, x, app.get(key))
for r in range(5, 21):
    x = num(7, f"C{r}") * num(7, f"D{r}") * num(7, f"E{r}")
    put(7, f"F{r}", x, marginal(7, "qms", "B", r, "activity"))
    put(7, f"G{r}", x / volume)
quality = total(7, "F", 5, 20)
put(7, "F24", quality, app["qms"])
put(7, "F25", quality / volume, app["qms"] / volume)
for source, dest in [("G", "K"), ("H", "L")]:
    for r in range(132, 146):
        put(12, f"{dest}{r}", num(12, f"{source}{r}") * num(12, f"J{r}"))
    put(12, f"{dest}146", total(12, dest, 132, 145) if num(12, source + "89") else 0)
inc = expected[12, "K146"] + expected[12, "L146"]
kits = total(2, "K", 5, 26)
other = total(2, "K", 29, 105)
supplies = kits + other + inc
supplies_app = sum(
    app[k] for k in ("sequencingReagents", "libraryPrep", "consumables", "incidentals")
)
for a, x, y in [
    ("I110", kits, None),
    ("I111", other, None),
    ("I112", inc, app["incidentals"]),
    ("I115", supplies, supplies_app),
    ("I116", supplies / volume, supplies_app / volume),
]:
    put(2, a, x, y)
annual = supplies + eq + staff + building + bio + quality
put(8, "C5", capital + hardware + cloud, app["establishmentCost"])
put(8, "C6", need, app["potentialPurchases"])
put(8, "C7", annual, app["total"])
for r, (x, y) in enumerate(
    [
        (supplies, supplies_app),
        (eq, app["equipment"]),
        (bio, app["bioinformatics"]),
        (staff, staff_app),
        (building, building_app),
        (quality, app["qms"]),
        (annual, app["total"]),
    ],
    12,
):
    put(8, f"D{r}", x, y)
    put(8, f"C{r}", x / volume, y / volume)
workflow[5] += bio
for j, key in enumerate(
    [
        "sample_receipt",
        "nucleic_acid_extraction",
        "pcr_testing",
        "library_prep",
        "sequencing",
        "bioinformatics",
    ]
):
    workflow[j] += (staff + building + quality + inc) / 6
    y = app["workflowBreakdown"][key]
    put(8, f"D{21 + j}", workflow[j], y)
    put(8, f"C{21 + j}", workflow[j] / volume, y / volume)
assert near(sum(workflow), annual)
put(8, "D27", sum(workflow), sum(app["workflowBreakdown"].values()))
put(8, "C27", sum(workflow) / volume, sum(app["workflowBreakdown"].values()) / volume)


# Exact, first-match unit price lookups, independent of the cached price cells.
def lookup(i, key, result, start, end, needle):
    for r in range(start, end + 1):
        if needle and str(val(i, key + str(r))).casefold() == str(needle).casefold():
            return num(i, result + str(r))
    return 0


def imported_price(items, label):
    prices = [
        item["unitCostUsd"]
        for item in items
        if item["name"].strip() == str(label).strip()
    ]
    return prices[0] if label and len(prices) == 1 else None


for r in range(5, 44):
    label = val(3, f"G{r}")
    price = lookup(11, "C", "D", *((5, 23) if r <= 6 else (26, 66)), label)
    put(3, f"J{r}", price, imported_price(obs["equipment"], label))
    assert (val(3, f"A{r}") or "") == ("Buy" if expected[3, f"AB{r}"] else "")
for addr in ("K52", "K66"):
    put(10, addr, float(books[1].worksheets[10][addr].value[1:]))
for r in [*range(5, 25), *range(29, 58)]:
    label = val(2, f"H{r}")
    if r in (5, 15):
        x = lookup(12, "B", "C", 3, 83, val(1, "C18" if r == 5 else "F18"))
    elif r < 25:
        x = lookup(10, "E", "K", 52, 200, label)
    else:
        x = lookup(12, "C", "J", 93, 129, label)
    put(2, f"J{r}", x, imported_price(obs["fixedConsumables"], label))
put(4, "F41", num(4, "E41") / volume, app["training"] / volume)
for slot, (col, fixed, annex) in enumerate([("J", "C", "K"), ("K", "F", "L")]):
    count = num(1, fixed + "16")
    factor = num(1, fixed + "23")
    first = 5 + slot * 10
    direct = total(2, "K", first, first + 9) + expected[2, f"K{25 + slot}"]
    allocated = other * (count * (1 + factor) / num(1, "F31"))
    extra = expected[12, annex + "146"]
    subtotal = direct + allocated + extra
    portion = subtotal / (1 + factor) * factor
    for r, x in enumerate(
        [
            direct,
            allocated,
            extra,
            portion,
            subtotal - portion,
            subtotal,
            subtotal / count,
        ],
        110,
    ):
        put(2, col + str(r), x)
    put(12, annex + "147", extra / count)
    put(8, f"D{10 + slot}", direct)
    put(8, f"C{10 + slot}", direct / count)
for r in (113, 114):
    put(2, f"I{r}", expected[2, f"J{r}"] + expected[2, f"K{r}"])

# A missing rate produces zeroes in the demo. Check the cached arithmetic but
# never count such zeroes as proof of currency parity.
rate = num(2, "O2")
assert rate == 0
for i, col in [(2, "O"), (3, "V"), (4, "I"), (5, "K"), (6, "K"), (7, "K")]:
    for cell in books[1].worksheets[i][col]:
        if (
            cell.data_type == "f"
            and "O$2" in cell.value
            and cache[i][cell.coordinate].data_type == "n"
        ):
            put(i, cell.coordinate, 0)
for (i, k), amount in list(expected.items()):
    if i == 8:
        put(9, k, amount * rate)


# Use relative A1 translation to a common origin; preserve absolute anchors.
def signature(cell, formula):
    parts, links = [], set()
    for token in Tokenizer(formula).items:
        v = token.value
        if token.subtype == "RANGE":
            if "!" in v:
                links.update(
                    name
                    for name in names
                    if re.search(r"(?<![\w])'?" + re.escape(name) + r"'?!", v)
                )
            v = Translator.translate_range(v, 20000 - cell.row, 800 - cell.column)
        parts.append(v)
    return "".join(parts), sorted(links)


def scope(i, cell, formula):
    if i in (0, 15) or "Language!" in formula:
        return "label"
    if i in (1, 14):
        return "external quantities"
    if i == 13:
        return "unlinked helper"
    if i == 10 and cell.column_letter == "K" and cell.row >= 52:
        return "financial"
    if i in (10, 11, 12) and not (i == 12 and cell.column_letter in ("K", "L")):
        return "lookup or quantity dependency"
    if i == 2 and cell.column_letter in ("G", "H", "I") and cell.row <= 105:
        return "lookup or quantity dependency"
    if i == 3 and cell.column_letter in ("G", "H", "AC"):
        return "lookup or quantity dependency"
    return "financial"


rules = {
    2: "167-201,270-280,380-381|annual purchases plus percentage incidentals",
    3: "286-321|allocated depreciation, maintenance and buy-only capital/shortfall",
    4: "323-331|salary share plus training; overhead on both",
    5: "333-342|monthly costs x12 x share plus allocated annual freight",
    6: "344-376|cloud share plus allocated hardware over life",
    7: "377-379|enabled price x quantity x share",
    8: "383-450|annual categories, effective volume and equal shared allocation",
    9: "383-390|USD totals; presentation converts at exchange rate",
    10: "181-191|pack prices from imported data or catalogue",
    12: "380-381|percentage replaces Annex 3 incidental lines",
}
rows, inputs, sheets = [], [], []
counts, groups = Counter(), defaultdict(set)
linked, errors = defaultdict(set), []
for i, sheet in enumerate(books[1]):
    ref = books[0].worksheets[i]
    formulas = [c for c in sheet._cells.values() if c.data_type == "f"]
    assert {c.coordinate for c in formulas} == {
        c.coordinate for c in ref._cells.values() if c.data_type == "f"
    }
    for address in sorted(set(sheet._cells) | set(ref._cells)):
        c = sheet.cell(*address)
        k = c.coordinate
        if c.data_type == "f" or (
            c.value is None and c.protection.locked and ref[k].value is None
        ):
            continue
        # Publish financial values only; retain addresses for other inputs.
        monetary = 2 <= i <= 9 or (i, c.column_letter) in (
            (10, "K"),
            (11, "D"),
            (12, "C"),
            (12, "J"),
        )
        numeric = isinstance(c.value, (int, float)) and monetary
        inputs.append(
            [
                sheet.title,
                k,
                "locked" if c.protection.locked else "editable",
                c.data_type,
                c.value if numeric else "blank" if c.value is None else "withheld",
                ref[k].value
                if monetary and isinstance(ref[k].value, (int, float))
                else "blank"
                if ref[k].value is None
                else "withheld",
                ref[k].value != c.value,
                c.number_format if numeric else "",
            ]
        )
    for c in formulas:
        k = c.coordinate
        f = getattr(c.value, "text", c.value)
        assert f == getattr(ref[k].value, "text", ref[k].value)
        sig, deps = signature(c, f)
        group = hashlib.sha256((sheet.title + "!" + sig).encode()).hexdigest()[:16]
        linked[i].update(deps)
        kind = scope(i, c, f)
        financial = kind == "financial"
        x, y = expected.get((i, k)), actual.get((i, k))
        if cache[i][k].data_type == "e":
            errors.append((i, k, val(i, k)))
        status, severity = "unverifiable", "review"
        evidence, explanation = "inventory", kind
        action = "Hold quantities fixed; verify upstream separately"
        if not financial:
            status, severity = "excluded", ""
        elif x is None:
            explanation = "No independent cell observation"
            action = "Trace lookup or exercise populated input and compare line output"
            if i == 9 or c.column_letter == {
                2: "O",
                3: "V",
                4: "I",
                5: "K",
                6: "K",
                7: "K",
            }.get(i):
                explanation, action = (
                    "No baseline FX rate",
                    "Recalculate non-unit FX copy; compare native currency values",
                )
        elif y is None:
            evidence = "independent arithmetic vs cache"
            explanation = "No unique app row or separately observed intermediate"
            action = "Add row-level instrumentation or a distinct populated scenario"
        else:
            evidence = "independent arithmetic vs cache and observed app"
            if near(y, x):
                status, severity, explanation, action = (
                    "exact match" if x == y else "rounding within tolerance",
                    "",
                    "Fixture only",
                    "Retain regression",
                )
            else:
                status, severity = "application defect", "high"
                explanation, action = (
                    "See discrepancy ledger",
                    "Reconcile definitions before changing policy",
                )
                if i == 8 and 21 <= c.row <= 26:
                    status, explanation = (
                        "documented intentional difference",
                        "Equal allocation of shared costs",
                    )
                elif i == 8 and k == "C5":
                    status, explanation = (
                        "documented intentional difference",
                        "New purchases versus recommended establishment",
                    )
                elif i == 2 or (i == 8 and c.row == 12):
                    status, explanation = (
                        "documented intentional difference",
                        "Percentage incidentals versus Annex 3",
                    )
                elif i == 8 and c.row in (7, 18, 27):
                    explanation = "Propagated incidentals and overhead differences"
        counts[kind] += 1
        groups[kind].add(group)
        groups["all"].add(group)
        if y is not None:
            groups["paired"].add(group)
        if x is not None:
            groups["arithmetic"].add(group)
        diff = y - x if y is not None else None
        source, rule = rules[i].split("|") if financial else ("", "")
        unit = "USD"
        if i == 9 or c.column_letter == {
            2: "O",
            3: "V",
            4: "I",
            5: "K",
            6: "K",
            7: "K",
        }.get(i):
            unit = "local"
        if (
            (i in (8, 9) and c.column_letter == "C" and c.row >= 10)
            or (i == 4 and c.column_letter == "F")
            or (i == 7 and (c.column_letter == "G" or k == "F25"))
            or (
                i == 5
                and (k in ("G10", "I49") or (c.column_letter == "I" and c.row <= 45))
            )
            or (i == 6 and k in ("G24", "F71", "B76", "B81", "B85"))
            or (i == 2 and c.row == 116)
            or (i == 3 and k == "Q108")
            or (i == 12 and c.row == 147)
        ):
            unit += "/sample"
        if i == 3 and c.column_letter in ("A", "AB"):
            unit = "flag" if c.column_letter == "A" else "units"
        if i == 5 and k in ("G7", "K7"):
            unit += "/month"
        if i == 5 and k == "K10":
            unit += "/sample"
        if (i in (2, 3) and c.column_letter == "J" and c.row < 106) or i == 10:
            unit = "USD/unit"
        if unit.startswith("local") and x is not None:
            evidence, explanation, action = (
                "zero-rate control",
                "Blank rate, no app local values",
                "Review positive FX scenario",
            )
        if i == 3 and c.column_letter == "A":
            evidence, explanation, action = (
                "flag check",
                "Buy marks need, not ownership",
                "Separate inventory from shortfall",
            )
        if cache[i][k].data_type == "e" and financial:
            status, explanation, action = (
                "potential spreadsheet defect",
                "Conversion references a heading",
                "Check offset in workbook",
            )
        if (
            financial
            and x is not None
            and y is None
            and evidence == "independent arithmetic vs cache"
        ):
            if x == 0:
                explanation, action = (
                    "Zero or inactive line without unique counterpart",
                    "Populate a distinct priced fixture and trace the line",
                )
            elif i == 12:
                explanation, action = (
                    "Annex line replaced by aggregate policy",
                    "Compare annual I112; obtain policy decision",
                )
            elif i == 8:
                explanation, action = (
                    "Supplement costs grouped outside app instrument subtotal",
                    "Reconcile I110 with K5:K26; see D06",
                )
            elif i == 3 and c.column_letter == "T":
                explanation, action = (
                    "No equipment line allocation in app",
                    "Review D04; compare aggregate D21:D26",
                )
        if financial and i == 9 and k == "C7":
            explanation, action = (
                "Blank rate masks repeated conversion of D14",
                "See D08 and FX test",
            )
        counts[status] += 1
        rows.append(
            [
                f"S{i + 1:02}-{k}",
                group,
                kind,
                sheet.title,
                k,
                f if financial else "withheld: " + kind,
                ";".join(deps),
                (
                    "src/utils/importGct.ts:parseGctWorkbook"
                    if unit == "USD/unit"
                    else "src/pages/wizard/Step8.tsx"
                    if unit.startswith("local")
                    else "src/lib/calculations.ts:calculateCosts:" + source
                )
                if financial
                else "",
                rule,
                unit if financial else "",
                "demo",
                x,
                y,
                diff,
                abs(diff) if diff is not None else "",
                100 * diff / x
                if x and diff is not None
                else "undefined"
                if x == 0
                else "",
                "1e-6 + 1e-10*abs(expected)" if financial else "",
                evidence,
                status,
                severity,
                explanation,
                action,
                "audit/matrix.py; audit/financial.test.ts"
                if x is not None
                else "audit/matrix.py: inventory",
                val(i, k) if financial and isinstance(val(i, k), (float, int)) else "",
                cache[i][k].data_type,
            ]
        )
    sheets.append(
        [
            i + 1,
            sheet.title,
            sheet.sheet_state,
            len(formulas),
            sum(r[3] == sheet.title and r[2] == "financial" for r in rows),
            sum(r[3] == sheet.title and r[11] is not None for r in rows),
            sum(r[3] == sheet.title and r[12] is not None for r in rows),
            ";".join(sorted(linked[i])),
            ";".join(f"{t}:{sheet.tables[t].ref}" for t in sheet.tables),
        ]
    )

assert len(rows) == len({r[0] for r in rows}) == sum(s[3] for s in sheets)
assert sum(s[5] for s in sheets) == len(expected)
assert sum(s[6] for s in sheets) == len(actual)
assert counts["potential spreadsheet defect"] == 2
assert counts["documented intentional difference"] + counts["application defect"] == 28
probes, recalculated, cases = extend(rows, books, cache, obs, write, near)
annotate(rows, probes, recalculated, cases)
for sheet in sheets:
    sheet.append(sum(r[3] == sheet[1] and r[12] is not None for r in rows))
write(
    "WHO_FORMULA_MATRIX.csv",
    "ID|Group|Scope|Sheet|Cell|Formula|Other sheets|App source|Rule|Units|Case|Expected|Actual|Delta|Absolute|Percent|Tolerance|Evidence|Classification|Severity|Explanation|Action|Test|Numeric cache|Cache type|Recomputed demo|Recomputed FX 143.5|Recomputed populated FX 2",
    rows,
)
write(
    "WHO_INPUTS.csv",
    "Sheet|Cell|Protection|Type|Demo input|Template input|Changed from template|Format",
    inputs,
)
write(
    "WHO_SHEETS.csv",
    "ID|Sheet|Visibility|Formulas|Financial|Baseline arithmetic|Baseline paired|Other sheets|Tables|All scenarios paired",
    sheets,
)
for path in FILES:
    with zipfile.ZipFile(path) as z:
        root = ET.fromstring(z.read("xl/workbook.xml"))
        print(
            path,
            hashlib.sha256(Path(path).read_bytes()).hexdigest(),
            root.find("{*}calcPr").attrib,
        )
        print("Names:", [(e.attrib, e.text) for e in root.findall(".//{*}definedName")])
        assert not any(
            re.search("externalLinks|vbaProject|connections.xml", name)
            for name in z.namelist()
        )
print(
    "Inputs",
    len(inputs),
    "cells",
    len(rows),
    "arithmetic",
    len(expected),
    "paired",
    len(actual),
)
print(counts, {k: len(v) for k, v in groups.items()})
print("Cached errors", Counter((i + 1, e) for i, k, e in errors))
for r in rows:
    if r[10] == "demo" and r[13] is not None and not near(r[12], r[11]):
        print(r[0], r[11], r[12], r[13])
