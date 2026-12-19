"""Expand the paired audit with recalculation and isolated app observations."""

import json
import os
import subprocess
from collections import Counter
from pathlib import Path
from tempfile import TemporaryDirectory

from workbook import Model


def explain(i, k):
    """Require a reviewed disposition for every observed difference."""
    r = int(k[1:])
    policy = "documented intentional difference"
    defect = "application defect"
    if i == 12 or (i == 2 and r == 112):
        return policy, "D01/D10: subgroup percentage vs Annex items"
    if i == 2:
        if k.startswith("L") and (7 <= r <= 14 or 17 <= r <= 24):
            return defect, "D10: importer forces supplement to one step"
        if r == 110:
            return defect, "D06: rows 25 and 26 omitted"
        if r in (111, 115, 116):
            return (
                policy,
                "D10: subgroup volume split; totals also include D01 and supplement pooling",
            )
    if i == 3 and k.startswith("T"):
        return policy, "D04: six-way equipment allocation vs checked columns"
    if (i, k) in ((3, "Q103"), (6, "B83"), (9, "C5")):
        return (
            policy,
            "D03: purchase vs establishment scope; populated case also misses hardware 68",
        )
    if i in (5, 6) or (i == 9 and r in (14, 16)):
        return defect, "D06: monthly rows 22–32 or hardware 68 omitted"
    if i in (8, 9) and r in (10, 11):
        return (
            policy,
            "D06: native subtotal excludes supplements grouped in fixed charges",
        )
    if i == 9:
        if k == "C7":
            return (
                "potential spreadsheet defect",
                "D08: repeated conversion plus annual gap",
            )
        if r == 12:
            return policy, "D01: incidentals; populated case also omits rows 25–26"
        if r in (15, 18, 27):
            return defect, "D02: overhead; totals also carry D01 and populated D06"
        if 21 <= r <= 26:
            return policy, "D04: workflow allocation plus annual gap"
    raise AssertionError((i, k))


def annotate(rows, probes, base, reference):
    for row in rows:
        if row[2] != "financial":
            row.extend([""] * 3)
            continue
        i, k = int(row[0][1:3]) - 1, row[4]
        key = i, k
        row.extend(
            [
                base[key],
                reference["trace-fractional"][key],
                reference["trace-populated"][key],
            ]
        )
        if row[12] is not None:
            row[17] = "baseline pair: " + row[17]
            continue
        row[22] = "audit/workbook.py; audit/extend.py; audit/probes.test.tsx"
        if key in probes:
            name, x, y, d, status, method = probes[key]
            if i == 3 and k.startswith("A") and k[1].isdigit():
                x, y = x or "(blank)", y or "(blank)"
                row[16] = "literal flag"
            percent = 100 * d / x if d != "" and x else "undefined"
            row[10:16] = [name, x, y, d, abs(d) if d != "" else "", percent]
            row[17] = method
            row[18:22] = [
                status,
                "",
                "Scenario only; see WHO_PROBES.csv for all observations",
                "Retain regression",
            ]
            if status == "difference":
                row[18], row[20] = explain(i, k)
                row[19], row[21] = (
                    "high",
                    "Follow linked finding in WHO_DISCREPANCIES.md",
                )
            continue
        row[17] = "formula interpreter; no like-for-like app field"
        if i == 2 and k in ("O27", "O28"):
            continue
        row[18] = "missing implementation"
        if i == 12:
            row[20:22] = [
                f"D01: {k} is item {k[1:]} in Annex column {k[0]}; app stores only percentage incidentals",
                "Approve item ledger or compare 146:147 only",
            ]
        elif i == 10:
            row[18] = "unverifiable"
            row[20:22] = [
                f"Inactive price constant {k}; no matching selected import in demo",
                "Supply a fixed selection using this lookup key and verify imported pack price",
            ]
        elif i == 2 and int(k[1:]) in (113, 114):
            row[20:22] = [
                f"{k}: no separate {'repeat' if k.endswith('113') else 'initial'} expenditure field; app reports combined cost",
                "Add split reporting or compare combined row 115",
            ]
        else:
            assert (i == 2 and k[1:] in ("25", "26")) or (i == 6 and k[1:] == "68"), key
            row[19] = "high"
            row[20:22] = [
                f"D06: {k} outside importer range; no line survives isolated import",
                "Extend source range and rerun isolated scenario",
            ]
    financial = [r for r in rows if r[2] == "financial"]
    paired = [r for r in financial if r[12] is not None]
    assert len(paired) == 1713
    print(
        "Combined coverage",
        len(paired),
        len({r[1] for r in paired}),
        Counter(r[18] for r in financial),
    )


