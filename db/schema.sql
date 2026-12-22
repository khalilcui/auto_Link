-- Auto Link database schema (PostgreSQL).
-- Every statement uses IF NOT EXISTS, so npm run db:setup can run again without dropping data.
-- Foreign keys link the tables; CHECK constraints stop wrong roles, statuses, prices and stars.

CREATE TABLE IF NOT EXISTS users ( -- create the table only if it is missing
  id            SERIAL PRIMARY KEY, -- unique number for each user, made automatically
  name          VARCHAR(100) NOT NULL, -- full name shown in the app
  email         VARCHAR(150) NOT NULL UNIQUE, -- login email, no two users may share one
  phone         VARCHAR(30), -- optional phone number
  password_hash VARCHAR(100) NOT NULL, -- bcrypt hash, never the plain password
  role          VARCHAR(20)  NOT NULL CHECK (role IN ('client', 'mechanic', 'admin')), -- only these three roles are allowed
  created_at    TIMESTAMP    NOT NULL DEFAULT NOW() -- when the account was made
);

-- Session store used by connect-pg-simple
CREATE TABLE IF NOT EXISTS "session" ( -- create the table only if it is missing
  "sid"    VARCHAR      NOT NULL PRIMARY KEY, -- session id stored in the browser cookie
  "sess"   JSON         NOT NULL, -- session data, e.g. the logged-in user
  "expire" TIMESTAMP(6) NOT NULL -- when the session runs out
);
CREATE INDEX IF NOT EXISTS "IDX_session_expire" ON "session" ("expire"); -- makes searching session by expire fast

-- ---------- Phase 3 tables (safe to run again: nothing is dropped) ----------

-- Public mechanic profile (status, skills, prices, rating)
CREATE TABLE IF NOT EXISTS mechanics ( -- create the table only if it is missing
  user_id          INT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, -- same id as in users; deleting the user deletes this row
  skills           TEXT[]       NOT NULL DEFAULT '{}', -- list of parts he can fix, e.g. {engine,ac}
  experience_years INT          NOT NULL DEFAULT 0 CHECK (experience_years BETWEEN 0 AND 60), -- years of experience, 0 to 60
  base_rate        INT          NOT NULL DEFAULT 0 CHECK (base_rate >= 0), -- starting price in Rs.
  bio              VARCHAR(300) NOT NULL DEFAULT '', -- short text about the mechanic
  is_online        BOOLEAN      NOT NULL DEFAULT FALSE, -- Online/Offline switch
  status           VARCHAR(10)  NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'verified', 'rejected')), -- admin check: pending, verified or rejected
  rating_avg       NUMERIC(3,2) NOT NULL DEFAULT 0 CHECK (rating_avg BETWEEN 0 AND 5), -- average stars from reviews, 0 to 5
  jobs_done        INT          NOT NULL DEFAULT 0 CHECK (jobs_done >= 0) -- number of finished jobs
);

-- Private mechanic data: only the mechanic and admins may see it
CREATE TABLE IF NOT EXISTS mechanic_private ( -- create the table only if it is missing
  user_id INT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, -- the mechanic
  cnic    VARCHAR(15), -- made-up CNIC, visible only to him and admins
  lat     DOUBLE PRECISION CHECK (lat BETWEEN -90 AND 90), -- workshop latitude
  lng     DOUBLE PRECISION CHECK (lng BETWEEN -180 AND 180), -- workshop longitude
  area    VARCHAR(120) NOT NULL DEFAULT '' -- area name, e.g. Wah Cantt
);

-- Cars owned by clients
CREATE TABLE IF NOT EXISTS cars ( -- create the table only if it is missing
  id         SERIAL PRIMARY KEY, -- car number
  owner_id   INT         NOT NULL REFERENCES users(id) ON DELETE CASCADE, -- the client who owns it
  make       VARCHAR(40) NOT NULL, -- e.g. Toyota
  model      VARCHAR(40) NOT NULL, -- e.g. Corolla
  year       INT         NOT NULL CHECK (year BETWEEN 1960 AND 2035), -- model year
  created_at TIMESTAMP   NOT NULL DEFAULT NOW() -- when it was added
);
CREATE INDEX IF NOT EXISTS idx_cars_owner ON cars (owner_id); -- makes searching cars by owner_id fast

