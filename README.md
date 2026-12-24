This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deployment (Threedify)

The sites run on Threedify (http://192.168.2.10:8000, home network or VPN only).
Pushing to `main` redeploys them within about a minute; there is no deploy
command, and `wrangler deploy` must not be used any more.

One app (`docker-compose.yml`, port 3000) serves all four sites by hostname:

| Hostname | Site |
| --- | --- |
| hutoautok.hu | main |
| ehutoauto.hutoautok.hu | eco |
| halottszallito.hutoautok.hu | hearse |
| pharmacontrol.hutoautok.hu | Pharmacontrol |

### Admin app

`https://hutoautok.hu/at-admin` (password: `ADMIN_PASSWORD`) can be installed on a
phone or computer. Every enquiry from the four sites is saved there first, then
announced with a push notification on each device that turned them on. On an
iPhone, add it to the home screen before turning them on. The push keys are
created by the server and stored in the database. Enquiries are deleted 1 year
after they were marked as handled (or arrived), as the privacy page says.

Variables are listed in `.env.example` and set in the app's Environment
Variables tab. The database is `/data/autotherm.db` in the `data` volume.

Run it the same way locally: `ADMIN_PASSWORD=test docker compose up --build`.