def populated(model):
    """Financial stress ledger. Leave workflow volumes and scientific inputs fixed."""
    edits = []
    # Give the second slot a financial price while retaining its original volume.
    edits.append([2, "J15", 100])
    edits.append([2, "J16", 100])

    def row(i, r, **fields):
        edits.extend([i, col + str(r), v] for col, v in fields.items())

    for r in range(5, 100):
        # Leave active lookups and recommended counts in place.
        if r > 43:
            row(3, r, G=f"Asset {r}", J=100 + r / 10)
        row(3, r, I=1, L=8, P=0.75, M=1, B="Yes", C="Yes", D="No", E="No", F="No")
    for r in [*range(7, 15), *range(17, 27), *range(29, 106)]:
        if r <= 24 or 29 <= r <= 57:
            # Re-use a valid existing key. This intentionally tests duplicates.
            row(2, r, H=model.boundary[2, "H7" if r <= 24 else "H29"])
        else:
            row(2, r, H=f"Purchase {r}", J=70 + r / 10)
        row(2, r, I=1, B="Yes", C="Yes", D="No", E="No", F="No")
    for r in range(5, 37):
        row(4, r, B=f"Salary {r}", C=10000 + r, D=0.25)
    for r in range(7, 33):
        row(5, r, B=f"Facility {r}", C=r + 0.25)
    for r in range(25, 44):
        row(5, r, E=f"Freight {r}", G=10 + r, H=0.5)
    for r in range(7, 22):
        # Reuse the first line's fixed cloud allocation basis.
        row(
            6,
            r,
            A=f"Cloud {r}",
            C=20 + r,
            D=1,
            E=model.boundary[6, "E7"],
            F=model.boundary[6, "F7"],
        )
    for r in range(28, 69):
        row(6, r, A=f"Hardware {r}", C=500 + r, D=1, E=0.75, G=5)
    for r in range(5, 21):
        row(7, r, B=f"Quality {r}", C=250 + r, D=1, E=0.75)
    return edits


def evaluate(model, edits):
    results = model.run(edits)
    # Hand the same mutations and freshly computed financial caches to SheetJS.
    changes = {(i, k): v for i, k, v in edits}
    for key, v in results.items():
        if v != model.boundary.get(key) and v not in ("#VALUE!", "#DIV/0!"):
            changes[key] = v
    return results, [[i, k, v] for (i, k), v in changes.items()]


def instrument(payload):
    with TemporaryDirectory() as tmp:
        path = Path(tmp) / "scenarios.json"
        path.write_text(json.dumps(payload))
        subprocess.run(
            ["node", "node_modules/vitest/vitest.mjs", "run", "audit/probes.test.tsx"],
            env={**os.environ, "WHO_PROBES": str(path)},
            check=True,
        )
        return json.loads(Path(str(path) + ".out").read_text())


def normalized(value):
    return 0 if value in (None, "") else value


def compare(x, y, near):
    if x == y:
        return "exact match"
    if isinstance(x, (float, int)) and isinstance(y, (float, int)) and near(y, x):
        return "rounding within tolerance"
    return "difference"


