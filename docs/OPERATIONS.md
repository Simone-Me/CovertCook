# Operations

## Release
`main` is production. Short-lived branches, deleted once merged. Netlify builds
the site; there is no separate test branch — the boundary is local vs hosted database.

**Order: database first, then merge.**

```bash
npx supabase db push --dry-run --remote
npx supabase db push --remote
npx supabase functions deploy send-email --no-verify-jwt
npx supabase functions deploy send-push
npx supabase functions deploy report-bug
```
Deploy functions only when they changed. Without `--remote`, the CLI targets the local stack.

## Settings (never commit values)
| Where | Names |
|---|---|
| Netlify env | `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_APP_BASE_URL` (`https://covertcook.fr`), `VITE_VAPID_PUBLIC_KEY` |
| Supabase function secrets | `RESEND_API_KEY`, `RESEND_FROM`, `SEND_EMAIL_HOOK_SECRET`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`, `REPORT_TO` (optional) |
| GitHub variables | `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` |
| GitHub secrets | `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_DB_URL`, `SONAR_TOKEN` |

Anything named `VITE_*` is public. The service-role key never reaches the browser.
An unset GitHub secret becomes an empty string, so jobs fail with odd 401s.

## Scheduled jobs (GitHub Actions)
Keep-alive (Mon, Thu) · nightly database backup · account deletions due ·
dinners finished 21 days ago.

## Mail
Auth mail only (confirmation, password reset, address change), sent by the
`send-email` hook through Resend, in the reader's language. In Supabase, Site URL
and Redirect URLs must be `https://covertcook.fr`, matching `VITE_APP_BASE_URL`;
otherwise links silently point elsewhere. `npm run mail:templates` renders previews.

## Notifications
Web push for seven moments: someone asks to join, you are approved, cook assigned,
recipe arrived, voting open, results, the host offers you the role. Rotating the VAPID keys kills every
subscription. Test from Profile → Notifications. Not bugs: you never get your
own action; iOS needs the app on the home screen; Brave needs Google push enabled.

## Account deletion
Anonymise, don't delete: login, allergies and push subscriptions are removed;
name replaced; finished dinners stay for the others. Thirty days, cancellable.
Public explanation at `/help`.

## Time
Stored as `timestamptz` (shown as UTC `+00`); converted in the browser.

## Security
RLS everywhere, sensitive tables reachable only by RPC, headers and CSP in
`public/_headers`. No adversarial penetration test has been done.

## Plate model
Only the deployed int8 model, its metadata and `model_report.json` are in git.
`scripts/copy-ort.mjs` copies the runtime into `public/ort/` at build.

## Troubleshooting
| Symptom | Cause |
|---|---|
| "Could not find the function" / `PGRST202` | Database is missing a migration; check which one `.env.local` points at |
| Dinner list stuck on `…`, request returns 300 `PGRST201` | Ambiguous relation (see CLAUDE.md) |
| `permission denied` on a new column | Missing grant |
| Local app shows no real dinners | It is on the local database |
| Edge function non-2xx locally | `docker logs supabase_edge_runtime_covertcook --tail 50` |

## Database tests
`supabase/smoke_test*.sql`, run with `psql` against a reset local stack
(`smoke_test2` continues `smoke_test`; the others need their own reset).
`npx supabase db reset` wipes accounts; prefer `migration up --local`.
