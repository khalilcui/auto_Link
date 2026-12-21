# Auto Link

Auto Link connects car owners with nearby mechanics. A car owner posts a problem and an offer price, and verified mechanics nearby send their own prices. Both sides bargain and chat live. When the owner accepts one offer, they see on a live map how far away the mechanic is and when he will arrive. The owner gives the mechanic a 4-digit arrival code and pays cash after the work.

This is a university Web Technology project.

![Home page: the 3D car comes apart while you scroll](docs/screenshots/home-apart.png)

## Features

**Home page**
- A 3D car (Three.js) stands in front of the huge words AUTO LINK.
- As you scroll, the car comes apart, the camera visits the engine, battery, AC, tyres and paint, and the car rebuilds. Scrolling up plays it backwards.
- Each part has a "Fix this" button that opens a request for that part.
- Supports reduced motion and has an SVG fallback when WebGL is missing.

**Car owner (client)**
- Add a car, then tap the broken part on a car drawing.
- Describe the problem, offer a price in Rs., and set the location with "Use my location" or by dragging a map pin.
- Get offers live. Sort them by best match, nearest, cheapest or most experienced.
- Counter-offer, chat, and accept one offer.
- After accepting, see a 4-digit arrival code and a live map with the mechanic's distance and arrival time.
- Give a 1 to 5 star rating with a comment after the work.

**Mechanic**
- Register with skills, experience, base rate, workshop location and a made-up CNIC.
- An admin must verify the account before it can work.
- Go online or offline, and see matching requests live with a rounded distance (not the address).
- Send offers, counter-offers and chat messages.
- After acceptance:
  - see the exact address;
  - press "On my way" to share a live location (or drag the map pin if location is off);
  - enter the arrival code;
  - press "Work finished, cash received".
- Track earnings, completed jobs and reviews.

**Admin**
- Verify or reject mechanics. The CNIC is visible only here.
- See all jobs and simple counts.

**Security**
- Passwords are hashed with bcrypt.
- Sessions are stored in PostgreSQL, with a new session id at every login.
- Every SQL query uses parameters.
- User text is shown with `textContent` only.
- A Content Security Policy (helmet) controls which files and scripts the browser may load.
- Changing requests must come from this website (Origin check).
- Logins are rate-limited.
- The server checks the role, owner and status in every route.
- Accepting an offer runs in one locked transaction.
- The arrival code allows 5 wrong tries.

## Tech stack

| Part | Used |
|---|---|
| Browser | HTML, CSS, vanilla JavaScript, Three.js (3D car), GSAP + ScrollTrigger (scroll story), Leaflet + OpenStreetMap (maps), Socket.IO client |
| Server | Node.js, Express, express-session + connect-pg-simple, bcryptjs, helmet, express-rate-limit, Socket.IO, dotenv |
| Database | PostgreSQL (with the `pg` driver, no ORM) |

## Folder structure

```
AutoLink/
├── api/
│   └── index.js             Vercel entry: exports the Express app
├── db/
│   └── schema.sql           all tables, keys, checks and indexes (safe to run again)
├── scripts/
│   ├── db-setup.js          npm run db:setup: database, tables and the admin account
│   └── db-seed.js           npm run db:seed: demo client and two verified mechanics
├── src/                     the server
│   ├── app.js               Express app: security, sessions, pages, API routes
│   ├── server.js            normal server: runs app.js and Socket.IO (npm start)
│   ├── config.js            settings from environment variables
│   ├── db.js                PostgreSQL connection pool
│   ├── socket.js            live updates (one private room per user)
│   ├── middleware/          role checks, Origin check, login rate limit
│   ├── lib/                 distance helpers, error helpers, constants
│   └── routes/              auth, cars, mechanics, requests, offers, admin
├── public/                  the browser side
│   ├── home.html            3D home page
│   ├── login.html           log in and register
│   ├── client/ mechanic/ admin/   one dashboard page per role
│   ├── css/                 style.css (shared), home.css, app.css (dashboards)
│   └── js/                  car3d, home, auth, ui, geo, map, chat, client, mechanic, admin
├── docs/screenshots/        pictures used in this README
├── vercel.json              Vercel settings (one function, files it needs, rewrites)
├── VIVA.md                  how the code works, with viva questions and answers
├── .env.example             list of settings (copy to .env)
└── package.json
```

