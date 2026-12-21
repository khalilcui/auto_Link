# Auto Link: viva notes

Auto Link connects car owners with nearby mechanics. A client posts a problem and a price. Verified mechanics send offers, both sides bargain and chat, and the client accepts one offer. The mechanic arrives, checks a 4-digit code, finishes the work and gets paid in cash. Then the client leaves a rating.

**Stack (set by the teacher):** HTML, CSS and vanilla JavaScript in the browser; Node.js with Express on the server; PostgreSQL as the database. Live updates use Socket.IO.

---

## 1. How one request travels: browser → Express → PostgreSQL

Example: the client presses **Accept Rs. 1,800** on an offer.

1. **Browser (`public/js/client.js`)**: the button calls `UI.api('/offers/12/accept', { method: 'POST' })`.
2. **Browser (`public/js/ui.js`)**: `api()` runs `fetch('/api/offers/12/accept', ...)`. The browser adds the session cookie `autolink.sid` and the `Origin` header automatically.
3. **Express (`src/server.js`)**: the request passes through these steps in order:
   1. `helmet`, which adds security headers to the answer.
   2. `express.json()`, which reads the JSON body.
   3. `express-session`, which looks up the cookie's session row in the PostgreSQL `session` table and fills `req.session.user`.
   4. `checkOrigin` (`src/middleware/security.js`), which rejects the request if it came from another website.
   5. The router for `/api/offers` (`src/routes/offers.js`).
4. **Route checks**: `requireRole('client')` (`src/middleware/auth.js`) refuses anyone who is not a logged-in client. The route then checks that this client owns the request.
5. **PostgreSQL (`src/db.js` pool)**: the route runs one transaction:
   - `BEGIN`
   - `SELECT ... FROM requests WHERE id = $1 FOR UPDATE` locks the request row, so two clicks can't accept two offers.
   - It checks the request is still `open`.
   - It sets this offer to `accepted` and all other pending offers to `rejected`.
   - It sets the request to `accepted` with `mechanic_id` and `final_price`.
   - It inserts a random 4-digit `arrival_code`.
   - `COMMIT`, so either everything is saved or nothing is (`ROLLBACK` on any error).
6. **Socket.IO (`src/socket.js`)**: after saving, `emitTo()` sends `offer:updated` to the winning mechanic and to the rejected ones. Each user only listens in their own room `user:<id>`.
7. **Answer**: Express sends `{ "status": "accepted" }`. The client page reloads the request and shows the arrival code. The mechanic's page receives the event and shows the job with the exact address, without refreshing.

Every query uses parameters (`$1`, `$2`), never text joined with user input, so SQL injection is not possible.

---

## 2. What each file does

