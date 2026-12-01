# Working rules for CovertCook

Context: [docs/PRODUCT.md](docs/PRODUCT.md), [docs/DESIGN.md](docs/DESIGN.md),
[docs/OPERATIONS.md](docs/OPERATIONS.md).

## Ask first
- Commit, push, and anything touching production (`--remote`) only on the owner's say-so.
- Show a plan before large rewrites.

## Database
- Game logic lives in Postgres as `SECURITY DEFINER` functions with a pinned
  `search_path`. The client calls RPCs; treat the browser as hostile.
- RLS on every table. New tables: revoke all from `anon, authenticated`.
- A new column on `rounds` or `profiles` is unreadable until granted (`0109`).
- **Never give a table a primary key that holds foreign keys to both `rounds`
  and `round_members`.** PostgREST treats it as a junction and the dinner list
  breaks (`0113`, fixed by `0115`).
- Never edit a migration already applied to production; add a new one.
- A migration reaches production **before** the front end that needs it.
- Cover SQL changes with a `supabase/smoke_test*.sql`.

## Privacy and safety
- No names of senders before the reveal; no timestamps finer than a day on
  anonymous content.
- Allergens inform, they never block.
- Photos never leave the phone for analysis; album photos are stripped of metadata.
- If a feature collects something new, update the in-app legal texts and
  [docs/STORE.md](docs/STORE.md).

## Interface
- Simple first: a screen should work without instructions.
- Every user-facing string in all four locales (`src/locales/{it,en,fr,es}`).
- No `window.confirm` / `alert`: confirm on the page, and say what really changes.
- Mobile first; wide-screen rules go in `min-width` media queries.

## Before saying it is done
- `npm run lint`, `npm test`, `npm run build`.
- Look at the changed screen in a browser, including the list of dinners if the
  query or schema changed.

## Docs
- English, short. One line in `CHANGELOG.md` per change; move finished items out
  of `docs/ROADMAP.md`.
