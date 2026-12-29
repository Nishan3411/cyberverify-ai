"""Cleaning, segmentation, parsers and guarded downloads."""

import io
import json
import zipfile

import httpx
import pytest

from cyberverify.corpus import fetch, parsers
from cyberverify.corpus.build import load_corpus, to_passages, write_corpus
from cyberverify.corpus.text import MAX_CHARS, clean, clean_markdown, evidence_units, segment, sentences, windows


def test_clean_keeps_case_numbers_and_negation():
    assert clean("Do\u00a0NOT  use\n\tTLS 1.0\u200b ") == "Do NOT use TLS 1.0"


def test_clean_markdown_leaves_what_a_reader_sees():
    text = "Use **Argon2id** with `m=19456` ([source](https://x.org/a_(b))) and ![logo](x.png) *not* MD5[[1]](#footnote-1).<br>"
    assert clean_markdown(text) == "Use Argon2id with m=19456 (source) and not MD5."


def test_sentences_do_not_break_inside_abbreviations_or_versions():
    assert sentences("Use TLS, e.g. TLS 1.3. Avoid MD5. See v2. Final edition.") == ["Use TLS, e.g. TLS 1.3.", "Avoid MD5.", "See v2. Final edition."]


def test_segment_respects_the_limit_and_loses_no_text():
    blocks = [f"Sentence number {i} explains one rule in some detail." for i in range(120)]
    parts = segment([" ".join(blocks[:60]), *blocks[60:]])
    assert all(len(p) <= MAX_CHARS for p in parts)
    assert all(any(b in p for p in parts) for b in blocks)


def test_segment_repeats_the_lead_in_when_a_list_is_split():
    parts = segment(["Never use these algorithms:"] + [f"- Algorithm {i} " + "x" * 200 for i in range(10)])
    assert len(parts) > 1
    assert all(p.startswith("Never use these algorithms:") for p in parts)


def test_list_items_are_read_with_their_lead_in_but_quoted_verbatim():
    units = evidence_units("Avoid the following algorithms:\n- MD5\n- SHA-1")
    assert [(u.text, u.quote) for u in units[1:]] == [
        ("Avoid the following algorithms: MD5", "MD5"), ("Avoid the following algorithms: SHA-1", "SHA-1"),
    ]


def test_windows_cover_neighbours_without_duplicates():
    units = evidence_units("First sentence is here. Second sentence is here. Third sentence is here. Fourth sentence is here.")
    assert [list(span) for _, span in windows(units)] == [[0, 1], [0, 1, 2], [1, 2, 3], [2, 3]]
    assert len(windows(units[:1])) == 1


def test_markdown_sections_have_deep_links_and_no_code():
    raw = "# Password Storage\n\nIntro text here.\n\n## Hashing\n\n### Argon2id\n\nUse Argon2id.\n\n```python\nhash = md5(p)\n```\n\n- item one\n  wrapped\n\n## References\n\n- [x](y)\n"
    doc = parsers.parse_markdown(raw, doc_id="owasp:P", source="owasp", url="https://x.org/P.html", fallback_title="P")
    assert doc.title == "Password Storage"
    assert [s.heading for s in doc.sections] == ["Introduction", "Hashing > Argon2id"]
    assert doc.sections[1].url == "https://x.org/P.html#argon2id"
    assert doc.sections[1].blocks == ["Use Argon2id.", "- item one wrapped"]


def test_deprecated_markdown_is_dropped():
    assert parsers.parse_markdown("# DEPRECATED: Old\n\nText body.", doc_id="a:b", source="owasp", url="u", fallback_title="f") is None


def test_nist_html_skips_navigation_and_keeps_anchors():
    raw = '<nav><p>Menu</p></nav><main><h1>Passwords</h1><h2 id="s1">Length</h2><p>At least <b>15</b> characters.</p><ul><li>No hints</li></ul><script>x()</script></main>'
    doc = parsers.parse_nist_html(raw, doc_id="nist-800-63b:a", source="nist-800-63b", url="https://n.gov/a/")
    assert doc.sections[0].url == "https://n.gov/a/#s1"
    assert doc.sections[0].blocks == ["At least 15 characters.", "- No hints"]


def test_oscal_fills_parameters_and_drops_withdrawn_controls():
    control = {
        "id": "ac-7", "title": "Unsuccessful Logon Attempts", "params": [{"id": "p1", "label": "number"}],
        "props": [{"name": "label", "value": "AC-7"}],
        "parts": [{"name": "statement", "prose": "Limit attempts to {{ insert: param, p1 }}."}, {"name": "assessment-objective", "prose": "skip me"}],
    }
    gone = {"id": "ac-13", "title": "Old", "props": [{"name": "status", "value": "withdrawn"}], "parts": control["parts"]}
    docs = parsers.parse_oscal(json.dumps({"catalog": {"groups": [{"controls": [control, gone]}]}}), source="nist-800-53", title="NIST SP 800-53", url="u")
    assert [d.doc_id for d in docs] == ["nist-800-53:ac-7"]
    assert docs[0].sections[0].blocks == ["Limit attempts to [organization-defined number]."]
    assert len(docs[0].sections) == 1