### Server (`src/`)
| File | What it does |
|---|---|
| `app.js` | The Express app (shared by `server.js` and Vercel's `api/index.js`): security headers (helmet and CSP with a nonce), sessions stored in PostgreSQL, static files, all API routes, and dashboard protection by role. |
| `server.js` | The normal server for `npm start`: runs `app.js` on an HTTP server and starts Socket.IO on it. |
| `../api/index.js` | Vercel entry point: exports the app so Vercel can run it as a serverless function (settings in `vercel.json`). |
| `config.js` | All settings that change between this computer and the host, read from environment variables: `PORT`, `DATABASE_URL` (or the `DB_*` values), `DB_SSL`, `NODE_ENV` and `APP_ORIGIN` (the allowed website address). |
| `db.js` | One shared PostgreSQL connection pool, using the settings from `config.js`. |
| `socket.js` | Socket.IO setup. It shares the login session, refuses sockets without a login, and puts each user in a private room `user:<id>`. `emitTo()` sends events to chosen users. |
| `middleware/auth.js` | `requireRole(...)`: pages redirect to login (with `?next=`) and API routes answer 401 or 403. |
| `middleware/security.js` | Origin check for changing requests (CSRF protection), and the login rate limit (10 failed tries per 15 minutes). |
| `lib/geo.js` | Haversine distance × 1.3 (rough road distance), arrival time at 25 km/h (at least 3 minutes), and rounding to 0.5 km for privacy. |
| `lib/http.js` | `httpError`, `wrap` (one place for errors, always `{ "error": "..." }`), and number checks. |
| `lib/constants.js` | List of parts and active job statuses. |
| `routes/auth.js` | Register (client or mechanic only, bcrypt cost 10), login (new session id), logout, and `me`. |
| `routes/cars.js` | A client's own cars: list and add. |
| `routes/mechanics.js` | A mechanic's own profile (skills, rate, location, made-up CNIC) and online switch. A client can list verified mechanics nearby. |
| `routes/requests.js` | Post a request, save the mechanic's live location (`POST /:id/location`, at most every 10 seconds), list your own requests, list open requests for verified mechanics, request details (address and code only for the right people), send an offer, job steps (start, arrive with code, finish), cancel, review, and the best-match score. |
| `routes/offers.js` | A mechanic's offers, counter-offers (taking turns), chat messages, and accepting an offer in one transaction. |
| `routes/admin.js` | Admin only: list mechanics with CNIC, verify or reject, all jobs, and counts. |

### Database and scripts
| File | What it does |
|---|---|
| `db/schema.sql` | All 12 tables with foreign keys, CHECK constraints and indexes. Every statement uses `IF NOT EXISTS`, so it is safe to run again. |
| `scripts/db-setup.js` | `npm run db:setup` creates the `autolink` database if it is missing (only locally; on a host `DATABASE_URL` already points to a ready database), runs the schema, and creates the admin from `.env`. |
| `scripts/db-seed.js` | `npm run db:seed` creates the demo client (with a car) and two verified mechanics near Wah Cantt. |

### Browser (`public/`)
| File | What it does |
|---|---|
| `home.html`, `js/home.js`, `js/car3d.js`, `css/home.css` | 3D home page. `car3d.js` builds the car from named Three.js parts. `home.js` runs the GSAP ScrollTrigger timeline (car comes apart, camera stops, labels, "Fix this"), fits the big words to the screen, and handles reduced motion and the SVG fallback. |
| `login.html`, `js/auth.js` | Login and register forms with errors beside each field. After login it returns to `?next=`. |
| `client/index.html`, `js/client.js` | Client dashboard: SVG car picker, request form with a draggable map pin, live map of the coming mechanic, live offers with sorting and the Best match tag, counter-offers, accept, arrival code, and rating. |
| `mechanic/index.html`, `js/mechanic.js` | Mechanic dashboard: online switch, live matching requests, offers and counters, the active job steps, "On my way" location sharing with a map, earnings, history and profile. |
| `admin/index.html`, `js/admin.js` | Admin dashboard: counts, verify or reject mechanics, and all jobs. |
| `js/ui.js` | Shared helpers: `api()`, safe element builder `el()` (uses `textContent`), toasts, button feedback, loading, empty and error states, the menu, and the Socket.IO connection. |
| `js/chat.js` | Chat drawer for one offer, with live messages. |
| `js/geo.js` | "Use my location" (`navigator.geolocation`), following the position while driving (`watchPosition`), a list of nearby areas, and the same distance and arrival-time formulas as the server. |
| `js/map.js` | Small wrapper around Leaflet: an OpenStreetMap map with a red client pin and a blue mechanic pin, a draggable pin, and zoom to show both. |
| `css/style.css`, `css/app.css` | Shared colours and forms; the dashboard design (sidebar, bottom menu on phones, tile grid). |

---

## 3. Live map: how "On my way" tracking works

1. The mechanic presses **On my way**. `POST /api/requests/:id/start` sets the job to `on_the_way`.
2. `mechanic.js` starts `navigator.geolocation.watchPosition` (through `Geo.watch`). This works only on `localhost` or HTTPS. If location is off or denied, the mechanic drags his blue pin on the map instead.
3. Every new position is queued, and the newest one is sent at most once every 10 seconds with `POST /api/requests/:id/location`.
4. The server checks that this is the accepted mechanic and that the job is `on_the_way`. It saves the position in `live_locations` (one row per job). The SQL ignores updates that come less than 9 seconds after the last one, so the limit holds even if someone calls the API directly.
5. After saving, the server sends `job:location` with the position, distance and arrival time to the client (and the mechanic).
6. `client.js` moves the blue pin on its Leaflet map and shows, for example, "about 3.2 km away, about 8 min".
7. Sharing stops when the code is entered (the server deletes the `live_locations` row), when the job is cancelled, or when the mechanic closes the page (`pagehide`).

Only the client and the accepted mechanic can see the live position. `GET /requests/:id` returns `live` only to them.

---

## 4. Likely viva questions

1. **Why are passwords hashed, and how?**
   If the database leaks, nobody can read the passwords. We use bcryptjs with cost 10. It adds a random salt and is deliberately slow, which makes guessing expensive. Login uses `bcrypt.compare`.

2. **Where are sessions stored, and why there?**
   In the PostgreSQL `session` table through `connect-pg-simple`. Logins survive a server restart, and the browser only holds a random session id in an httpOnly cookie.

3. **What is session fixation, and how do you prevent it?**
   An attacker plants a known session id before the victim logs in. We call `req.session.regenerate()` at login, so the user always gets a new id.

4. **How do you stop SQL injection?**
   Every query uses parameters such as `$1` and `$2`. The `pg` library sends the values separately from the SQL text, so input can never change the query.

5. **How do you stop XSS (script injection)?**
   User text is always shown with `textContent` (inside `UI.el`), never `innerHTML`. Helmet's Content Security Policy also only allows our own scripts, plus the import map with a per-request nonce.

6. **What does the Origin check do?**
   For POST and PATCH requests, the `Origin` (or `Referer`) header must equal our own site. Another website can't make the browser send a changing request with our cookie (CSRF). Together with `sameSite: 'lax'`, this is our CSRF protection.

7. **How is the login rate limit built?**
   `express-rate-limit` on `/api/auth/login`: 10 failed attempts per IP in 15 minutes. Successful logins don't count. After that the server answers 429 with a clear message.

8. **How does role protection work?**
   The `requireRole('client')` middleware checks `req.session.user.role` on the server. Pages redirect, and APIs answer 401 (not logged in) or 403 (wrong role). Hiding a button is not security; the server checks every route.

9. **Why one transaction with `SELECT ... FOR UPDATE` when accepting?**
   The lock makes a second accept wait. When it continues, the request is no longer `open`, so it fails with 409. Without the lock, two offers could both be accepted.

10. **Who can see the exact address and the arrival code?**
    The address is visible only to the client and the accepted mechanic (`GET /requests/:id` checks this). The code is visible only to the client. Open requests show mechanics only a distance rounded to 0.5 km.

11. **How do you calculate distance and arrival time?**
    Haversine (the straight-line distance on the Earth) × 1.3 as a rough road distance. Minutes = km ÷ 25 km/h × 60, at least 3. We always show "about".

12. **How is "Best match" calculated?**
    35% rating + 25% experience + 25% price + 15% distance. Each is scaled from 0 to 1 against the other offers (cheaper and nearer score higher). The highest total gets the tag, with a reason such as "8 years experience, closest to you".

13. **How do live updates work?**
    Socket.IO shares the Express session, so it knows who is connected and refuses guests. Each user joins only `user:<id>`. A route saves to PostgreSQL first, then calls `emitTo()`. The page then reloads the data through the normal API, which checks permissions again.

14. **Why can't someone listen to another person's chat?**
    Clients never choose rooms; the server puts each socket in its own user room. Message events go only to the two sides of that offer, and `GET /offers/:id/messages` checks that you are one of them.

15. **How does bargaining work?**
    The mechanic sends a price (`last_by = 'mechanic'`). The client can counter, then the mechanic can agree or counter, and so on. The server makes them take turns: you can't counter your own last price. The client can accept at the current price.

16. **What happens with a wrong arrival code?**
    The code row is locked, a wrong try increases `failed_attempts`, and the mechanic sees how many tries are left. After 5 wrong tries the server answers 429.

17. **Why do you need foreign keys and CHECK constraints when the server already checks?**
    The database is the last line of defence. A bug can't save a wrong status, a negative price, 6 stars or a review for a missing request.

18. **Why are mechanics verified by an admin?**
    Clients let a stranger work on their car, so an admin checks the profile (with a made-up CNIC in this demo). Only verified mechanics can see requests, go online and send offers, and the server enforces this in every route.

19. **How does the 3D scroll animation reverse smoothly?**
    One GSAP timeline is tied to the scroll position (`scrub`). It only changes numbers (explode amount, camera position, headlights, drive). Every frame, `car3d.js` turns those numbers into part positions, so scrolling up simply plays the numbers backwards.

20. **What happens if the user prefers less motion, or WebGL is missing?**
    With `prefers-reduced-motion`, the page shows the assembled car and static sections with no scroll story. Without WebGL, a simple SVG car with the same "Fix this" links is shown.

21. **How does live tracking work, and why only every 10 seconds?**
    The browser follows the GPS position with `watchPosition`. The page sends the newest point at most every 10 seconds, and the server ignores faster updates. This saves battery, data and database writes, and 10 seconds is enough for a car moving in the city. See section 3.

22. **What if the mechanic's location permission is denied?**
    `Geo.watch` reports the error, the page explains it, and the mechanic can drag his pin on the map. The dragged position is sent the same way, so the client still sees him move.

23. **What changes when the app runs on Vercel?**
    Vercel runs `api/index.js` (which exports the Express app from `src/app.js`) as a serverless function: it starts for a request and stops soon after. Socket.IO needs one server process that stays running with an open connection to every browser, so on Vercel there is no live connection. The pages notice this (`window.io` is missing) and `UI.poll` asks the API for changes every 5 seconds, redrawing only when the data changed. Everything still works, just up to 5 seconds later. On a normal server (`npm start` or Render) Socket.IO gives instant updates.

24. **How do you keep secrets out of GitHub?**
    Passwords and the session secret are only in `.env`, which is listed in `.gitignore`. The code reads them from environment variables (`src/config.js`). `.env.example` lists the names with empty values. On Render the same names are typed into the Environment settings.

---

## 5. Demo logins (after `npm run db:seed`)

| Role | Email | Password |
|---|---|---|
| Client | client@autolink.demo | Demo12345 |
| Mechanic (verified, Wah Cantt) | mechanic1@autolink.demo | Demo12345 |
| Mechanic (verified, Taxila) | mechanic2@autolink.demo | Demo12345 |
| Admin | ADMIN_EMAIL in `.env` | ADMIN_PASSWORD in `.env` |
