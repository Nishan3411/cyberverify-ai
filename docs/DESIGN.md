# Design

Two interfaces share one identity: the public site in `site/` and the app in `frontend/`. The browser extension uses the same marks. This page records what they are for and the decisions behind them.

## Who it is for

- **Writer of a policy or a guide.** Wants to know which sentences in a draft are outdated, and what to cite instead.
- **Developer or student.** Heard "TLS 1.2 is no longer secure" and wants the document that settles it.
- **Reviewer of the system.** Asks how often it is right, on what data, and who checked the labels.
- **Visitor of the site.** Should see within a minute that the answer is a passage somebody wrote, not a text a model wrote.

## The idea

*A printed page and a card index.* A verdict is only as good as the passage under it, so the page is set like a book with notes, and the archive is shown as what it is: 9,689 cards in trays.

Three typefaces separate who is speaking:

- **Serif: somebody's words.** The claim, and every sentence quoted from a source.
- **Sans: the program.** Buttons, labels, verdicts, explanations.
- **Mono: codes.** Citation letters, identifiers, commands.

A reader can therefore always tell a quotation from a statement of the program. The site uses the serif for its headlines too.

The logo is a citation bracket around a tick. Evidence is cited the same way, `[A]` to `[E]`.

## Tokens

Defined in `frontend/styles/tokens.css`. The site imports that file; the extension repeats the values.

| Role | Light | Dark |
|---|---|---|
| Page | `#F8F8F4` | `#121614` |
| Text, second text | `#141B18` `#4C5752` | `#ECEFEA` `#A9B3AD` |
| Action, supported | `#12664E` | `#7CC9A8` |
| Refuted | `#B03A32` | `#F08A80` |
| Not settled, conflict | `#855309` | `#E0B15E` |
| Marker | `#D3EBDD` | `#1F4534` |

- **A verdict has a shape, a colour and a word:** tick, cross, broken dash, circle (related), opposing arrows (conflict).
- **Shape:** rules and columns instead of cards, corners of 3 px, 44 px targets on touch screens.
- **Motion:** 140 ms for controls, 220 ms for the interface, 320 ms for panels. The camera of the site follows the scroll position and never captures it. Reduced motion shows stills.

## Site

| Page | Content |
|---|---|
| `/` | One claim on its way through the archive in eight steps, 49 recorded results to try, the price of deciding, errata, sources |
| `/evaluation` | The evaluation dashboard of the app with its recorded run |
| `/docs` | Start, API, extension, how a verdict is made |

![The site](images/site.png)

**Every card is a passage.** The scene has 157 trays, coloured by source, with one card for each of the 9,689 passages. When the claim is searched, the cards that rise are the ones the two searches returned. `site/scripts/data.py` records all of this from the real engine. Nothing on the site is computed by a server, so typing a claim finds the nearest *recorded* result and says so.

**The mistakes are printed.** The errata section lists all nine wrong answers on the 45 claims in everyday wording. The notice that the labels are unverified stands next to every accuracy figure.

**Abstaining has a price.** A slider moves the threshold and shows, on 188 benchmark claims, how many more wrong answers a bolder setting would give.

The scene loads after the text, pauses when hidden, and lowers its resolution if frames take too long. Without WebGL a still image takes its place. There are no model files.

## App

| Group | Pages |
|---|---|
| Check | A claim, A whole text |
| Read | Evidence search, Library, Two documents, Knowledge graph |
| Keep | Projects, History |
| Question the machine | How often it is right, The benchmark, Label review |
| Connect | API and extension, Settings |

The navigation is a table of contents in words, without icons. It can be closed. `Cmd K` opens a search over pages, documents and earlier claims.

**The passage is part of the answer.** Claim, verdict and all five passages stand on one page. A citation letter moves to its passage, and "Read in context" opens the document at that sentence, beside the result.

![A claim whose sources disagree](images/conflict.png)

**A conflict is a verdict of its own.** When support and contradiction nearly tie, the headline is "The sources conflict", not the side that is ahead by a few points.

**Marked where it stands.** A whole text keeps its form, and each statement gets its mark in place. Questions, headings and fragments are skipped. A statement about one's own systems ("we hash with bcrypt") is in no public document, so the page says that such verdicts mean nothing.

![A text with six checked statements](images/research.png)

**Similar is not agreeing.** The comparison pairs passages that are close in meaning and leaves the judgement to the reader. The graph separates two kinds of link: an explicit mention of a CWE number and similar text.

![The knowledge graph](images/graph.png)

**The machine can be questioned.** Each result shows on request where both searches ranked a passage, what the reranker did, and which verdict every search mode would have given.

**Claims stay in the browser.** History and projects are kept in local storage, not on the server, and can be exported or deleted under Settings. Consequence: they do not follow the reader to another computer.

**First visit.** The first page has one field and a few claims to try. One click leads to a complete result.

## Narrow screens

Below 1200 px the reader lies over the page. Below 960 px the contents move into a drawer. Tables drop columns that the detail repeats. The graph is laid out again in a tall format instead of being shrunk, and has a list view. On the site, the text moves below the scene.

## Checks

`npm run check` in `frontend/` needs a running server. It opens 24 views at 11 sizes, applies the WCAG 2.2 AA rules of axe in both themes and carries out 15 tasks. `npm run check` in `site/` does the same for its three pages. Neither replaces a test with a screen reader, which has not been done. Only Chromium was used.
