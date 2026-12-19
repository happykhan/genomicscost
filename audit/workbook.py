"""Restricted financial expression interpreter for the pinned second edition.

Only the addresses selected by matrix.scope are executable. Other workbook
dependencies are literal or cached boundaries. No Python eval or Excel macros.
"""

import operator
from functools import lru_cache
from itertools import chain

from openpyxl.formula.tokenizer import Tokenizer
from openpyxl.utils.cell import get_column_letter, range_boundaries


class CellError(Exception):
    pass


OPS = {
    "=": operator.eq,
    "<>": operator.ne,
    "<": operator.lt,
    "+": operator.add,
    "-": operator.sub,
    "*": operator.mul,
    "/": operator.truediv,
}
PRECEDENCE = {"=": 1, "<>": 1, "<": 1, "+": 2, "-": 2, "*": 3, "/": 3}


def parse(formula):
    tokens = [t for t in Tokenizer(formula).items if t.type != "WHITE-SPACE"]
    pos = 0

    def expr(minimum=1):
        nonlocal pos
        t = tokens[pos]
        pos += 1
        if t.subtype == "OPEN":
            args = [expr()]
            while tokens[pos].type == "SEP":
                pos += 1
                args.append(expr())
            assert tokens[pos].subtype == "CLOSE"
            pos += 1
            node = args[0] if t.type == "PAREN" else (t.value[:-1], args)
        elif t.subtype == "RANGE":
            node = ("ref", t.value.replace("$", ""))
        elif t.subtype == "NUMBER":
            node = ("const", float(t.value))
        elif t.subtype == "LOGICAL":
            node = ("const", t.value == "TRUE")
        elif t.subtype == "TEXT":
            node = ("const", t.value[1:-1].replace('""', '"'))
        else:
            raise ValueError(t)
        while pos < len(tokens) and tokens[pos].type == "OPERATOR-INFIX":
            op = tokens[pos].value
            if PRECEDENCE[op] < minimum:
                break
            pos += 1
            node = (op, [node, expr(PRECEDENCE[op] + 1)])
        return node

    tree = expr()
    assert pos == len(tokens), formula
    return tree


@lru_cache(None)
def rectangle(addr):
    left, top, right, bottom = range_boundaries(addr)
    return [
        [get_column_letter(c) + str(r) for c in range(left, right + 1)]
        for r in range(top, bottom + 1)
    ]


def number(x):
    if x is None:
        return 0
    if isinstance(x, (int, float)):
        return x
    raise CellError("#VALUE!")


def same(x, y):
    if isinstance(x, str) or isinstance(y, str):
        return (
            str(x if x is not None else "").casefold()
            == str(y if y is not None else "").casefold()
        )
    return number(x) == number(y)


class Model:
    def __init__(self, sheets, cached, financial):
        self.names = [s.title for s in sheets]
        self.boundary = {
            (i, c.coordinate): c.value
            for i, s in enumerate(cached)
            for c in s._cells.values()
            if c.value is not None
        }
        self.trees = {}
        assert sheets[5].tables["Table16"].ref == "E24:I43"
        for i, k in financial:
            raw = sheets[i][k].value
            formula = (
                raw.replace("Table16[[#This Row],[Column1]]", "H" + k[1:])
                .replace("Table16[Annual cost]", "G25:G43")
                .replace("Table16[Column1]", "H25:H43")
            )
            self.trees[i, k] = parse(formula)

    def run(self, edits=()):
        overrides = {(i, k): v for i, k, v in edits}
        values = {}

        def get(i, k):
            key = (i, k)
            if key in overrides:
                return overrides[key]
            if key not in self.trees:
                return self.boundary.get(key)
            if key not in values:
                values[key] = evaluate(i, self.trees[key])
            return values[key]

        def evaluate(i, node):
            op, args = node
            if op == "const":
                return args
            if op == "ref":
                if "!" in args:
                    title, args = args.rsplit("!", 1)
                    i = self.names.index(title.strip("'"))
                if ":" not in args:
                    return get(i, args)
                return [[get(i, k) for k in line] for line in rectangle(args)]
            if op == "IF":
                return evaluate(i, args[1] if evaluate(i, args[0]) else args[2])
            if op == "IFERROR":
                try:
                    return evaluate(i, args[0])
                except CellError:
                    return evaluate(i, args[1])
            a = [evaluate(i, arg) for arg in args]
            if op in ("=", "<>"):
                return same(*a) == (op == "=")
            if op in OPS:
                if op == "/" and number(a[1]) == 0:
                    raise CellError("#DIV/0!")
                return OPS[op](*map(number, a))
            if op == "VLOOKUP":
                key, rows, col, approximate = a
                assert not approximate
                for row in rows:
                    if key is not None and same(row[0], key):
                        return row[int(col) - 1] or 0
                raise CellError("#N/A")

            def flat(x):
                return list(chain.from_iterable(x)) if isinstance(x, list) else [x]

            if op == "SUM":
                return sum(v for x in a for v in flat(x) if isinstance(v, (float, int)))
            if op == "COUNTIF":
                return sum(same(v, a[1]) for v in flat(a[0]))
            if op == "SUMIF":
                return sum(
                    number(v)
                    for label, v in zip(flat(a[0]), flat(a[2]), strict=True)
                    if same(label, a[1])
                )
            if op == "SUMPRODUCT":
                return sum(
                    number(x) * number(y)
                    for x, y in zip(flat(a[0]), flat(a[1]), strict=True)
                )
            raise ValueError(op)

        result = {}
        for key in self.trees:
            try:
                result[key] = get(*key)
            except CellError as exc:
                result[key] = str(exc)
        return result
