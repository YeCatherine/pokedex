"""Column mapping: which column is the id, the name, searchable text, numbers and categories.

Inferred from the file (names first, then what the values look like) and
returned to the person, who can send it back edited. Building the items
validates every row against the mapping and reports each problem by row.
"""

from __future__ import annotations

import re
from dataclasses import dataclass

from pydantic import BaseModel, Field

from .load import CatalogueFileError, RowError

ID_HINTS = ("id", "sku", "code", "key", "ref", "uid")
NAME_HINTS = ("name", "title", "product", "product_name", "item", "item_name", "label")
_NUMBER = re.compile(r"^[-+]?\d[\d,]*(?:\.\d+)?$|^[-+]?\.\d+$")
#: A numeric column: at least this share of its non-empty values are numbers.
NUMERIC_SHARE = 0.8
#: A categorical column: short values (on average) and few distinct ones.
CATEGORY_MAX_LENGTH = 32
CATEGORY_MAX_DISTINCT = 30


class ColumnMapping(BaseModel):
    model_config = {"extra": "forbid"}

    #: Unique id column; none means the row number is the id.
    id: str | None = None
    name: str
    text: list[str] = Field(default_factory=list)
    numeric: list[str] = Field(default_factory=list)
    categorical: list[str] = Field(default_factory=list)

    def columns(self) -> list[str]:
        return [c for c in [self.id, self.name, *self.text, *self.numeric, *self.categorical] if c]


def number(value: str) -> float | None:
    """A plain number ("1,299", "-5", "0.45"); anything else is None."""
    value = value.strip()
    return float(value.replace(",", "")) if _NUMBER.match(value) else None


def _key(column: str) -> str:
    return re.sub(r"[^a-z0-9]+", "_", column.lower()).strip("_")


def infer_mapping(columns: list[str], records: list[dict[str, str]]) -> ColumnMapping:
    """Names first (id, sku, name, title...), then what the values look like."""
    rows = [r for r in records if r]
    values = {c: [r.get(c, "") for r in rows] for c in columns}
    filled = {c: [v for v in vs if v] for c, vs in values.items()}

    def numeric(c: str) -> bool:
        vs = filled[c]
        return bool(vs) and sum(number(v) is not None for v in vs) >= NUMERIC_SHARE * len(vs)

    def mostly_unique(c: str) -> bool:
        """Duplicates are reported row by row, so a few do not stop a column being the id."""
        return bool(filled[c]) and len(set(filled[c])) >= 0.8 * len(values[c])

    id_col = next(
        (c for c in columns if (_key(c) in ID_HINTS or _key(c).endswith("_id")) and mostly_unique(c)), None
    )
    rest = [c for c in columns if c != id_col]
    name = next((c for c in rest if _key(c) in NAME_HINTS), None)
    if name is None:
        for c in rest:
            vs = filled[c]
            if vs and not numeric(c) and len(set(vs)) >= 0.9 * len(vs) and sum(map(len, vs)) / len(vs) <= 80:
                name = c
                break
    if name is None:
        raise CatalogueFileError(
            "no_name_column",
            "No column looks like a name. Send a mapping that says which column is the name.",
        )
    out = ColumnMapping(id=id_col, name=name)
    for c in rest:
        if c == name or not filled[c]:
            continue
        if numeric(c):
            out.numeric.append(c)
            continue
        vs = filled[c]
        distinct = len(set(v.lower() for v in vs))
        short = sum(map(len, vs)) / len(vs) <= CATEGORY_MAX_LENGTH
        if short and distinct <= max(2, min(CATEGORY_MAX_DISTINCT, len(rows) // 2)):
            out.categorical.append(c)
        else:
            out.text.append(c)
    return out


def check_mapping(mapping: ColumnMapping, columns: list[str]) -> None:
    unknown = [c for c in mapping.columns() if c not in columns]
    if unknown:
        raise CatalogueFileError(
            "bad_mapping", f"The mapping names columns the file does not have: {unknown}."
        )
    used = mapping.columns()
    twice = sorted({c for c in used if used.count(c) > 1})
    if twice:
        raise CatalogueFileError("bad_mapping", f"Each column can have one role only: {twice}.")


@dataclass(frozen=True)
class Item:
    #: 1-based data row in the file.
    row: int
    id: str
    name: str
    numbers: dict[str, float | None]
    categories: dict[str, str]
    texts: dict[str, str]

    def searchable(self) -> str:
        """What retrieval reads: the name, the category values and the text columns."""
        return " ".join([self.name, *self.categories.values(), *self.texts.values()])

    def fields(self) -> dict[str, str | float | None]:
        return {**self.categories, **self.numbers}


def build_items(records: list[dict[str, str]], mapping: ColumnMapping, errors: list[RowError]) -> list[Item]:
    """Validated items; every problem is appended to `errors` with its row and what was done."""
    items: list[Item] = []
    seen_ids: dict[str, int] = {}
    seen_names: dict[str, int] = {}
    for n, row in enumerate(records, 1):
        if not row:
            continue
        name = row.get(mapping.name, "").strip()
        if not name:
            errors.append(
                RowError(row=n, column=mapping.name, message="The name is missing.", action="skipped")
            )
            continue
        if mapping.id:
            item_id = row.get(mapping.id, "").strip()
            if not item_id:
                errors.append(
                    RowError(row=n, column=mapping.id, message="The id is missing.", action="skipped")
                )
                continue
            if item_id in seen_ids:
                errors.append(
                    RowError(
                        row=n,
                        column=mapping.id,
                        message=f"Duplicate id {item_id!r}: row {seen_ids[item_id]} has it already.",
                        action="skipped",
                    )
                )
                continue
            seen_ids[item_id] = n
        else:
            item_id = str(n)
        numbers: dict[str, float | None] = {}
        for c in mapping.numeric:
            raw = row.get(c, "").strip()
            numbers[c] = number(raw) if raw else None
            if raw and numbers[c] is None:
                errors.append(
                    RowError(row=n, column=c, message=f"{raw!r} is not a number; left empty.", action="kept")
                )
        key = name.lower()
        if key in seen_names:
            errors.append(
                RowError(
                    row=n,
                    column=mapping.name,
                    message=f"Same name as row {seen_names[key]}; shown as {name!r} ({item_id}).",
                    action="kept",
                )
            )
            name = f"{name} ({item_id})"
        seen_names.setdefault(key, n)
        items.append(
            Item(
                row=n,
                id=item_id,
                name=name,
                numbers=numbers,
                categories={c: row.get(c, "").strip() for c in mapping.categorical if row.get(c, "").strip()},
                texts={c: row.get(c, "").strip() for c in mapping.text if row.get(c, "").strip()},
            )
        )
    return items
