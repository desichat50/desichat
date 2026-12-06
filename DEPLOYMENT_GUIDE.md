# BharatChat — Free Production Deployment Guide (Supabase + Vercel + Render)

BharatChat uses a **zero-dependency Node.js HTTP + native WebSocket server** (`server.js`) and a **Supabase PostgreSQL** adapter (`db.js`).  
Because Vercel serverless functions do not hold long-lived raw WebSocket connections, the cleanest **$0/month** production setup is:

1. **Database (Free): Supabase PostgreSQL**
2. **WebSocket + API Backend (Free): Render.com (Web Service) or Railway**
3. **Frontend CDN (Free): Vercel (`public/` + `vercel.json`)** — *or serve everything directly from Render on one URL!*

---

## Step 1: Set Up Supabase (Free Tier)
1. Create a free project at [supabase.com](https://supabase.com).
2. Open **SQL Editor** and run [`supabase-schema.sql`](./supabase-schema.sql).
3. Go to **Project Settings → API** and copy:
   - `Project URL` → `SUPABASE_URL`
   - `service_role` secret key → `SUPABASE_SERVICE_ROLE_KEY`

---

## Step 2: Deploy Backend (`server.js`) on Render (Free)
1. Push your repo to GitHub.
2. In [render.com](https://render.com), click **New → Web Service** and connect the repo:
   - **Root Directory:** `desi-chat-room`
   - **Build Command:** *(leave empty — zero npm dependencies!)*
   - **Start Command:** `node server.js`
3. Add **Environment Variables** (see [`.env.example`](./.env.example)):
   - `NODE_ENV=production`
   - `ADMIN_PASSCODE=your-strong-admin-passcode`
   - `SUPABASE_URL=https://YOUR_PROJECT_ID.supabase.co`
   - `SUPABASE_SERVICE_ROLE_KEY=your-service-role-key`
4. Deploy! You get a live `https://bharatchat-ws.onrender.com` URL (supports `wss://` WebSockets out of the box).

---

## Step 3: Connect Vercel Frontend (Optional if using separate CDN)
1. Update [`vercel.json`](./vercel.json) with your Render URL (`https://YOUR_RENDER_OR_RAILWAY_URL/api/$1`).
2. In `public/app.js`, set `window.BHARATCHAT_WS_URL = "wss://YOUR_RENDER_URL"` (or deploy directly from Render so both HTTP + WS share the same origin with zero CORS config).
3. In Vercel, import the repo with **Root Directory:** `desi-chat-room`.
