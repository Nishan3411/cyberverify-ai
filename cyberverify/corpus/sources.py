"""Catalogue of pinned documents: what to download, from where, and under which licence."""

from __future__ import annotations

from dataclasses import dataclass

from .. import config as c


@dataclass(frozen=True)
class SourceInfo:
    key: str
    name: str
    publisher: str
    license: str
    license_url: str
    version: str
    homepage: str
    attribution: str


SOURCES: dict[str, SourceInfo] = {
    s.key: s
    for s in (
        SourceInfo(
            "owasp", "OWASP Cheat Sheet Series", "OWASP Foundation", c.LICENSE_OWASP,
            "https://creativecommons.org/licenses/by-sa/4.0/", f"git {c.OWASP_COMMIT[:10]}",
            "https://cheatsheetseries.owasp.org/",
            "OWASP Cheat Sheet Series, CC BY-SA 4.0. Text was split into passages and Markdown was removed.",
        ),
        SourceInfo(
            "cwe", "Common Weakness Enumeration", "The MITRE Corporation", c.LICENSE_CWE,
            "https://cwe.mitre.org/about/termsofuse.html", f"CWE {c.CWE_VERSION}", "https://cwe.mitre.org/",
            "CWE is a trademark of The MITRE Corporation. Copyright 2006-2026, The MITRE Corporation.",
        ),
        SourceInfo(
            "nist-800-53", "NIST SP 800-53 Rev. 5", "NIST", c.LICENSE_USGOV,
            "https://github.com/usnistgov/oscal-content/blob/main/LICENSE.md", f"OSCAL git {c.NIST_OSCAL_COMMIT[:10]}",
            "https://csrc.nist.gov/pubs/sp/800/53/r5/upd1/final",
            "NIST SP 800-53 Rev. 5, Security and Privacy Controls. Not subject to copyright in the United States.",
        ),
        SourceInfo(
            "nist-800-218", "NIST SP 800-218 (SSDF)", "NIST", c.LICENSE_USGOV,
            "https://github.com/usnistgov/oscal-content/blob/main/LICENSE.md", f"OSCAL git {c.NIST_OSCAL_COMMIT[:10]}",
            "https://csrc.nist.gov/pubs/sp/800/218/final",
            "NIST SP 800-218, Secure Software Development Framework. Not subject to copyright in the United States.",
        ),
        SourceInfo(
            "nist-800-63b", "NIST SP 800-63B-4", "NIST", c.LICENSE_USGOV,
            "https://www.nist.gov/open/license", f"git {c.NIST_63_COMMIT[:10]}",
            "https://pages.nist.gov/800-63-4/sp800-63b.html",
            "NIST SP 800-63B-4, Authentication and Authenticator Management. Not subject to copyright in the United States.",
        ),
        SourceInfo(
            "gsa-https", "The HTTPS-Only Standard", "US CIO Council / GSA", c.LICENSE_CC0,
            "https://github.com/GSA/https/blob/master/LICENSE.md", f"git {c.GSA_HTTPS_COMMIT[:10]}",
            "https://github.com/GSA/https",
            "The HTTPS-Only Standard, US CIO Council and GSA. CC0 1.0.",
        ),
    )
}

# Not reference guidance: payload listings, index pages and stubs that only point elsewhere.
OWASP_EXCLUDED = frozenset({"XSS_Filter_Evasion_Cheat_Sheet"})

NIST_63B_SECTIONS = (
    "introduction", "aal", "authenticators", "events", "session", "security", "privacy", "passwords", "syncable",
    "glossary",
)
GSA_PAGES = ("apis", "certificates", "everything", "faq", "guide", "hsts", "index", "mixed-content", "sni", "technical")

RAW = "https://raw.githubusercontent.com"
CWE_URL = f"https://cwe.mitre.org/data/xml/cwec_v{c.CWE_VERSION}.xml.zip"
OSCAL_BASE = f"{RAW}/usnistgov/oscal-content/{c.NIST_OSCAL_COMMIT}/nist.gov"
OSCAL_FILES = {
    "nist-800-53": f"{OSCAL_BASE}/SP800-53/rev5/json/NIST_SP-800-53_rev5_catalog.json",
    "nist-800-218": f"{OSCAL_BASE}/SP800-218/ver1/json/NIST_SP800-218_ver1_catalog.json",
}

# First match wins, so specific topics come before broad ones.
TOPIC_RULES: tuple[tuple[str, tuple[str, ...]], ...] = (
    ("AI security", ("llm", "_ai_", "ai_", "ai-powered", "rag_", "mcp_", "agent")),
    ("Injection", ("injection", "query parameter", "xpath", "ldap", "sql", "os command", "expression language")),
    ("Cross-site scripting", ("xss", "cross-site scripting", "cross site scripting", "dom clobbering", "content security policy")),
    ("CSRF and SSRF", ("request forgery", "csrf", "ssrf")),
    ("Passwords", ("password",)),
    ("Sessions and cookies", ("session", "cookie")),
    ("Authentication", ("authenticat", "credential", "multifactor", "passkey", "security questions", "saml", "oauth", "json web token", "jaas", "identity")),
    ("Transport security", ("transport layer", "tls", "https", "ssl", "certificate", "pinning", "cleartext transmission", "hsts", "ssh")),
    ("Cryptography", ("cryptograph", "encryption", "key management", "cipher", "random", "hash", "entropy", "secret")),
    ("Access control", ("access control", "authoriz", "privilege", "permission", "direct object", "mass assignment", "ownership")),
    ("Cloud and containers", ("cloud", "docker", "kubernetes", "container", "serverless", "infrastructure as code", "microservice", "zero trust")),
    ("Supply chain", ("supply chain", "dependen", "sbom", "npm", "third party", "third-party", "ci cd", "github actions")),
    ("Logging and monitoring", ("logging", "log ", "audit", "telemetry", "monitoring")),
    ("Memory safety", ("buffer", "memory", "pointer", "use after free", "out-of-bounds", "integer overflow", "bounds", "race condition")),
    ("Input handling", ("input validation", "file upload", "deserialization", "xml", "path traversal", "redirect", "improper neutralization", "pathname")),
)


NIST_FAMILY_TOPICS = {
    "ac": "Access control", "at": "People and training", "au": "Logging and monitoring", "ca": "Risk and governance",
    "cm": "Configuration management", "cp": "Resilience and recovery", "ia": "Authentication", "ir": "Incident response",
    "ma": "Operations", "mp": "Operations", "pe": "Physical security", "pl": "Risk and governance", "pm": "Risk and governance",
    "ps": "People and training", "pt": "Privacy", "ra": "Risk and governance", "sa": "Secure development",
    "sc": "System and communications", "si": "System integrity", "sr": "Supply chain",
}


def topic_for_document(doc_id: str, title: str) -> str:
    source, _, name = doc_id.partition(":")
    if source == "nist-800-53":
        return NIST_FAMILY_TOPICS.get(name.split("-")[0], "General security")
    if source == "nist-800-218":
        return "Secure development"
    if source == "nist-800-63b":
        return "Authentication"
    if source == "gsa-https":
        return "Transport security"
    return topic_for(f"{name} {title}" if source == "owasp" else title)


def topic_for(title: str) -> str:
    """Coarse topic from a document title. Used for filtering and reporting only, never for verdicts."""
    haystack = f" {title.replace('_', ' ')} ".lower()
    raw = title.lower()
    for topic, needles in TOPIC_RULES:
        if any((n in raw if "_" in n else n in haystack) for n in needles):
            return topic
    return "General security"