-- Repair requests posted by clients
CREATE TABLE IF NOT EXISTS requests ( -- create the table only if it is missing
  id          SERIAL PRIMARY KEY, -- request number
  client_id   INT          NOT NULL REFERENCES users(id) ON DELETE CASCADE, -- client who posted it
  car_id      INT          NOT NULL REFERENCES cars(id) ON DELETE CASCADE, -- which car
  part        VARCHAR(20)  NOT NULL CHECK (part IN ('engine', 'battery', 'ac', 'tyres', 'brakes', 'paint', 'lights')), -- which part, same list as the app
  description VARCHAR(500) NOT NULL, -- what is wrong, max 500 characters
  offer_price INT          NOT NULL CHECK (offer_price > 0), -- client's own price in Rs.
  status      VARCHAR(12)  NOT NULL DEFAULT 'open' -- where the job is now
              CHECK (status IN ('open', 'accepted', 'on_the_way', 'in_progress', 'done', 'cancelled')), -- allowed request statuses
  mechanic_id INT          REFERENCES users(id), -- accepted mechanic, empty until an offer is accepted
  final_price INT          CHECK (final_price IS NULL OR final_price > 0), -- agreed price after accepting
  created_at  TIMESTAMP    NOT NULL DEFAULT NOW(), -- when it was posted
  updated_at  TIMESTAMP    NOT NULL DEFAULT NOW() -- last change
);
CREATE INDEX IF NOT EXISTS idx_requests_client ON requests (client_id); -- makes searching requests by client_id fast
CREATE INDEX IF NOT EXISTS idx_requests_car ON requests (car_id); -- makes searching requests by car_id fast
CREATE INDEX IF NOT EXISTS idx_requests_mechanic ON requests (mechanic_id); -- makes searching requests by mechanic_id fast
CREATE INDEX IF NOT EXISTS idx_requests_status ON requests (status); -- makes searching requests by status fast

-- Exact request location: only the client and the accepted mechanic may see it
CREATE TABLE IF NOT EXISTS request_private ( -- create the table only if it is missing
  request_id INT PRIMARY KEY REFERENCES requests(id) ON DELETE CASCADE, -- the request
  lat        DOUBLE PRECISION NOT NULL CHECK (lat BETWEEN -90 AND 90), -- exact latitude
  lng        DOUBLE PRECISION NOT NULL CHECK (lng BETWEEN -180 AND 180), -- exact longitude
  address    VARCHAR(200) NOT NULL -- exact address, only for the client and accepted mechanic
);

-- 4-digit arrival code: only the client sees it
CREATE TABLE IF NOT EXISTS request_codes ( -- create the table only if it is missing
  request_id      INT PRIMARY KEY REFERENCES requests(id) ON DELETE CASCADE, -- the request
  arrival_code    CHAR(4) NOT NULL CHECK (arrival_code ~ '^[0-9]{4}$'), -- exactly 4 digits
  failed_attempts INT     NOT NULL DEFAULT 0 CHECK (failed_attempts BETWEEN 0 AND 5) -- wrong tries, at most 5
);

