"""Shelf names for documents that the coarse topic rules of the corpus leave under "General security".

Most CWE entries describe faults in code or hardware, for which the corpus has no topic. These rules look at
the title only. They serve browsing: neither a search nor a verdict uses them.
"""

from __future__ import annotations

import re

_LEFT_OVER = "General security"
# First match wins, so narrow shelves come before broad ones.
_RULES = tuple((name, re.compile(rf"\b(?:{words})", re.IGNORECASE)) for name, words in (
    ("Web and browsers", r"web|browser|clickjack|html|css\b|http|url|cors\b|cross-(?:site|origin|domain)|untrusted domain|javascript|graphql|rest\b|grpc|laravel|django|symfony|ruby|rails|react|nodejs|php\b|bean|captcha|servlet|struts|asp\.net|j2ee|ejb|wsdl|soap|frontend|micro-?frontend|fastapi|dotnet"),
    ("Hardware", r"hardware|chips?\b|on-chip|system-on|fabric|fuses?\b|registers?\b|reserved bits|debug\b|firmware|bootloader|boot\b|volatile|voltage|clock|microarch|processor|cpu\b|soc\b|lock bit|bus\b|jtag|electromagnetic|power\b|resets?\b|transient|security version|security identifier|security token|glitch|peripheral|dma\b|finite state|state machines?|write-once|chicken bits|mirrored regions|attestation|single.event|semiconductor|tamper|ip block|hdl\b|on-die|outbound error|trace data"),
    ("Concurrency", r"race\b|lock(?:s|ing)?\b|deadlock|multiple locks|threads?\b|multi-thread|single-thread|synchron|concurren|signal handler|time-of-check|toctou|atomic|semaphore|non-reentrant|reentran|critical section"),
    ("Files and paths", r"paths?\b|files?\b|filename|filesystem|director(?:y|ies)|link (?:following|resolution)|shortcut|symbolic (?:name|link)|hard link|chroot|unc\b|alternate data stream|junction|upload"),
    ("Exposed information", r"expos|sensitive|disclos|observable|leak|cleartext|plaintext|discrepan|side.channel|covert|metadata|cache|caching|undocumented|scrubbing"),
    ("Errors and exceptions", r"errors?\b|exceptions?\b|return value|status code|unchecked|failure|failing|fail(?:s|ed)?\b|catch|unusual|exceptional|crash|finally"),
    ("Numbers and types", r"integer|numeric|floating|divide|sign(?:ed|\b)|unsigned|conversion|cast|truncat|types?\b|off-by|calculation|compar|operators?\b|arithmetic|range\b|byte order|coercion|wrap-around|wraparound|switch\b|constants?\b|literals"),
    ("Resources and lifetime", r"resources?\b|consumption|alloc|releases?\b|exhaust|loops?\b|recurs|initiali|uninitiali|cleanup|shutdown|lifetime|expired|infinite|amplif|decompress|handles?\b|free\b|dangling"),
    ("Checks and validation", r"validat|verif|input|encoding|delimiters?|terminat|quot(?:ing|ed)|special element|case sensitiv|allowed|disallowed|parser|sanitiz|neutraliz|filter|missing (?:value|parameter)|extra (?:value|parameter)|integrity|origin|source\b|regular expression|less trusted|trust"),
    ("Code quality", r"code|functions?\b|class(?:es)?\b|methods?\b|modules?\b|variables?\b|comments?\b|complex|excessive|objects?\b|elements?\b|macro|interface|inherit|compil|callable|invokable|document|parent|constructor|destructor|clone|serializ|pointer|expressions?\b|statements?\b|apis?\b|parameters?\b|arguments?\b|dead\b|unused|duplicate|naming|style|obsolete|deprecated|librar|platform|component|control flow|behavior|assign|design|architect|conventions"),
))


def shelf(title: str, topic: str) -> str:
    if topic != _LEFT_OVER:
        return topic
    name = re.sub(r"^CWE-\d+: ", "", title)
    return next((shelf for shelf, words in _RULES if words.search(name)), "Other")
