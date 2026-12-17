# History

Short, by month. Details are in git history. All migrations up to `0122` are in
production.

## 2026-12
- The Fridge opens as soon as you have a seat; lines written before the cooks are chosen are unsigned until then; "Your chef" shows dimmed with the reason (`0123`, not in production yet).
- Private messages grow up to about half the screen, then scroll inside, opening at the first new one; full screen like the Fridge.
- The Executive Chef can hand the role to someone at the dinner, by real name, from Settings → Danger zone; that person is notified and accepts or declines (`0124`, not in production yet).
- Budget: four choices, same words everywhere: none, ceiling only, shared with a ceiling, shared without limits (`0125`, not in production yet).
- Allergies panel: large pictures with the name under them, no triangle or tick.
- Profile → Display: the boxes of a dinner can be envelopes (default), order slips, chopping boards, trays or tea towels; all of them at once, per device, with a live preview. An order slip tears open: head and contents are two sides of one tear.
- The light on the table follows the phone's clock: dawn, leaf shade by day, sunset, and a dim evening with only a thin line of light along the papers' edges. It replaces the drawn plate, glass and cutlery.
- Shared menu: on the day, the Executive Chef may open a vote for best cook, best recipe or ingredient, or both; off by default (`0126`, not in production yet).
- Shared menu: the pass no longer mentions the chain, the roulette or the ballot; its Messages are the Fridge only.
- Date poll: only moments still to come are recommended, and a past day cannot be confirmed (`0127`, not in production yet).
- "My order" looks faded once the recipe is sent, and still opens.
- Dinner photo: choose the square yourself (drag, zoom), or keep the photo whole on a blurred, tablecloth, lawn or wooden ground; made on the phone.
- Private messages: "My order" in blue, "My dish" in orange, your words on the right; only the name of who wrote your recipe is barred. The author can answer "Use X in place of Y", from a list of about 270 ingredients read in each one's language, or typed (`0122`).
- The classic dinner no longer asks the Executive Chef to approve each arrival; approval can still be turned on.
- The word filter no longer flags beans, cumin, shiitake, or "negro" in Spanish.
- Phones show the chosen lawn or wooden table too: the cloth lies across the screen, ground in the left-hand triangle.
- Opening a dinner's link again takes a chef who is already seated straight into the dinner (home if it is archived or cancelled), instead of "this code can't be used".
- Sign-up: a typed allergy under "Other" is kept (Enter, "Add" or leaving the field); before, it submitted the sign-up form instead.
- Messages envelope shows the red count of new messages (chef + Fridge) beside the icon.
- Chefs drawer: with the info mark open, the Executive Chef sees the real names of everyone at the table, in random order, under the covered seats.
- Fridge opens at the last line, or at a "New messages" rule above the first unseen one; after posting it scrolls to your line (`0121`).
- Vulgarity check judges ambiguous words in the writer's language ("râpes" fine in French, "sale" fine in Italian, "sale" flagged in French but not "salé"); a flagged recipe word reaches the Executive Chef as the sentence alone, without seat name or dish; "It is fine" lets that word through for the rest of the dinner; the warning shows once, under the buttons (`0120`).
- Executive Chef notices are one line, in four languages; "A chef has no recipe" now posts "someone has not sent their recipe" instead of the cannot-cook notice; a "Write as Executive Chef" button in the Fridge offers ready notices (leftovers box, plate warmer, dish ready, on time) or a typed line, even with free text off (`0119`).
- The pass counts recipes against chefs only (guests out) and shows drafts in yellow beside sent recipes; the Executive Chef's Menu envelope shows sent/expected, e.g. "1/7" (`0117`, drafts `0118`).
- A flagged word no longer blocks a recipe: the writer is told (above and below the send buttons), the recipe goes, and the Executive Chef gets the sentence to judge, insult or fine; "sale" and "râpe" are kitchen words; shorter send confirmation and Executive Chef alerts (`0117`).
- Guests are not a course: the menu counts chefs only, a guest's dish appears when they write it, an outdated chain must be re-rolled (shows how many recipes it deletes); "Guest (?)" beside the chefs' bubble, "Guest Saffron" instead of a label (`0116`).
- Full-screen Fridge shows only the inside, cropped to the screen; locked drawers dimmed as before, reason turns large and black on tap.
- New watercolour Fridge picture that fills the chat edges; locked drawers show their reason and enlarge it on tap.
- Fixed the dinner list failing for everyone (`0115`).
- Front page uses the full width on computers; selectable background (lawn,
  wood, tablecloth, none).
- Documentation rewritten and shortened.

## 2026-11
- Public front page; tutorial without an account.
- Shared-menu dinners, date decided by the table, free text and full screen on
  the Fridge (`0112`–`0114`).
- Plate analysis on the phone, with feedback and a model page (`0111`).

## 2026-10
- Guests, invitations by name or address, Italian and Spanish phrases.
- Everything free, with a tip jar; paid tier hidden.
- Tighter database permissions, rate limits, bug report form, admin weekly theme.
- Android package for Google Play prepared.

## 2026-09
- Dinner themes (194 countries and more), name and table themes.
- Paid tier groundwork, timed and optional vote, shared costs.
- Fridge replies, shared dish list, shareable evening card, `/help`.

## 2026-08
- Core game: sign-up, roulette, recipes, private messages, vote, results.
- Tablecloth-and-envelopes design, Fridge board, host alerts.
- Allergy pictures (inform, never block), push, own mail, account deletion.
- Recipe book, album, moderation, 21-day clean-up, security headers.
