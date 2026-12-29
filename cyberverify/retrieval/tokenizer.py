"""Conservative tokenizer shared by documents and queries.

Extends the tokenizer of the earlier FinalYear repository. Technical tokens stay whole
("sha-256", "cwe-89", "tls 1.3"); hyphenated tokens also emit their parts, so "cross-site"
matches "cross site". Only function words are removed. Negations are kept.
"""

from __future__ import annotations

import re
import unicodedata

_TOKEN = re.compile(r"[^\W_]+(?:[-./][^\W_]+)*")
_POSSESSIVE = re.compile(r"['’]s\b")
STOPWORDS = frozenset(
    "a an and are as at be been being but by can could did do does for from had has have if in into is it its itself "
    "may might of on or our shall should so such than that the their them then there these they this those to was "
    "we were what when where which who will with would you your".split()
)


def _stem(token: str) -> str:
    """Strip plural endings. Deliberately weak: a wrong merge costs more than a miss."""
    if len(token) > 4 and token.isalpha():
        if token.endswith("ies"):
            return token[:-3] + "y"
        if token.endswith(("sses", "shes", "ches", "xes")):
            return token[:-2]
        if token.endswith("s") and not token.endswith(("ss", "us", "is")):
            return token[:-1]
    return token


def tokenize(text: str) -> list[str]:
    text = _POSSESSIVE.sub("", unicodedata.normalize("NFKC", text).lower())
    tokens: list[str] = []
    for match in _TOKEN.findall(text):
        if match in STOPWORDS:
            continue
        tokens.append(_stem(match))
        if "-" in match or "/" in match:
            tokens.extend(_stem(part) for part in re.split(r"[-/]", match) if len(part) > 1 and part not in STOPWORDS)
    return tokens