def scenario_component(key, data, edits, model):
    address = {
        "equipment": (3, "Q107"),
        "adminCost": (4, "C41"),
        "facility": (5, "G9"),
        "transport": (5, "G45"),
        "bioinformaticsCloud": (6, "G23"),
        "bioinformaticsInhouse": (6, "I70"),
        "qms": (7, "F24"),
    }
    if key == "personnel":
        return sum(data[4, "E" + str(r)] for r in range(5, 37))
    if key == "training":
        return normalized(
            next(
                (v for i, k, v in edits if (i, k) == (4, "E41")),
                model.boundary[4, "E41"],
            )
        )
    if key == "consumables":
        return sum(
            data[2, "K" + str(r)]
            for r in [*range(7, 15), *range(17, 27), *range(29, 106)]
        )
    return data[address[key]]


def extend(rows, books, cache, obs, write, near):
    keys = [(int(r[0][1:3]) - 1, r[4]) for r in rows if r[2] == "financial"]
    model = Model(books[1].worksheets, cache, keys)
    base = model.run()
    for key, x in base.items():
        cached = model.boundary.get(key)
        assert compare(normalized(x), normalized(cached), near) != "difference", (
            key,
            x,
            cached,
        )
    stress = populated(model)
    scenarios = {
        "trace-demo": [[2, "O2", 2]],
        "trace-fractional": [[2, "O2", 143.5]],
        "trace-populated": [*stress, [2, "O2", 2]],
    }
    for case in obs["cases"]:
        scenarios[case["label"]] = case["edits"]
    for r in (25, 26):
        scenarios[f"isolated purchase {r}"] = [
            [2, f"H{r}", "Audit"],
            [2, f"I{r}", 1],
            [2, f"J{r}", 100],
        ]
    for r in range(22, 33):
        scenarios[f"isolated monthly {r}"] = [[5, f"B{r}", "Audit"], [5, f"C{r}", 100]]
    scenarios["isolated hardware 68"] = [
        [6, "A68", "Audit"],
        [6, "C68", 100],
        [6, "D68", 1],
        [6, "E68", 1],
        [6, "G68", 5],
    ]
    for r in range(132, 146):
        scenarios[f"Annex 3 price +1 row {r}"] = [
            [12, f"J{r}", model.boundary[12, f"J{r}"] + 1]
        ]
    for r in (52, 66):
        scenarios[f"inactive price +1 row {r}"] = [[10, f"K{r}", base[10, f"K{r}"] + 1]]
    scenarios["baseline"] = []
    reference, payload = {}, {}
    for name, edits in scenarios.items():
        reference[name], payload[name] = evaluate(model, edits)
        assert {
            k for k, v in reference[name].items() if v in ("#VALUE!", "#DIV/0!")
        } == {(2, "O27"), (2, "O28")}, name
    measured = instrument(payload)
    totals = []
    for name, edits in scenarios.items():
        data = reference[name]
        c = measured[name]["costs"]
        assert near(sum(c["workflowBreakdown"].values()), c["total"]), name
        assert near(sum(p["total"] for p in c["perPathogenBreakdown"]), c["total"]), (
            name
        )
        for sheet in (8, 9):
            assert near(data[sheet, "D27"], data[sheet, "D18"]), name
        if name.startswith("trace"):
            rate = {(i, k): v for i, k, v in edits}[2, "O2"]
            assert near(
                data[9, "C7"] - data[9, "D18"], data[8, "D14"] * rate * (rate - 1)
            )
            assert near(measured[name]["lines"]["9:D18"][0], c["total"] * rate)
        case = next((x for x in obs["cases"] if x["label"] == name), None)
        component, delta, app_change = "", "", ""
        if case:
            component = case["component"]
            delta = scenario_component(
                component, data, edits, model
            ) - scenario_component(component, base, [], model)
            app_change = c[component] - measured["baseline"]["costs"][component]
            assert near(delta, case["referenceDelta"]), (name, delta, case)
            assert near(app_change - delta, case["gap"]), (name, app_change, delta)
        if name.startswith("isolated"):
            assert near(c["total"], obs["c"]["total"]), name
            assert data[8, "D18"] > base[8, "D18"], name
        if name.startswith(("Annex 3", "inactive price")):
            r = int(name.split()[-1])
            component = "incidentals" if name.startswith("Annex") else "libraryPrep"
            delta = data[8, "D18"] - base[8, "D18"]
            app_change = c[component] - obs["c"][component]
            change = 0
            if component == "incidentals":
                for col, qty in (("K", "G"), ("L", "H")):
                    key = 12, f"{col}{r}"
                    units = model.boundary[12, f"{qty}{r}"]
                    assert near(data[key] - base[key], units)
                    change += units
            assert near(delta, change) and near(app_change, 0)
            assert near(c["total"], obs["c"]["total"])
        if name == "trace-populated":
            assert near(c["total"] - data[8, "D18"], -5066.986)
        if name.startswith("age past"):
            assert near(data[8, "C6"] - base[8, "C6"], 99000)
            assert near(c["establishmentCost"] - obs["c"]["establishmentCost"], 99000)
        totals.append(
            [
                name,
                component,
                delta,
                app_change,
                app_change - delta if component else "",
                data[8, "D18"],
                c["total"],
                c["total"] - data[8, "D18"],
                data[8, "C5"],
                c["establishmentCost"],
                data[8, "C6"],
                c["potentialPurchases"],
                data[9, "C7"],
                data[9, "D18"],
                measured[name]["lines"].get("9:D18", [""])[0],
            ]
        )
    write(
        "WHO_SCENARIOS.csv",
        "Case|Component|Workbook change|App change|Gap in changes|Workbook annual|App annual|Annual delta|Workbook establishment|App establishment|Workbook potential|App potential|Workbook local header|Workbook local total|Step 8 local total",
        totals,
    )
    components = []
    for name, data in reference.items():
        costs = measured[name]["costs"]
        for r, fields in enumerate(
            [
                "sequencingReagents libraryPrep consumables incidentals",
                "equipment",
                "bioinformatics",
                "personnel training adminCost",
                "facility transport",
                "qms",
            ],
            12,
        ):
            x = data[8, f"D{r}"]
            y = sum(costs[f] for f in fields.split())
            components.append([name, f"S09-D{r}", fields, x, y, y - x])
        assert near(
            sum(row[-1] for row in components[-6:]), costs["total"] - data[8, "D18"]
        )
    write("WHO_COMPONENTS.csv", "Case|ID|App fields|Workbook|App|Delta", components)
    full = []
    results = {}
    for name in ("trace-demo", "trace-fractional", "trace-populated"):
        for key, x in reference[name].items():
            i, k = key
            y, method = measured[name]["lines"].get(f"{i}:{k}", [None, ""])
            if y is None:
                continue
            if k.startswith("A") and i == 3 and k[1].isdigit():
                x = x or ""
            else:
                x = normalized(x)
            status = compare(x, y, near)
            diff = (
                y - x
                if isinstance(y, (float, int)) and isinstance(x, (float, int))
                else ""
            )
            classification, reason = (
                explain(i, k) if status == "difference" else (status, "")
            )
            full.append(
                [name, f"S{i + 1:02}-{k}", x, y, diff, classification, method, reason]
            )
            if key not in results or (not results[key][1] and x):
                results[key] = (name, x, y, diff, status, method)
    write(
        "WHO_PROBES.csv",
        "Case|ID|Recalculated|Observed|Delta|Status|Method|Finding",
        full,
    )
    print("Observed probes:", Counter((a[0], a[5]) for a in full))
    print(
        "Remaining:",
        Counter(
            (i, "".join(x for x in k if x.isalpha()))
            for i, k in keys
            if (i, k) not in results
        ),
    )
    return results, base, reference
