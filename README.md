# CovertCook

A mobile-first web app (PWA) that organises a dinner among friends.
**In the classic game you cook what somebody else chose for you:** each guest is
secretly assigned another and writes them a recipe. Everyone cooks the one they
received, the table eats it as a buffet, votes, and the chain is revealed.

Live at **https://covertcook.fr** · Italian, English, French, Spanish.

## What a dinner can be

The host chooses when creating it:

| Choice | Options |
|---|---|
| Kind | **Secret dinner** (the chain game) · **Shared menu** (recipes proposed and voted together, then who brings what) |
| Date | Set by the host · **Decided by the table** on an availability calendar |
| Fridge (group chat) | Ready-made phrases · **Free text too** |
| Names | Code names · Real names · Only the host sees ("spy") |
| Courses | Free · By course |
| Vote | During dinner · Timed · Show of hands · None |
| Extras | Dinner theme, shared costs, guests who don't cook, table and name themes |

Around the dinner: allergies and diets shared with the table, a recipe book, one
photo per evening, notifications, moderation tools, account deletion.

**Experimental:** *Analyse your plate* (`/scan`) lists the ingredients seen in a
photo, on the phone. The goal is to warn about allergens; it does not do that yet.

## Documentation

| File | For |
|---|---|
| [docs/PRODUCT.md](docs/PRODUCT.md) | How the game works and its rules |
| [docs/DESIGN.md](docs/DESIGN.md) | Look and interface conventions |
| [docs/OPERATIONS.md](docs/OPERATIONS.md) | Deploy, database, mail, notifications, troubleshooting |
| [docs/STORE.md](docs/STORE.md) | Google Play release ([listing texts](docs/store-listing.md)) |
| [docs/ROADMAP.md](docs/ROADMAP.md) | What is left to do |
| [CHANGELOG.md](CHANGELOG.md) | What was done, by month |
| [CLAUDE.md](CLAUDE.md) | Rules to respect when changing the code |

## Stack

React 19, TypeScript and Vite, deployed by Netlify from `main`. Supabase
(Postgres, Auth, Edge Functions, Storage). Resend for mail. GitHub Actions for
CI, backups and scheduled clean-up. onnxruntime-web for the plate analysis.

## Run it locally

Needs Node 22 and Docker Desktop.

```bash
npm install
cp .env.example .env.local   # point it at the local stack: http://127.0.0.1:54321
npx supabase start
npx supabase migration up --local
npm run dev
```

`npm test`, `npm run lint`, `npm run build`.

## Authorship and licence

**Simone Melotti** is the author and rights holder: concept, product decisions,
design and validation. The code was written with AI assistance under that
direction. Design credit shown in the app: Simone Melotti, Javier Diez Cerro.

[LICENSE](LICENSE): **all rights reserved** — published for reading only.
