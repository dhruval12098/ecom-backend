# Tulsi backend

Express API for the shop and the admin. Data, customer logins and pictures are in Supabase; card payments go through Worldline.

## Run it

```bash
npm install
cp .env.example .env.local   # fill in the values of a TEST project, never the live one
npm run dev                  # http://localhost:3001
npm test                     # every test, on a database in memory: no keys and no internet needed
```

`node tests/browser/server.js 3101` starts a complete practice shop (made-up data, bank, mail and login). The browser tests of the shop and the admin use it.

## Where things are

| Folder | What |
|---|---|
| `api/routes` | One file per address. Reads the request, calls a service, answers. |
| `middleware/accessPolicy.js` | Who may call what. An address that is not listed is for admins only. |
| `middleware/rateLimit.js` | Limits on logins, orders, codes and forms. |
| `services` | The rules of the shop. `pricingService` decides every price, `orderPaymentsService` every payment. |
| `supabase/migrations` | The database, in order. Orders, stock and coupons change together in these functions. |
| `tests` | `helpers/shop.js` fills a small shop that every test starts from. |

## Change the database

1. Add a file `supabase/migrations/<date>_<what>.sql`. Never change one that has been on the live database.
2. `npm run schema:update`, then `npm test`. A test fails when the code sends a field the database does not know or requires.
3. Run the file on the live database **before** the new backend goes live.

## Release

Push to `main`. The GitHub check `verify` runs, and Vercel puts the version live only when it passes.
Order when several parts change: database, then backend and admin together, then the shop.
To go back: Vercel > Deployments > the previous one > Promote.

A scheduler has to call `GET /api/orders/email-queue/process` every 5 minutes with the header `x-cron-key`. It sends mails, frees the stock of unpaid orders, cleans the recycle bin and reports problems.
