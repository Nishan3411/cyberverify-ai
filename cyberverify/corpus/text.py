"""Text cleaning, sentence splitting and passage segmentation.

A block is a paragraph, or a list item written as "- item". Keeping list markers matters
later: "Do not use the following:" followed by a list only makes sense if each item can be
traced back to its lead-in sentence (see `evidence_units`).
"""

from __future__ import annotations

import re
from dataclasses import dataclass

MIN_CHARS, TARGET_CHARS, MAX_CHARS = 120, 900, 1500

_INVISIBLE = re.compile(r"[\u200b\u200c\u200d\ufeff\u00ad]")
_SPACE = re.compile(r"\s+")
_MD_IMAGE = re.compile(r"!\[([^\]]*)\]\([^)]*\)")
_MD_FOOTNOTE = re.compile(r"\s*\[\[\d+\]\]\(#[^)]*\)|\s*\[\^\w+\]")
_MD_LINK = re.compile(r"\[([^\]]+)\]\((?:[^()]|\([^)]*\))*\)")
_MD_REF_LINK = re.compile(r"\[([^\]]+)\]\[[^\]]*\]")
_HTML_TAG = re.compile(r"</?[a-zA-Z][^>]*>")
# Do not split after common abbreviations, single initials or "v1."-style versions.
_SENTENCE = re.compile(
    r"(?<=[.!?])(?<!\be\.g\.)(?<!\bi\.e\.)(?<!\betc\.)(?<!\bvs\.)(?<!\bcf\.)(?<!\bSec\.)(?<!\bNo\.)(?<!\bv\d\.)"
    r"[\"')\]]?\s+(?=[A-Z0-9\"'(\[])"
)


def clean(text: str) -> str:
    """Collapse whitespace and drop invisible characters; never touch case, numbers or negation."""
    return _SPACE.sub(" ", _INVISIBLE.sub("", text.replace("\u00a0", " "))).strip()


def clean_markdown(text: str) -> str:
    """Reduce inline Markdown to the text a reader sees."""
    text = _MD_FOOTNOTE.sub("", _MD_IMAGE.sub("", text))
    text = _MD_LINK.sub(r"\1", text)
    text = _MD_REF_LINK.sub(r"\1", text)
    text = text.replace("`", "")
    text = re.sub(r"(\*\*|__)(?=\S)(.+?)(?<=\S)\1", r"\2", text)
    text = re.sub(r"(?<![\w*])[*_](?=\S)([^*_]+?)(?<=\S)[*_](?![\w*])", r"\1", text)
    text = _HTML_TAG.sub(" ", text)
    return clean(text)


def sentences(text: str) -> list[str]:
    return [part.strip() for part in _SENTENCE.split(text) if part and part.strip()]


def segment(blocks: list[str]) -> list[str]:
    """Group blocks into passages of roughly TARGET_CHARS without exceeding MAX_CHARS.

    A lead-in ending in ":" is never left at the end of a passage without its list.
    """
    pieces: list[str] = []
    for block in blocks:
        block = block.strip()
        if not block:
            continue
        if len(block) <= MAX_CHARS:
            pieces.append(block)
            continue
        current = ""
        for sentence in sentences(block):
            for chunk in _hard_wrap(sentence):
                if current and len(current) + 1 + len(chunk) > TARGET_CHARS:
                    pieces.append(current)
                    current = chunk
                else:
                    current = f"{current} {chunk}".strip()
        if current:
            pieces.append(current)

    passages: list[list[str]] = [[]]
    size = 0
    for piece in pieces:
        full = size + len(piece) > TARGET_CHARS and size >= MIN_CHARS
        if passages[-1] and (full or size + len(piece) + 1 > MAX_CHARS):
            carry: list[str] = []
            if passages[-1][-1].endswith(":") and len(passages[-1]) > 1:
                carry = [passages[-1].pop()]
            elif piece.startswith("- "):
                lead = _lead_in(passages[-1])
                carry = [lead] if lead and len(lead) + len(piece) < MAX_CHARS else []
            passages.append(carry)
            size = sum(len(p) + 1 for p in carry)
        passages[-1].append(piece)
        size += len(piece) + 1

    result = ["\n".join(p) for p in passages if p]
    if len(result) > 1 and len(result[-1]) < MIN_CHARS and len(result[-2]) + len(result[-1]) < MAX_CHARS:
        tail = result.pop()
        result[-1] = f"{result[-1]}\n{tail}"
    return result


def _hard_wrap(sentence: str) -> list[str]:
    if len(sentence) <= MAX_CHARS:
        return [sentence]
    out, current = [], ""
    for word in sentence.split(" "):
        while len(word) > MAX_CHARS:
            out.append(word[:MAX_CHARS])
            word = word[MAX_CHARS:]
        if len(current) + 1 + len(word) > MAX_CHARS:
            out.append(current)
            current = word
        else:
            current = f"{current} {word}".strip()
    return [*out, current] if current else out


def _lead_in(blocks: list[str]) -> str | None:
    """The ':'-terminated sentence that introduces the list currently being written."""
    for block in reversed(blocks):
        if block.startswith("- "):
            continue
        return block if block.endswith(":") and len(block) < 400 else None
    return None


@dataclass(frozen=True)
class Unit:
    """One statement of a passage: `text` is what the NLI model reads, `quote` is verbatim."""

    text: str
    quote: str


def evidence_units(passage: str) -> list[Unit]:
    """Split a passage into self-contained statements.

    Each sentence is one unit. List items are read together with their lead-in, otherwise
    "- MD5" under "Avoid the following algorithms:" would look like a recommendation.
    """
    units: list[Unit] = []
    lead: str | None = None
    for block in passage.split("\n"):
        if block.startswith("- "):
            body = block[2:].strip()
            units.append(Unit(f"{lead} {body}" if lead else body, body))
            continue
        parts = sentences(block)
        units.extend(Unit(p, p) for p in parts if len(p) > 15)
        lead = parts[-1] if parts and parts[-1].endswith(":") else None
    return units


def windows(units: list[Unit]) -> list[tuple[str, range]]:
    """Every unit with its neighbours, up to three statements. Used by the model comparison."""
    spans = [range(max(0, i - 1), min(len(units), i + 2)) for i in range(len(units))]
    return [(" ".join(units[j].text for j in span), span) for span in dict.fromkeys(spans)]
