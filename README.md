# DesiChat — Indian City & State Web Chat Room

A lightweight, zero-dependency Node.js + native WebSocket real-time chat platform with **Guest & Email+Voice Verified accounts**, **City/State Rooms**, **Verified-Only Lounge & Personal DMs**, **Live Admin Toggles**, and **Ad Revenue Slots**.

> **Standalone Project**: Completely separate from `saga-platform-v2`.

## Run Locally

```bash
cd desi-chat-room
node server.js
```

Open `http://localhost:4180`.

## Key Features
- **Guest vs Verified Accounts**:
  - **Guest**: Joins in 2 seconds for normal text chat in public rooms.
  - **Verified (`✓`)**: Completes **Email OTP** + **Live Voice Note Check** (random phrase + Web Audio pitch check) to unlock **Personal DMs**, **Images**, **Voice Notes**, and the **💎 Verified Lounge**.
- **Admin Panel (`⚙️ Admin Panel`, default passcode `admin123`)**:
  - Live toggles for: *Only Verified Users Can Send Personal DMs*, *Images in Rooms*, *Voice Notes in Rooms*, *Guest Accounts*, *Verified Lounge*, *Profanity/Link Filter*, and *Pop-up Ad Every N Messages*.
  - Global announcements + Reported Messages queue (`Mute 10m`, `Kick`, `Revoke Badge`).
- **Ad Revenue Slots**:
  - Top Safe Banner (`728×90` / `320×50`)
  - In-Feed `[Sponsored]` Native Card every 15 messages
  - Configurable **Pop-up Ad** every 10–15 messages (controlled from Admin Panel).