## Setup on your computer

You need **Node.js 18 or newer** and **PostgreSQL 14 or newer**.

1. **Install the packages**
   ```
   npm install
   ```

2. **Create your settings file**
   Copy `.env.example` to `.env` and fill in:
   - `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`: your PostgreSQL user. It needs permission to create the `autolink` database, or create that database yourself first.
   - `SESSION_SECRET`: a long random string. To make one, run:
     ```
     node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
     ```
   - `ADMIN_EMAIL` and `ADMIN_PASSWORD`: the admin account to create.

3. **Create the database tables and the admin account**
   ```
   npm run db:setup
   ```
   This is safe to run again. Nothing is dropped.

4. **Add demo data (optional)**
   ```
   npm run db:seed
   ```

5. **Start the server**
   ```
   npm start
   ```
   Open http://localhost:3000. Use `npm run dev` instead to restart the server automatically when files change.

Location ("Use my location", "On my way") works only on `localhost` or HTTPS, because browsers allow it only there.

## Demo logins (after `npm run db:seed`)

| Role | Email | Password |
|---|---|---|
| Client (car owner) | client@autolink.demo | Demo12345 |
| Mechanic, verified, Wah Cantt | mechanic1@autolink.demo | Demo12345 |
| Mechanic, verified, Taxila | mechanic2@autolink.demo | Demo12345 |
| Admin | your `ADMIN_EMAIL` | your `ADMIN_PASSWORD` |

**Demo story:** run it in two browsers, or in one normal window and one private window.
1. Log in as the client and post "Engine overheating, Rs. 1,500".
2. Log in as mechanic1, go online and offer Rs. 2,200.
3. As the client, counter Rs. 1,800. As the mechanic, agree. As the client, accept.
4. As the mechanic, press "On my way". The client sees him on the map.
5. Enter the arrival code, then press "Work finished, cash received".
6. As the client, give five stars.

## Screenshots

| Client: live map after accepting | Mechanic: sharing location on the way |
|---|---|
| ![Client dashboard with live map](docs/screenshots/client-map.png) | ![Mechanic dashboard with route map](docs/screenshots/mechanic-map.png) |

| Client: offers with Best match | Admin: verify mechanics |
|---|---|
| ![Client offers](docs/screenshots/client-offers.png) | ![Admin dashboard](docs/screenshots/admin.png) |

| Phone: client | Phone: mechanic | Home page hero |
|---|---|---|
| ![Client on a phone](docs/screenshots/client-phone.png) | ![Mechanic on a phone](docs/screenshots/mechanic-phone.png) | ![Home page](docs/screenshots/home-hero.png) |

## Environment variables

| Name | Needed | What it is |
|---|---|---|
| `PORT` | no | Port to listen on (default 3000; hosts set it for you). |
| `NODE_ENV` | on the host | `production` turns on HTTPS-only cookies and trusts the host's proxy. |
| `APP_ORIGIN` | on the host | Your site address, for example `https://autolink.onrender.com`. Only this site may send changes and open live connections. Leave it empty on your computer. |
| `DATABASE_URL` | on the host | One-line PostgreSQL connection string. When set, the `DB_*` values are ignored. |
| `DB_SSL` | sometimes | `true` if the database requires SSL, for example a hosted database used from your own computer. |
| `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME` | locally | Separate PostgreSQL settings, used when `DATABASE_URL` is empty. |
| `SESSION_SECRET` | yes | Long random string that signs the login cookie. |
| `ADMIN_NAME`, `ADMIN_EMAIL`, `ADMIN_PASSWORD` | for `db:setup` | The admin account to create. |

## Deployment (Vercel + Neon)

Vercel runs the Express app as a **serverless function** (`api/index.js`, configured in `vercel.json`): it starts for a request and stops soon after. This has two effects.

- **No live connection.** Socket.IO needs a server that stays running and keeps a connection open to every browser. Vercel can't do that, so on Vercel the pages **check for news every 5 seconds** instead (`UI.poll` in `public/js/ui.js`). Offers, chat, job steps and the live map still update by themselves, just up to about 5 seconds later. On a normal server (`npm start`, Render) the instant Socket.IO updates are used.
- **No database.** Vercel doesn't host PostgreSQL. Use a free **Neon** database (https://neon.tech).

