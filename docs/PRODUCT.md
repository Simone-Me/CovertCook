# How CovertCook works

## Words
| Term | Meaning |
|---|---|
| Round / dinner | One evening, from creation to results |
| Host (Executive Chef) | Creates and runs it |
| Brief | The recipe one player writes for another |
| Chain | The single cycle of who writes for whom (A→B→…→A) |
| Fridge | The group board of a dinner |

Direction: the **sender** writes, the **cook** receives and cooks. The cook
learns who wrote only at the reveal.

## Principle
Simple and usable without instructions. When in doubt, choose the simple option
unless safety (allergies) says otherwise.

## Secret dinner
1. **Sign-up**: join by code or invitation; the host may approve each person (off in the classic dinner).
2. **Lock**: at least 3 players. The host sets courses and "must not cook for" pairs.
3. **Roulette**: one chain, everyone writes once and receives once.
4. **Recipes**: delivered as soon as submitted. A sender may offer up to three alternatives.
5. **Dinner**, then **vote**, then **results**: ranking (Borda count), awards, chain.

The host can step back one phase; that changes which actions are open and deletes nothing.

The host can offer the role to someone at the dinner, chosen by real name
(Settings → Danger zone). Nothing changes until that person accepts; the old
host stays at the table, and recipes and dishes do not move.

## Budget
None, a ceiling only (each pays their own), shared with a ceiling, or shared
without limits. Shared ones count who spent what and who owes whom.

## Shared menu
Nothing is secret. Everyone proposes recipes (one ingredient per line) and votes;
others may add ingredients, listed apart. When the host puts a recipe on the
menu, proposals and votes close and people only say what they bring: ingredients
with a note ("200 g"), plus extras such as drinks. At least 2 players, no
roulette, no ranked ballot. On the day the host may open a small
vote (best cook, best recipe or ingredient, or both), off by default: one choice
per question, nobody for themselves, counts shown only once closed.

## Date decided by the table
Each tap on a day cycles all day → morning → afternoon → evening → free (or paint
with a chosen colour). The app counts and ranks the best moments; names sit
behind an eye. Answers close at a deadline or when everyone has answered. The
host confirms; **the roulette (or shared dinner) waits for it**. Anyone who had
not marked that moment is asked to leave or confirm they will come.

## Fridge and messages
- Open from the moment you have a seat. Until the cooks are chosen, lines are
  unsigned and private threads wait.
- Fridge: ready-made phrases and one level of replies; the host may enable free
  text (280 characters). Max 10 messages per 30 minutes. Messages last 48 hours,
  host notices stay.
- Report and block on messages; swear words are refused; the host can delete any line.
- Private threads with your cook (blue) and your sender (orange): **ready-made
  phrases only**; a blank takes an ingredient, from the list or typed (60 characters).

## Anonymity
Random code names (never in join order), covered roster until sign-ups close,
day-only timestamps, no author names in notifications. Free text on the Fridge
and shared menus trade some of this away, by the host's choice.

## Allergies and diets
Pictures at sign-up and in the profile. The dinner sees them as a list without
names. A recipe is checked against everyone at the table: the sender is told,
the host is told, a card goes by the dish. It is never refused. Matching is on
words, not meaning.

## Plate analysis (experimental)
`/scan` runs a small model (ConvNeXt-Atto, int8, 3.8 MB, FoodSeg103, 103
ingredients) on the phone. The photo is never uploaded; corrections are saved as
ingredient ids only. `/scan/model` shows the measures.

**Purpose:** detect an ingredient someone is allergic to. **Today:** it only lists
ingredients, does not compare them with the table's restrictions, and its test
score (mAP 0.37, target 0.40) is not good enough to be relied on for safety.

## After the dinner
Menu-style results, a personal recipe book, one square photo per dinner in an album.
Finished dinners are deleted after 21 days; book and album survive.

## Money
Everything is free and a voluntary tip is possible. A paid "Crème" tier is built
in the database but hidden; nothing can be bought.
