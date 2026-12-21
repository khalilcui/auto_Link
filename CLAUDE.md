# Auto Link: project plan

Auto Link connects car owners with nearby mechanics. The owner posts a problem and an offer price, mechanics send counter-offers, both bargain in chat, the owner accepts one, sees how far away the mechanic is and when he will arrive, and pays cash.

University Web Technology project. It must be working and presentable within about one hour, so finish the core flow before adding extras.

## Rules for Claude Code

- Required stack (set by the teacher, don't change it): HTML, CSS and vanilla JavaScript in the browser; Node.js with Express on the server; PostgreSQL as the database. JavaScript is the only programming language, plus SQL for the database.
- No Supabase client, Firebase, React, Next.js, Tailwind, TypeScript, Python, PHP or ORM.
- Server packages: express, pg, bcryptjs, express-session, connect-pg-simple, socket.io, helmet, express-rate-limit, dotenv. Add nothing else without a real need.
- Browser libraries, served by Express from node_modules: three, gsap + ScrollTrigger, leaflet. Use an import map for three. Configure helmet's content security policy so these, the inline import map (use a nonce or hash) and OpenStreetMap tiles work.
- Work on one phase at a time. At the end of a phase, run it, fix errors, list what I must test, then stop.
- Don't ask me questions about small choices. Choose, tell me in one line, and continue.
- Website text is in clear, simple English. Prices are in "Rs."
- Secrets (DB_PASSWORD, SESSION_SECRET, ADMIN_PASSWORD) live only in `.env`. Create `.env.example` and put `.env` and `node_modules` in `.gitignore`.
- Every SQL query uses parameters ($1, $2). Never join user input into SQL text.
- Show user text with `textContent`, never `innerHTML`.
- Every form shows validation errors beside the field. Every list has loading, empty and error states.

## Files

Phase 1 is already built with `db/`, `scripts/`, `src/`, `public/` and the page addresses `/client`, `/mechanic` and `/admin`. Keep that structure and those addresses. Don't move or rebuild working files. Add new work beside them:

- Server: one route file per topic (cars, mechanics, requests, offers, admin) and one Socket.IO file, inside `src/`
- Browser: `car3d.js`, `home.js`, `geo.js`, `chat.js` and one file per dashboard, inside `public/`
- `scripts/`: a demo data script, run with `npm run db:seed`
- `public/assets/`: optional `car.glb`

## Look and feel

Reference: my own site https://layerhouse-burgers.vercel.app/ (a 3D object in front of huge type, which comes apart on scroll while labels point to each part). Use the same idea for a car, with its own identity.

- Colors: asphalt `#15181B`, panel `#1F2428`, lane white `#F3F1EA`, tail-light red `#FF4033`, headlight blue `#CFE6FF`, verified green `#4CC38A`.
- Type: one wide, heavy display face for headlines and one clean sans for everything else. Sentence case for labels and buttons.
- Dashboards use the same colors but are calm and readable: no 3D or scroll effects there.
- Mobile: bottom navigation on dashboards, large tap targets, no sideways scrolling at 360px.
- Nothing may overlap. On the reference site the "ROT" and "SCROLL" readouts sit on top of the paragraph and the button. Leave such decorative readouts out.
- Respect `prefers-reduced-motion`: show the assembled car and static sections.

### 3D car (home page `/`)

- Build a generic, unbranded sedan in `car3d.js` from separate, named Three.js groups: `body`, `hood`, `roof`, `doors`, `glass`, `engine`, `battery`, `radiator_ac`, `wheels` (4), `lights`, `chassis`. Use beveled ExtrudeGeometry from a side-profile Shape for the body panels, not plain boxes. The engine, battery and radiator must be recognizable when the hood lifts.
- Use MeshPhysicalMaterial with clearcoat for paint, transmission-free tinted glass, RoomEnvironment reflections, one key light, soft contact shadow.
- If `public/assets/car.glb` exists, load it instead and map its nodes to the same names. If it fails to load, use the built car.
- One GSAP timeline controlled by scroll, fully reversible:
  1. Hero: the car sits in front of the huge word AUTO LINK and turns slowly toward the pointer.
  2. The hood lifts, the engine rises, doors and wheels move outward, the roof goes up. Everything floats apart.
  3. The camera visits engine, battery, AC, tyres and paint. Each stop has a thin line to the part, its name, common problems, and a "Fix this" button.
  4. Parts fly back together, the headlights turn on, and the car drives off to reveal "Get your car fixed".
- Clicking a part opens `/client?part=engine` (login first if needed).
- Performance: pixel ratio capped at 1.75, pause rendering when off screen, under 150k triangles. If WebGL is missing, show a simple SVG car with the same links.

Other landing sections: how it works (3 steps), for mechanics, call to action, footer.

## Users and flows

**Client**
1. Registers as a client and adds a car (make, model, year).
2. Picks the broken part on a flat SVG car, writes the problem, adds an offer price, and sets the location with "Use my location" or by dragging a map pin.
3. Sees nearby verified mechanics: rating, experience, base rate, distance and estimated arrival. Sort by best match, nearest, cheapest or most experienced.
4. Gets offers live. Can counter, chat, or accept one offer.
5. After accepting: map with both positions, distance and arrival time, plus a 4-digit arrival code.
6. Gives the code to the mechanic on arrival. After the work: pays cash, leaves a 1-5 star rating and a comment.

**Mechanic**
1. Registers with CNIC, skills, years of experience, base rate and workshop location. Status is `pending` until an admin verifies him.
2. Switches Online/Offline. Sees open requests that match his skills, with distance but not the exact address.
3. Sends an offer, counters, chats.
4. After acceptance: sees the exact address, presses "On my way" (shares live location), enters the arrival code, then "Work finished, cash received".
5. Sees completed jobs, total earnings and reviews.

**Admin**: verify or reject mechanics (CNIC is visible only here), view all jobs, simple counts.

### Distance, arrival time and best match (`geo.js`)

- Get positions with `navigator.geolocation` (works on localhost and HTTPS only). If permission is denied, let the user drag a pin. Default map center: Wah Cantt (33.77, 72.75).
- Distance = haversine x 1.3 as a rough road distance. Minutes = distance / 25 km/h, minimum 3. Always show "about", for example "about 3.2 km away, about 8 min".
- While "On my way" is active, save the mechanic's position at most every 10 seconds. Stop when he arrives, the job ends or the page closes. The client's map updates through Socket.IO.
- Best match = 35% rating + 25% experience + 25% price + 15% distance, each scaled 0 to 1. Show the reason, for example "8 years experience, closest to you".
- Map: Leaflet with OpenStreetMap tiles and visible attribution.

## Database (PostgreSQL, `db/schema.sql`, safe to run again)

| Table | Main columns |
|---|---|
| users | id, email (unique, lower case), password_hash, role `client/mechanic/admin`, full_name, phone, created_at |
| mechanics | user_id, skills text[], experience_years, base_rate, bio, is_online, status `pending/verified/rejected`, rating_avg, jobs_done |
| mechanic_private | user_id, cnic, lat, lng |
| cars | id, owner_id, make, model, year |
| requests | id, client_id, car_id, part, description, offer_price, status `open/accepted/on_the_way/in_progress/done/cancelled`, mechanic_id, final_price |
| request_private | request_id, lat, lng, address |
| request_codes | request_id, arrival_code, failed_attempts |
| offers | id, request_id, mechanic_id, price, last_by `client/mechanic`, status `pending/accepted/rejected` |
| messages | id, offer_id, sender_id, body (max 500) |
| live_locations | request_id, lat, lng, updated_at |
| reviews | request_id (unique), client_id, mechanic_id, stars 1-5, comment |

Use foreign keys, CHECK constraints for roles, statuses, prices and stars, and indexes on foreign keys. `npm run db:setup` runs the schema and creates the admin from ADMIN_EMAIL and ADMIN_PASSWORD. The `session` table belongs to connect-pg-simple.

Keep the DB_* values in `.env` that Phase 1 uses.

## API (JSON, under `/api`)

| Route | Who | What |
|---|---|---|
| POST /auth/register, /auth/login, /auth/logout, GET /auth/me | anyone | accounts |
| GET, POST /cars | client | own cars |
| GET /mechanics/nearby?lat=&lng= | client | verified mechanics with rounded distance |
| PATCH /mechanics/me | mechanic | profile, online/offline |
| POST /requests, GET /requests/mine | client | create and list |
| GET /requests/open | verified mechanic | matching requests with rounded distance |
| GET /requests/:id | client or accepted mechanic | details |
| POST /requests/:id/offers | verified mechanic | send an offer |
| POST /offers/:id/counter, GET and POST /offers/:id/messages | both sides of that offer | bargain and chat |
| POST /offers/:id/accept | client | accept |
| POST /requests/:id/start, /arrive, /finish | accepted mechanic | move the job forward |
| POST /requests/:id/cancel, /review | client | cancel or review |
| GET /admin/mechanics, /admin/jobs, PATCH /admin/mechanics/:id | admin | manage |

Errors always look like `{ "error": "Clear message" }` with the right status code (400, 401, 403, 404, 409).

### Live updates (Socket.IO)

- Share the Express session with Socket.IO and refuse sockets without a login.
- Before a socket joins `offer:<id>` or `job:<id>`, check in the database that this user belongs to it.
- Events: `request:new`, `offer:new`, `offer:updated`, `message:new`, `job:status`, `job:location`.
- Save to the database first, then send the event.

### Security

- Hash passwords with bcryptjs (cost 10), minimum 8 characters. Login errors don't say whether the email exists. Limit login attempts.
- Session cookie: httpOnly, sameSite lax, secure in production. Create a new session id at login. For every changing request, check that the Origin header matches the site.
- Registration accepts only `client` or `mechanic`. Any other role gets a 400 error. Users can't change their own role, verification status, rating or job count.
- Check permissions on the server in every route: role, ownership and current status. Hiding a button is not enough.
- CNIC and exact mechanic location are returned only to that mechanic and admins. The exact request address and live location go only to the client and the accepted mechanic. The arrival code goes only to the client, and allows 5 wrong tries.
- Accepting an offer runs in one transaction: lock the request with `SELECT ... FOR UPDATE`, check it is still open, accept one offer, reject the others, create the code.
- Use only made-up CNIC numbers such as 00000-0000000-0. Say this beside the CNIC field.

## Phases

### Phase 1: base, database, login (DONE)
Working: users and session tables, db:setup, register/login/logout, role protection, starter dashboards. Change only what a later phase needs. Phase 1 used navy and orange, so Phase 2 starts by switching to the colors in this file.

### Phase 2: 3D landing page
Everything in "3D car", plus the other landing sections.
Done when: the car comes apart and back together smoothly in both scroll directions, and part buttons open the correct request form.

### Phase 3: requests, offers, bargaining
First add the tables from "Database" that don't exist yet, without dropping users or sessions.
Client and mechanic dashboards: cars, new request, nearby mechanics, live offers, counter-offers, chat, accept, arrival code, finish, review.
Done when: the full story works in two browsers without refreshing.

### Phase 4: live map, admin, final check
Live location with distance and arrival time, admin page, demo data, mobile layout, README, bug fixing.
Done when: the demo story below works from start to end with no console errors.

If time runs out, skip in this order: demo data, admin counts, SVG fallback car. Never skip server permission checks, accepting an offer or the arrival code.

## Demo story

1. Open the home page and scroll: the car comes apart and rebuilds.
2. Click the engine, log in as a client, post "Engine overheating, Rs. 1,500".
3. In a second browser, the mechanic sees it with the distance and offers Rs. 2,200.
4. The client counters Rs. 1,800. The mechanic agrees in chat. The client accepts.
5. The mechanic presses "On my way". The client sees him on the map with distance and arrival time.
6. Arrival code, work finished, cash, five stars.
