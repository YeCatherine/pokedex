"""Reading an uploaded catalogue: CSV or JSON, within fixed limits."""

from __future__ import annotations

import csv
import io
import json
from typing import Literal

from pydantic import BaseModel

#: Limits for one upload (documented in docs/custom-catalogue.md).
MAX_BYTES = 1_000_000
MAX_ROWS = 5_000
MAX_COLUMNS = 40
MAX_CELL_CHARS = 2_000
#: Row errors listed in a response; the count covers all of them.
MAX_ERRORS_LISTED = 50

Format = Literal["csv", "json"]
BOM = chr(0xFEFF)


class RowError(BaseModel):
    """A problem with one row (1-based, counting data rows, not the CSV header)."""

    row: int
    column: str | None = None
    message: str
    #: "skipped": the row is not in the index; "kept": the row is in, without that value.
    action: Literal["skipped", "kept"]


class CatalogueFileError(Exception):
    """The whole file is unusable; status 413 (too large) or 422."""

    def __init__(self, code: str, message: str, status: int = 422) -> None:
        super().__init__(message)
        self.code, self.message, self.status = code, message, status


def sniff(content: str) -> Format:
    return "json" if content.lstrip(BOM).lstrip()[:1] in ("[", "{") else "csv"


def _cell(value: object) -> str | None:
    """A JSON value as text; lists become comma-separated text; objects are refused (None)."""
    if value is None:
        return ""
    if isinstance(value, bool):
        return "yes" if value else "no"
    if isinstance(value, int | float | str):
        return str(value).strip()
    if isinstance(value, list) and all(isinstance(v, int | float | str) for v in value):
        return ", ".join(str(v) for v in value)
    return None


def _json_records(content: str) -> tuple[list[str], list[dict[str, str]], list[RowError]]:
    try:
        data = json.loads(content)
    except ValueError as e:
        raise CatalogueFileError("not_json", f"The file is not valid JSON: {e}.") from e
    if isinstance(data, dict):
        lists = [v for v in data.values() if isinstance(v, list)]
        data = lists[0] if len(lists) == 1 else None
    if not isinstance(data, list):
        raise CatalogueFileError("not_a_list", "JSON must be a list of objects, or an object with one list.")
    columns: list[str] = []
    records: list[dict[str, str]] = []
    errors: list[RowError] = []
    for n, item in enumerate(data, 1):
        if not isinstance(item, dict):
            errors.append(RowError(row=n, message="This row is not an object.", action="skipped"))
            records.append({})
            continue
        row: dict[str, str] = {}
        for key, value in item.items():
            key = str(key).strip()
            if key not in columns:
                columns.append(key)
            text = _cell(value)
            if text is None:
                errors.append(
                    RowError(row=n, column=key, message="Nested objects are not supported.", action="kept")
                )
                continue
            row[key] = text
        records.append(row)
    return columns, records, errors


def _csv_records(content: str) -> tuple[list[str], list[dict[str, str]], list[RowError]]:
    reader = csv.reader(io.StringIO(content))
    try:
        header = next(reader)
    except StopIteration as e:
        raise CatalogueFileError("empty", "The file is empty.") from e
    columns = [h.strip() for h in header]
    if len(set(columns)) != len(columns) or not all(columns):
        raise CatalogueFileError("bad_header", "Every column needs a name, and names must not repeat.")
    records: list[dict[str, str]] = []
    errors: list[RowError] = []
    for cells in reader:
        if not any(c.strip() for c in cells):
            continue
        n = len(records) + 1
        if len(cells) != len(columns):
            errors.append(
                RowError(
                    row=n,
                    message=f"This row has {len(cells)} values; the header has {len(columns)}.",
                    action="skipped",
                )
            )
            records.append({})
            continue
        records.append(dict(zip(columns, (c.strip() for c in cells), strict=True)))
    return columns, records, errors


def read_records(
    content: str, fmt: Format | None = None
) -> tuple[list[str], list[dict[str, str]], list[RowError]]:
    """The columns, one dict of text per row ({} for an unreadable row), and the row errors so far."""
    size = len(content.encode())
    if size > MAX_BYTES:
        raise CatalogueFileError(
            "too_large", f"The file is {size:,} bytes; the limit is {MAX_BYTES:,} bytes.", status=413
        )
    content = content.lstrip(BOM)
    if not content.strip():
        raise CatalogueFileError("empty", "The file is empty.")
    fmt = fmt or sniff(content)
    columns, records, errors = _json_records(content) if fmt == "json" else _csv_records(content)
    if not records:
        raise CatalogueFileError("no_rows", "The file has no rows.")
    if len(records) > MAX_ROWS:
        raise CatalogueFileError(
            "too_many_rows", f"The file has {len(records):,} rows; the limit is {MAX_ROWS:,}."
        )
    if len(columns) > MAX_COLUMNS:
        raise CatalogueFileError(
            "too_many_columns", f"The file has {len(columns)} columns; the limit is {MAX_COLUMNS}."
        )
    for n, row in enumerate(records, 1):
        for key, value in row.items():
            if len(value) > MAX_CELL_CHARS:
                row[key] = value[:MAX_CELL_CHARS]
                errors.append(
                    RowError(
                        row=n, column=key, message=f"Cut to {MAX_CELL_CHARS:,} characters.", action="kept"
                    )
                )
    return columns, records, errors
