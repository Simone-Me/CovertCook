# Google Play

Package `com.opus35.covertcook`, host `covertcook.fr`, an Android shell (TWA)
around the web app. Web changes ship with the site; rebuild only when the shell
changes (icons, colours, shortcuts, package). Declarations are made by the
account holder. Texts: [store-listing.md](store-listing.md).

## Tracks
Internal testing first (no review). Production needs a **closed test with at
least 12 testers for 14 continuous days**.

## Addresses
Privacy `/legal/privacy` · Terms `/legal/terms` · Moderation `/legal/moderation`
· Help and account deletion `/help` · contact@covertcook.fr

## Declarations
| Form | Answer |
|---|---|
| Category | Food & Drink |
| App access | Account needed: give a dedicated reviewer account with one open dinner |
| Ads / Advertising ID | None |
| Content rating | Users interact and share content (messages incl. free text, photos); no location, no purchases |
| Audience | 18+ (16–17 also defensible); never under 13 |
| News, government, financial, health app | No (allergy data is declared below) |
| User content | Yes: report, block, host removal, moderation policy |

## Data safety
Collected, encrypted in transit, deletable. Not shared: Supabase, Netlify and
Resend are service providers.

| Data | Optional | Note |
|---|---|---|
| Email, name, user id | No | Account |
| Health info (allergies, diets) | Yes | Explicit consent; shown without names |
| Photos | Yes | Album; location removed. Plate-analysis photos are **not** collected |
| Messages | Yes | Phrases and free text; 48 h on the Fridge, kept longer if reported or deleted by the host |
| Other user content | No | Recipes, votes, dinner names, availability, shared-menu entries, plate corrections. A recipe sentence with a flagged word goes to that dinner's Executive Chef |
| Device id | Yes | Push address only |

Not collected: location, contacts, calendar, financial data, analytics, crash
logs, files, audio.

## Before sending to review
- `public/.well-known/assetlinks.json` has the **app signing** key fingerprint.
- `android/twa-manifest.json` `appVersionCode` is higher than the last upload.
- Database and functions deployed.
- Legal texts match the app (see [ROADMAP.md](ROADMAP.md)) — **not the case yet**.
