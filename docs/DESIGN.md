# Design

## The idea
A table seen from above: a red gingham cloth with envelopes laid on it. Opening
an envelope takes over the screen (the route changes). Light content opens in
place; recipe, vote and messages have their own page.

## Palette
| Use | Hex |
|---|---|
| Cloth red, primary actions | `#C6202C` |
| Linen (background) | `#FFFCF6` |
| Envelope paper | `#F6EEDD` |
| Wax seal | `#8E2B25` |
| Fold lines | `#DCC9A6` |

Tokens in `src/styles/tokens.css`. One light theme only. A dinner may swap the
cloth (`.theme-*`), never the papers.

## Rules
1. Nothing readable sits directly on the cloth: always on paper.
2. One light source (top left) and one camera angle for every object.
3. Unavailable yet = dimmed; never available = hidden.
4. Confirmations appear on the page, next to the control. Warnings must be true.
5. Colour is never the only signal (the calendar adds initials).
6. Animated art moves only when asked (hover/tap).

## Wide screens
Phones are one column. From 900 px the front page spreads to two columns, and
the app column lies on a background chosen in **Profile → Display**: lawn
(picnic, default), wooden table, big tablecloth, or none. Stored per device.
On a phone, lawn and wooden table show too: the cloth lies across the screen,
its left edge running from the top-left corner to about 55% of the bottom
edge, ground in the triangle it leaves. Big tablecloth and none stay full cloth.

## Assets
Everything in `public/` is precached by the service worker: keep it small.
Masters live in `assets-src/` and are not shipped. Table props are still
drawings. Attribution (design, Flaticon favicon) stays in the footer.
