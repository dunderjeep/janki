# DunderJeep

The DunderJeep studio apps, moved off Firebase into a janki app package:

| App | Route | Who |
|---|---|---|
| Studio (launch pad) | `/studio` | anyone |
| Leopardy, quick play | `/leopardy` | anyone |
| Leopardy games | `/leopardy/games`, `/leopardy/{host,play,view}/:id` | host: signed in; players and class view: anyone with the link |
| Babble | `/babble`, `/babble/new`, `/babble/:id` | anyone with the link |
| Food Pairing Lab | `/food-pairing` | signed in |
| NaNoKingORamaThon | `/nanoking` | signed in |
| Culture Club | `/culture-club` | anyone |

## How it differs from the Firebase version

- **The server decides.** On Firebase every browser changed a game itself in
  a transaction, under rules that let any player do anything. Here a browser
  sends what it wants to happen (`POST …/act`, `…/move`) and the server checks
  it under a row lock: only the host runs a Leopardy board, only the player
  whose turn it is moves in Babble, and Babble tiles come from the rack on the
  server, not from what the browser says it holds.
- **Less is sent.** Babble players get their own rack and a count of the
  other's; the bag stays on the server. Leopardy players and the class view
  get no answers until the host shows one.
- **Live updates** are server-sent events (`…/live`) instead of Firestore
  snapshots. The bus is in memory (`src/bus.ts`), so a game's players must
  reach the same server process: fine for one Node process, not for several
  replicas without adding Postgres LISTEN/NOTIFY.
- **Guests** replace Firebase anonymous sign-in: a random id in the `dj_guest`
  cookie (`src/guest.ts`). Routes marked `open` accept one; the rest need the
  host's signed-in user.
- **Board generation** goes through the host's `complete` slot (janki: Claude
  with a JSON schema) instead of an OpenAI Cloud Function. A host that leaves
  the slot out (janki with `DUNDERJEEP_NO_GENERATE=1`) hides the button.
- NaNo's chart is plain SVG (no recharts) and its leaderboard sums only
  public books.

## Layout

- `src/leopardy/logic.ts`, `src/babble/logic.ts`: the rules, pure, shared by
  server and UI, and tested in `test/`.
- `src/leopardy/store.ts`, `src/babble/store.ts`, `src/stores.ts`: Postgres.
- `src/api.ts`: one dispatcher, mounted at `/api/dunderjeep/[...path]`.
- `src/ui/`: the pages (MUI and inline styles, as they were). Import
  `dunderjeep/ui.css` once; it restores browser defaults inside `.dj` that
  Tailwind's preflight removes.
- `migrations/0001_dunderjeep.sql`: the `dunderjeep` schema (janki copy:
  `app/src/db/migrations/0049_dunderjeep.sql`).

## Bringing data over from Firestore

In the Firebase project (read-only; needs `gcloud auth application-default login`):

```bash
FIREBASE_SOURCE_PROJECT=<project-id> node functions/scripts/exportForJanki.js --out janki-export.json
```

It prints the Firebase owner uids it found. Then here, mapping each to a janki user id:

```bash
DATABASE_URL=… npm run import:firebase -w dunderjeep -- janki-export.json --map <firebaseUid>=<jankiUserId> --dry-run
DATABASE_URL=… npm run import:firebase -w dunderjeep -- janki-export.json --map <firebaseUid>=<jankiUserId>
```

Leopardy games, food pairings and NaNo books (with their daily counts) come
over with their Firestore ids; running it again skips what is already here.
Babble games are not carried over.

## Checks

```bash
npm test -w dunderjeep        # rules
npm run typecheck -w dunderjeep
```
