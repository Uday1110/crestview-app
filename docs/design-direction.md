# Crestview Underwriting Desk — Design Direction

## The direction: "Underwriting Ledger"

The desk is not a dashboard. An underwriter is not monitoring a system; they are reading a
file, checking a source, and signing their name to a decision that a regulator may reopen
eight years later. The visual language is therefore that of a **printed case file**: paper
ground, hairline rules, numbered sections, serif headings, and figures set in a typewriter
face so they can be compared column against column.

Everything that follows is a consequence of that one idea. Nothing is styled to look
modern; it is styled to look *recorded*.

---

## Typography

Three faces, each with one job. All loaded from Google Fonts.

| Face | Role | Why |
| --- | --- | --- |
| **Newsreader** (serif, 400/500/600, optical sizing on) | Screen titles, case headers, active step, metric figures | A text-serif drawn for long-form reading. It gives a screen title the weight of a document heading rather than a widget label, and it signals "this is a record, not a feed." Newsreader over Fraunces because Fraunces' variable optical axis reads as editorial-playful; underwriting is not playful. |
| **Figtree** (sans, 400/500/600/700) | Body copy, form labels, buttons, badges, table headers | A neutral humanist sans with a tall x-height, legible at 13px, and no personality that competes with the serif. Carries the safety copy, which must read plainly and never stylishly. |
| **IBM Plex Mono** (mono, 400/500/600) | Application IDs, lab values, citations, timestamps, hashes, override codes, provider/DPIA status line | Tabular by default, so `CV-2026-4104` and `5.6 %` and `12:04 IST` align down a column and a transposed digit is visible. Plex Mono over JetBrains Mono because Plex's wider counters survive the 11–12px sizes the citation tags need. |

The rule the codebase enforces: **anything a human might read back to a regulator is
monospace.** IDs, measured values, page/line citations, revisions, digests, timestamps.
Anything a human interprets is sans. Anything that names a screen or a case is serif.

Citations render as a small raised tag — `P1·L7` — beside the value in the mono face, so the
provenance travels with the number instead of sitting in a separate column.

---

## Palette

Built from the Crestview accent and neutrals only. Status colour is reserved for status.

**Light — "paper."** The canvas is a warm off-white (`#f7f5f1`) with surfaces at `#fffefb`.
Warm paper rather than cool grey because the screen sits next to printed lab reports all
day, and a blue-white canvas makes scanned PDFs look wrong by comparison. Text is a warm
near-black ink (`#1a1814`) rather than pure black, which is what ink on paper actually
looks like.

**Dark — "ink."** A deep blue-black (`#0d131d`) with surfaces at `#131b28`. Deep ink-blue,
not neutral charcoal, so the brand accent stays part of the same family rather than glowing
on top of a grey. In dark mode the accent lightens to `#8bb4f0` so that body-size text on
it clears 4.5:1; the solid-accent button inverts to dark text on the light accent for the
same reason.

**Accent.** `#1b3a6b` — a deep navy drawn down from the existing Crestview blue. It appears
on: the primary button, the active tab underline, the row-hover tint at 6% opacity, section
rules, and nothing else. It is deliberately not a bright blue; a bright blue reads as a link
or a call to action, and almost nothing on this desk is a call to action.

**Status tokens** (`success`, `warning`, `error`, `info`) keep their semantic meaning and are
used *only* to describe the state of a case, a check, a document, or a component. They never
tint a card, a header, or a filter. Badges carry the colour on a 2px left rule and a text
label, so a colour-blind reader loses nothing — the word "Fail" is always present next to the
red.

Contrast was chosen to clear WCAG AA (4.5:1 body, 3:1 for the non-text rules and borders) in
both themes; the status text tokens are the darkest member of each hue family in light mode
and the lightest in dark.

---

## Layout principles

1. **The chrome is a ruled strip, not a bar.** The top bar is surface-coloured with a single
   hairline under it. Role tabs are text links with a 2px accent underline when active —
   the same affordance as a tab divider in a paper file, and it removes the filled-pill
   look that made the desk read as a generic admin shell.

2. **The status strip is a monitoring line.** Small monospace, a dot indicator whose colour
   carries provider/DPIA health, and the compliance line pushed right. It reads like a
   terminal status line because that is what it is: continuously true, never actionable.

3. **Screens are documents, not grids of widgets.** Each screen is a sequence of numbered
   sections — `01 Throughput`, `02 Where the time goes`, `03 Board` — with the index set in
   mono, the title in the serif, and a hairline running to the right edge. The numbering is
   what makes a screen feel authored rather than assembled, and it gives a reviewer a way to
   say "section 02" out loud.

4. **Cards are flat.** One hairline border, no shadow, no radius beyond 2–4px. Depth is
   reserved for things that genuinely float above the page: the drawer and the dialogs.

5. **The drawer slides over, the board stays legible.** The Case Drawer enters from the
   right at 200ms with a fade-and-rise; the backdrop dims the board to roughly 45% rather
   than blacking it out, so an underwriter can still see which column the case came from
   while reading it. Depth here is a hairline left border plus a restrained shadow — enough
   to separate the plane, not enough to look like a modal.

6. **The gate is a stepper, not a tab row.** Numbered circles joined by a connecting line,
   with the active step's label set in Newsreader. Verification is sequential and a human
   must be able to say where they are in it; a row of equal pills cannot say that.

7. **Tables are ledgers.** No zebra striping — stripes imply the rows are a list to skim.
   A hairline between rows, a mono treatment on every identifier and figure, and a hover
   state that tints with the accent at 6%. Hover, not stripe, is what tells you which line
   your eye is on.

8. **Disabled means explained.** Every disabled control states its reason as plain text
   beside it rather than hiding it in a tooltip, because every one of these blocks is a
   compliance decision — back-test not run, gate checks not passed, reinsurer not approved —
   and a tooltip is not an audit trail.

9. **The assistant yields, it does not stack.** The Desk Assistant is the one floating
   control, and a drawer is pinned to the same right edge, so the two compete for the
   bottom-right corner. The rule: it layers *above* a drawer, because it answers questions
   about the case the drawer is showing and must stay reachable there, but *below* a
   blocking confirm dialog, which nothing may float over. While a drawer is open it docks
   to the bottom-left, over the dimmed board rather than over the drawer's own footer
   actions. Page content carries a bottom gutter so nothing ever comes to rest underneath
   it. At phone width a drawer fills the viewport and leaves no free corner, so the control
   is withdrawn rather than parked on top of the drawer's controls.

10. **One transition per screen.** 200ms fade-and-rise on the drawer and dialogs, and nothing
   else moves. Everything is wrapped in `prefers-reduced-motion`. A workspace that animates
   while someone is reading a diabetic's HbA1c is a workspace that is wasting their
   attention.

## What the direction deliberately refuses

No gradients, no glass, no illustrations, no emoji, no icon-only controls, no pill badges,
no component library. The lock glyphs that previously prefixed the safety copy were removed;
the sentence carries its own weight and an emoji on a DPDP notice undercuts it.

---

## Screenshots

`docs/screenshots/` holds all seven screens in light and dark at 1440px, plus the Case
Drawer and Verification Gate in both themes and the Case Drawer at 1100px. Regenerate with:

```
npx playwright test -c playwright.screenshots.config.ts
```

That run also asserts the layout constraints — no horizontal document scroll at 1440px,
1100px or 375px on every screen — so a regression fails rather than merely looking wrong.
