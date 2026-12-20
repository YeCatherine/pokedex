"""Read one string field out of a JSON object while the object is still arriving.

The answer model replies with structured output, {"answer": "...", "cited": [...]},
so the reply can be checked before it is shown. Streaming that reply would show
raw JSON; this reads only the "answer" string, decoding JSON escapes, and hands
back the new characters each time a piece arrives. Escapes split across pieces
(a backslash at the end of one, the rest in the next) are held until complete.
"""

from __future__ import annotations

import json
import re

_SIMPLE = {'"': '"', "\\": "\\", "/": "/", "b": "\b", "f": "\f", "n": "\n", "r": "\r", "t": "\t"}


class JsonStringField:
    def __init__(self, field: str) -> None:
        self._start = re.compile(r'"' + re.escape(field) + r'"\s*:\s*"')
        self._seen = ""  # raw text before the value starts
        self._pending = ""  # an escape not yet complete
        self._high: int | None = None  # first half of a surrogate pair
        self.started = False
        self.done = False

    def feed(self, piece: str) -> str:
        """The newly decoded characters of the field (empty when none)."""
        if self.done:
            return ""
        if not self.started:
            self._seen += piece
            match = self._start.search(self._seen)
            if not match:
                return ""
            self.started = True
            piece, self._seen = self._seen[match.end() :], ""
        out: list[str] = []
        text = self._pending + piece
        self._pending = ""
        i = 0
        while i < len(text):
            ch = text[i]
            if ch == '"':
                self.done = True
                break
            if ch != "\\":
                out.append(ch)
                i += 1
                continue
            if i + 1 >= len(text):
                self._pending = text[i:]
                break
            kind = text[i + 1]
            if kind != "u":
                out.append(_SIMPLE.get(kind, kind))
                i += 2
                continue
            if i + 6 > len(text):
                self._pending = text[i:]
                break
            unit = int(text[i + 2 : i + 6], 16)
            i += 6
            if 0xD800 <= unit <= 0xDBFF:
                self._high = unit
                continue
            if 0xDC00 <= unit <= 0xDFFF and self._high is not None:
                out.append(chr(0x10000 + ((self._high - 0xD800) << 10) + (unit - 0xDC00)))
                self._high = None
                continue
            out.append(chr(unit))
        return "".join(out)


def parse_complete(raw: str) -> dict:
    """The whole reply, once it has all arrived."""
    return json.loads(raw)