CWE = b"""<Weakness_Catalog xmlns="http://cwe.mitre.org/cwe-7" xmlns:xhtml="http://www.w3.org/1999/xhtml"><Weaknesses>
<Weakness ID="89" Name="SQL Injection" Status="Stable"><Description>Input changes the query.</Description>
<Common_Consequences><Consequence><Scope>Integrity</Scope><Note>Data can be changed.</Note></Consequence></Common_Consequences>
<Potential_Mitigations><Mitigation><Description><xhtml:p>Use parameters:</xhtml:p><xhtml:ul><xhtml:li>bind</xhtml:li></xhtml:ul></Description></Mitigation></Potential_Mitigations>
</Weakness><Weakness ID="1" Name="Old" Status="Deprecated"><Description>Gone.</Description></Weakness></Weaknesses></Weakness_Catalog>"""


def test_cwe_xml_keeps_active_entries_with_their_fields():
    (doc,) = parsers.parse_cwe(CWE)
    assert doc.title == "CWE-89: SQL Injection"
    assert {s.heading: s.blocks for s in doc.sections} == {
        "Description": ["Input changes the query."], "Common Consequences": ["Integrity: Data can be changed."],
        "Potential Mitigations": ["Use parameters:", "- bind"],
    }


def test_corpus_is_deterministic_and_drops_duplicates(tmp_path):
    section = parsers.Section("Description", "https://x.org", ["The same sentence appears in two different entries."])
    docs = [parsers.Document(f"cwe:{i}", "cwe", f"CWE-{i}: X", "https://x.org", [section]) for i in (1, 2)]
    passages = to_passages(docs)
    assert [p["id"] for p in passages] == ["cwe:1#001"]
    first = write_corpus(passages, tmp_path / "a.jsonl", tmp_path / "a.json")
    second = write_corpus(to_passages(docs), tmp_path / "b.jsonl", tmp_path / "b.json")
    assert first["sha256"] == second["sha256"]
    assert load_corpus(tmp_path / "a.jsonl") == passages


def client(handler) -> httpx.Client:
    return httpx.Client(transport=httpx.MockTransport(handler))


def test_download_refuses_http_large_and_empty_bodies(monkeypatch):
    monkeypatch.setattr(fetch.time, "sleep", lambda _: None)
    with pytest.raises(ValueError, match="https"):
        fetch.download(client(lambda r: httpx.Response(200)), "http://example.org/x")
    with pytest.raises(ValueError, match="larger"):
        fetch.download(client(lambda r: httpx.Response(200, content=b"x" * 50)), "https://example.org/x", max_bytes=10)
    with pytest.raises(ValueError, match="empty"):
        fetch.download(client(lambda r: httpx.Response(200)), "https://example.org/x")


def test_download_retries_server_errors_but_not_404(monkeypatch):
    monkeypatch.setattr(fetch.time, "sleep", lambda _: None)
    calls = []

    def flaky(request):
        calls.append(1)
        return httpx.Response(500 if len(calls) < 3 else 200, content=b"ok")

    assert fetch.download(client(flaky), "https://example.org/x") == b"ok"
    calls.clear()

    def missing(request):
        calls.append(1)
        return httpx.Response(404)

    with pytest.raises(RuntimeError, match="404"):
        fetch.download(client(missing), "https://example.org/x")
    assert len(calls) == 1


def test_lock_file_detects_changed_content(tmp_path):
    lock = fetch.LockFile(tmp_path / "lock.json")
    lock.verify("a.md", "https://x.org/a", b"one")
    lock.save()
    again = fetch.LockFile(tmp_path / "lock.json")
    again.verify("a.md", "https://x.org/a", b"one")
    with pytest.raises(fetch.ChecksumMismatch):
        again.verify("a.md", "https://x.org/a", b"two")


def test_zip_reader_wants_exactly_one_small_xml():
    def archive(**files):
        buffer = io.BytesIO()
        with zipfile.ZipFile(buffer, "w") as zf:
            for name, data in files.items():
                zf.writestr(name.replace("_", "."), data)
        return buffer.getvalue()

    assert fetch.read_single_xml(archive(a_xml="<x/>")) == b"<x/>"
    with pytest.raises(ValueError, match="exactly one"):
        fetch.read_single_xml(archive(a_xml="<x/>", b_xml="<y/>"))
    with pytest.raises(ValueError, match="too large"):
        fetch.read_single_xml(archive(a_xml="x" * 100), max_bytes=10)