Steps:
1. **Create the database on Neon.** Create a project and copy its connection string. It looks like `postgresql://user:password@ep-....neon.tech/neondb?sslmode=require`.
2. **Import the project into Vercel.** Import the GitHub repository at vercel.com, or run `npx vercel` in the project folder. Keep the defaults: `vercel.json` already sets everything.
3. **Add the environment variables** in Vercel under **Project Settings → Environment Variables**:
   - `NODE_ENV` = `production`
   - `DATABASE_URL` = the Neon connection string
   - `DB_SSL` = `true`
   - `SESSION_SECRET` = a new long random string
   - `ADMIN_EMAIL`, `ADMIN_PASSWORD` = a new admin account
   - `APP_ORIGIN` = `https://<your-project>.vercel.app`
4. **Create the tables once**, from your computer, in PowerShell:
   ```
   $env:DATABASE_URL="paste the Neon connection string"
   $env:DB_SSL="true"
   $env:ADMIN_EMAIL="your admin email"
   $env:ADMIN_PASSWORD="your new admin password"
   npm run db:setup
   ```
   Don't run `db:seed` on the live site unless you first change the demo password in `scripts/db-seed.js`.
5. **Deploy** with `npx vercel --prod`, or push to GitHub if the project is connected to the repository.

Other limits on Vercel:
- The login rate limit is counted separately by each running copy of the function, so it is weaker there.
- The first request after a quiet period is slower while the function starts.

## Deployment (Render, the alternative with instant live updates)

Live chat and map tracking use Socket.IO, which keeps a WebSocket connection open. **Vercel** runs serverless functions that stop after each request, so it can't keep these connections open. **Render** runs a normal Node.js server that stays on, supports WebSockets, and offers a hosted PostgreSQL database. Railway would also work, but Render's setup is the simplest for this project.

On the free plans, Render puts the web service to sleep after about 15 minutes without visitors, so the first visit afterwards takes up to a minute. The free database also expires after a limited time. Check Render's current plan limits before your demo.

1. **Push the project to GitHub.** `.gitignore` already keeps `.env` and `node_modules` out.
2. **Create the database.** In the Render dashboard, choose **New → Postgres**.
   - Name it `autolink-db` and pick a region near you, for example Singapore.
   - Choose the free plan and press **Create Database**.
   - When it is ready, copy its **Internal Database URL** and its **External Database URL**.
3. **Create the web service.** Choose **New → Web Service**, connect your GitHub account and pick the repository. Then set:
   - **Region:** the same as the database.
   - **Runtime:** Node.
   - **Build command:** `npm ci`.
   - **Start command:** `npm start`.
   - **Instance type:** Free.
4. **Add the environment variables** (under **Environment** on the web service):
   - `NODE_ENV` = `production`
   - `DATABASE_URL` = the **Internal** Database URL from step 2
   - `SESSION_SECRET` = a new long random string (see Setup, step 2)
   - `ADMIN_NAME`, `ADMIN_EMAIL`, `ADMIN_PASSWORD` = your admin account
   - `APP_ORIGIN` = your service address, for example `https://autolink.onrender.com`. Render shows the address at the top of the service page. If you only know it after the first deploy, add it then and choose **Manual Deploy → Deploy latest commit**.
5. **Create the tables and the admin account** from your own computer, using the **External** Database URL. In PowerShell, inside the project folder, run:
   ```
   $env:DATABASE_URL="paste the External Database URL here"
   $env:DB_SSL="true"
   $env:ADMIN_EMAIL="your admin email"
   $env:ADMIN_PASSWORD="your admin password"
   npm run db:setup
   npm run db:seed
   ```
   `db:seed` (the demo accounts) is optional. Close this PowerShell window afterwards so these values are forgotten.
6. **Test the site.** Open the `https://...onrender.com` address:
   - Log in as the client in one browser and as a mechanic in another (or a private window).
   - Run the demo story.
   - Location works because Render uses HTTPS.

To update the site later, push to GitHub. Render deploys every new commit automatically.
