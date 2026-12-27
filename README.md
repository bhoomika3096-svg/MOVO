# MOVO
Move through your day, without the wait. A virtual queue app: customers join and track queues, owners run them live.

## Run locally (Node 22, Docker)
    docker compose up -d
    cd backend && cp .env.example .env    # set JWT_SECRET
    npm install && npx prisma generate && npm run db && npm run seed && npm run dev
    # second terminal
    cd frontend && npm install && npm run dev
Open http://localhost:5173

Demo logins (password `Demo@1234`): `customer@movo.test`, `owner@movo.test`. All businesses are fictional demo data.

## How it works
- React + Vite talks to Express over REST; Vite proxies `/api` and `/socket.io`.
- Auth: bcrypt hashes, JWT in an HTTP-only, SameSite=Strict cookie. Owner queries are filtered by ownerId.
- Real time: sockets join `user:<id>` from the cookie. Changes emit `queue:changed`; clients refetch.
- Tokens: a transaction locks the business row before issuing one. `activeKey` is unique, so a user can't join twice.
- Wait estimate: (remaining time of called/serving customers + service time of those ahead) / counters. It assumes counters are interchangeable.
- Trade-off: token numbers never reset; daily queue sessions are future work.

## API (all under /api)
POST auth/register, auth/login, auth/logout; GET auth/me; GET businesses?q=
Customer: GET me/queue; POST businesses/:id/join {serviceId}; POST me/queue/:id/leave
Owner: GET owner; POST owner/:id/next; POST owner/:id/open {isOpen}; POST owner/entries/:id {status}

## Deployment
Host PostgreSQL, run `npm run db`, then `npm run build && npm start` with `NODE_ENV=production` and env vars set (without a .env file, run `node dist/server.js`). Serve `frontend/dist` on the same domain and proxy `/api` and `/socket.io` (with WebSockets) to the API. Behind a proxy, configure Express `trust proxy` for rate limiting.

## Status
Implemented (type-checked and built, not yet run against a database): the features above.
Not implemented: appointments, staff and admin roles, business registration and settings, notifications, analytics charts, history, profiles, separate landing and business pages, routing, Tailwind, TanStack Query, automated tests, CI.