-- Price offers from mechanics (one per mechanic per request, countered back and forth)
CREATE TABLE IF NOT EXISTS offers ( -- create the table only if it is missing
  id          SERIAL PRIMARY KEY, -- offer number
  request_id  INT         NOT NULL REFERENCES requests(id) ON DELETE CASCADE, -- which request
  mechanic_id INT         NOT NULL REFERENCES users(id) ON DELETE CASCADE, -- which mechanic
  price       INT         NOT NULL CHECK (price > 0), -- current price in Rs.
  last_by     VARCHAR(10) NOT NULL CHECK (last_by IN ('client', 'mechanic')), -- who set the current price
  status      VARCHAR(10) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'rejected')), -- pending until accepted or rejected
  created_at  TIMESTAMP   NOT NULL DEFAULT NOW(), -- when it was sent
  updated_at  TIMESTAMP   NOT NULL DEFAULT NOW(), -- last counter-offer
  UNIQUE (request_id, mechanic_id) -- one offer per mechanic per request
);
CREATE INDEX IF NOT EXISTS idx_offers_request ON offers (request_id); -- makes searching offers by request_id fast
CREATE INDEX IF NOT EXISTS idx_offers_mechanic ON offers (mechanic_id); -- makes searching offers by mechanic_id fast

-- Chat messages inside one offer
CREATE TABLE IF NOT EXISTS messages ( -- create the table only if it is missing
  id         SERIAL PRIMARY KEY, -- message number
  offer_id   INT          NOT NULL REFERENCES offers(id) ON DELETE CASCADE, -- chat belongs to one offer
  sender_id  INT          NOT NULL REFERENCES users(id) ON DELETE CASCADE, -- who wrote it
  body       VARCHAR(500) NOT NULL CHECK (char_length(body) BETWEEN 1 AND 500), -- text, 1 to 500 characters
  created_at TIMESTAMP    NOT NULL DEFAULT NOW() -- when it was sent
);
CREATE INDEX IF NOT EXISTS idx_messages_offer ON messages (offer_id); -- makes searching messages by offer_id fast
CREATE INDEX IF NOT EXISTS idx_messages_sender ON messages (sender_id); -- makes searching messages by sender_id fast

-- Mechanic's live position while on the way (used in Phase 4)
CREATE TABLE IF NOT EXISTS live_locations ( -- create the table only if it is missing
  request_id INT PRIMARY KEY REFERENCES requests(id) ON DELETE CASCADE, -- one position per job
  lat        DOUBLE PRECISION NOT NULL, -- mechanic latitude
  lng        DOUBLE PRECISION NOT NULL, -- mechanic longitude
  updated_at TIMESTAMP NOT NULL DEFAULT NOW() -- when it was saved
);

-- One review per finished request
CREATE TABLE IF NOT EXISTS reviews ( -- create the table only if it is missing
  id          SERIAL PRIMARY KEY, -- review number
  request_id  INT          NOT NULL UNIQUE REFERENCES requests(id) ON DELETE CASCADE, -- one review per request (UNIQUE)
  client_id   INT          NOT NULL REFERENCES users(id) ON DELETE CASCADE, -- who wrote it
  mechanic_id INT          NOT NULL REFERENCES users(id) ON DELETE CASCADE, -- who is rated
  stars       INT          NOT NULL CHECK (stars BETWEEN 1 AND 5), -- 1 to 5 stars
  comment     VARCHAR(500) NOT NULL DEFAULT '', -- optional text
  created_at  TIMESTAMP    NOT NULL DEFAULT NOW() -- when it was written
);
CREATE INDEX IF NOT EXISTS idx_reviews_client ON reviews (client_id); -- makes searching reviews by client_id fast
CREATE INDEX IF NOT EXISTS idx_reviews_mechanic ON reviews (mechanic_id); -- makes searching reviews by mechanic_id fast

-- Profile pictures (also in db/migrations/001_avatars.sql for databases that already exist)
CREATE TABLE IF NOT EXISTS avatars ( -- one small picture per user
  user_id    INT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, -- whose picture; deleting the user deletes it
  mime       VARCHAR(20) NOT NULL CHECK (mime IN ('image/jpeg', 'image/png', 'image/webp')), -- only these three types (no SVG)
  data       BYTEA       NOT NULL CHECK (octet_length(data) BETWEEN 1 AND 1048576), -- the image bytes, at most 1 MB
  updated_at TIMESTAMP   NOT NULL DEFAULT NOW() -- changes on every upload (used as a version in picture links)
);
