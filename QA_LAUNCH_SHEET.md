# BharatChat (`desi-chat-room`) — PM & QA Pre-Live Launch Sheet

**Target Capacity:** 2,000+ Daily Active Users (~100–250 concurrent)  
**Target Fonts:** `Noto Sans` & `Roboto`  
**Verified Viewports:** Mobile `375 × 812` & Desktop `1280 × 840`  

---

## 1. End-to-End QA Verification Sheet

| Test Case | Flow Tested | Observed Result | Status |
|---|---|---|---|
| **Guest Join (Mobile `375×812`)** | Join via `#joinScreen` -> 1-col `.form-grid` | `.join-card` `347px`, `#chatApp` `375px` exact, `Send` & `👥` 100% inside viewport | ✅ PASS |
| **Returning Verified Direct Login** | `#tabDirectLogin` -> `nikita@example.com` -> OTP `266515` | Restored `✓ Verified (Friends, DMs, Cam Unlocked)` | ✅ PASS |
| **Email OTP Verification** | `#btnOpenVerify` -> `#btnSendOtp` -> `#btnCheckOtp` | `#emailStatusTag` updated to `Verified ✓`; persisted in `users-db.json` | ✅ PASS |
| **Instagram / Social ID Blocker** | Sent `"Add me @nikita_99"` in public room | Blocked with `"🚫 Instagram / Social IDs (@handles) are not allowed in public chat!"` | ✅ PASS |
| **Spaced Mobile Number Blocker** | Sent `"98 76 54 32 10"` in public room | Blocked with `"🚫 Mobile numbers are not allowed in public chat!"` | ✅ PASS |
| **Dynamic Admin Blocked Words** | Added `, promocode` in `#adminBlockedWords` -> Save -> sent `"use promocode"` | Blocked live with `"🚫 That word/message is blocked by Admin rules!"` | ✅ PASS |
| **Public Room Disappearing Photo** | Selected `⏱️ 15s` -> uploaded image | `.room-snap-wrap` rendered **open by default** with `⏱️ 15s` timer & server auto-expire | ✅ PASS |
| **Personal DM Snapchat Photo + Alert** | `Nikita_DL` DM -> opened `15s` `.snap-card` -> `#btnSimScreenshot` -> `#btnCloseSnap` | `#snapBlurShield` activated; `"⚠️ Nikita took a screenshot!"` + `"💨 Photo disappeared"` in DM | ✅ PASS |
| **Highlighted Whisper** | Clicked `🤫` on member -> sent whisper | Bright gold `.whisper-card` highlighted in `#messagesStream` | ✅ PASS |
| **Add-to-Friend & Online Alert** | `➕` Friend Request -> Accept -> `#friendsModal` | Saved by email; notifies when friend comes online | ✅ PASS |
| **Go Live & Cam Call** | `#btnGoLive` (`🔴 Live ON`) + `📹` Call request | WebRTC offer/answer/ICE signaling ready | ✅ PASS |
| **Admin Security** | `#adminPassInput` check | Empty password field, no hardcoded default shown | ✅ PASS |

---

## 2. Critical Infrastructure Checklist Before Going Live Tonight (9:00 PM)

> **Important PM Note on Vercel + 2,000 DAU:**  
> `desi-chat-room/server.js` uses a **stateful Node.js WebSocket server + local JSON files (`admin-state.json`, `users-db.json`)**. Vercel Serverless Functions **cannot** run persistent WebSockets or keep local JSON files across cold starts.

To handle **2,000 daily users** reliably tonight, choose one of these two deployment setups:

1. **Fastest for 9:00 PM Tonight (Recommended): Persistent Node Host + Supabase Postgres**
   - Deploy `desi-chat-room/` to **Render** / **Railway** / **Fly.io** (a single Node.js instance handles 2,000 DAU / ~200 concurrent WebSockets easily).
   - Connect **Supabase Postgres** for `users`, `admin_state`, `banned_emails`, and `reports` so data persists across deploys.
   - *(Optional)* Point your Vercel domain or subdomain (`chat.yourdomain.com`) to it, or use **Vercel + Supabase Realtime** if you want 100% serverless hosting.
2. **Real Email OTP Delivery:**
   - Set `NODE_ENV=production` (hides `devOtp` from API responses) and wire **Resend** or **Nodemailer (SMTP)** inside `/api/auth/request-otp`.
3. **Admin Passcode:**
   - Set `ADMIN_PASSCODE=<your-strong-secret>` as an environment variable on the host.

---

## 3. High-CPC Ad Integration Points (Ready in `index.html` & `app.js`)
1. **Top Safe Banner (`#topAdBanner`)**: Drop your **AdSense / Monetag / Adsterra** `320×50` (mobile) or `728×90` (desktop) tag here.
2. **In-Feed Native Sponsored Card (`appendSponsoredCard()`)**: Fires every 15 messages inside `#messagesStream`.
3. **Every N Messages Pop-up Ad (`#adPopupModal`)**: Controlled live from Admin Panel (`#togAdPopup` + `#numAdFreq`, default `12` messages).

---

## 4. PR / Change Summary (`desi-chat-room/`)
- [server.js](file:///Users/ajaykalal/saga-platform-v2/desi-chat-room/server.js): Zero-dependency HTTP + WebSocket server, 13 state rooms, Email OTP + Direct Login, Voice pitch/phrase check, Friends & online alerts, DM privacy rules, WebRTC signaling, room & DM disappearing photos, phone/social/dynamic-word blockers, email banlist, Admin API.
- [public/index.html](file:///Users/ajaykalal/saga-platform-v2/desi-chat-room/public/index.html), [public/styles.css](file:///Users/ajaykalal/saga-platform-v2/desi-chat-room/public/styles.css), [public/app.js](file:///Users/ajaykalal/saga-platform-v2/desi-chat-room/public/app.js): Clean Daylight Bharat UI (`Noto Sans` + `Roboto`), responsive `375×812` & `1280×840` layouts, gender color-coding, highlighted whispers, Snapchat DM viewer, Friends & Live Cam modals, and full dynamic Admin Panel.
- [UX_AUDIT_LAUNCH_CHECKLIST.md](file:///Users/ajaykalal/saga-platform-v2/desi-chat-room/UX_AUDIT_LAUNCH_CHECKLIST.md): Two-pass UX audit & resolution log.
