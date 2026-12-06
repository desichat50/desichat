# BharatChat — Resolved Bugs & Admin Upgrade Sheet

**App:** `desi-chat-room/`  
**Status:** All 11 QA Issues Fixed in Code (`node --check` passed)

---

## Resolved Bugs Tracker

| ID | Severity | Issue | Fix Applied | Files Updated |
|---|---|---|---|---|
| QA-01 | Critical | Page reload kicks Verified & Guest users back to `#joinScreen`; no WS auto-reconnect on background wake | Added `bharatchat_active_session` persistence in `localStorage`, `bootstrapSession()` auto-restore on load, exponential WS auto-reconnect on `ws.onclose`, and `visibilitychange` foreground reconnect | `public/app.js` |
| QA-02 | Critical | Stale `bharatchat_verified_email` hijacked subsequent Guest Join | Guest Join explicitly clears `bharatchat_verified_email` and passes `savedEmail: ""`; `Logout` clears both `SAVED_EMAIL_KEY` & `SESSION_KEY` | `public/app.js` |
| QA-03 | High | Mobile (`375×812`) Admin Dummy Member inputs squished by `<select>` | Scoped `.inline-row input:not([type="checkbox"]) { flex: 1; min-width: 0; }` and `.inline-row select { width: auto; min-width: 88px; flex-shrink: 0; }` | `public/styles.css` |
| QA-04 | High | Mobile `#topAdBanner` moved to bottom, `#bottomAdBanner` above composer, `#dmThreadsBar` clipped DM messages | Pinned `#topAdBanner` (`order: 0`), moved `#bottomAdBanner` below `#composerForm` (`order: 7`), scoped `#dmThreadsBar` to top of `#dmPageView` (`order: 2`) | `public/index.html`, `public/styles.css` |
| QA-05 | High | DM thread pill degraded to `💬 Friend` after screenshot alert on dummy snap | `screenshot_alert` in `server.js` now resolves `persisted.dummyMembers` names before falling back | `server.js` |
| QA-06 | High | Screenshot alert toast invisible behind `#snapViewerModal` | Added `#snapAlertToast` directly inside `#snapViewerModal` and updated `triggerScreenshotAlert()` | `public/index.html`, `public/app.js` |
| QA-07 | Medium | Mobile bottom nav stuck on `🗺️ Rooms` after closing `#adminModal` | `closeDrawers()` now syncs `setMobileNavActive()` back to `chat` or `dms` | `public/app.js` |
| QA-08 | Medium | Admin `.toggle-row` checkboxes misaligned; nested scroll boxes clipped on mobile | Added `input[type="checkbox"] { width: auto; flex-shrink: 0; }` and removed nested fixed-height clipping on `.editor-list` | `public/styles.css` |
| QA-09 | Medium | Admin Users Inspector lacked `Muted` badge/`Unmute` & Registered `Ban/Unban` | Added `muted` flag in `getAdminUsersSnapshot()`, `unmute` & offline `ban_email` in `/api/admin/action`, and `Ban/Unban` buttons on Registered Accounts | `server.js`, `public/app.js` |
| QA-10 | Medium | `#activeRoomsStrip` lacked `✕` leave button | Added `✕` leave action on multi-room chips in `#activeRoomsStrip` | `public/app.js` |
| QA-11 | Medium | Join screen checkbox gap, native `alert()`, and 6/13 rooms in Guest dropdown | Fixed checkbox `width: auto`, replaced `alert()` with inline `#guestJoinHint`, and populated `#joinRoom` from `GET /api/public/status` | `public/index.html`, `public/styles.css`, `public/app.js`, `server.js` |

---

## Major Admin Panel Upgrades Included
- **Master Site Maintenance Switch:** Toggle `Site Under Maintenance` (`maintenanceMode`) + custom notice (`maintenanceMessage`) to take the site down/up live for all users, with `⚙️ Admin Unlock` on the maintenance screen.
- **Tabbed Admin UI:** Clean 4-tab layout (`🎛️ Site & Safety`, `👥 Users`, `🗺️ Rooms & Bots`, `💰 Ads & Reports`) for Desktop & Mobile.
- **Full Room & Bot CRUD:** Add, rename, edit descriptions, toggle `Verified Only`, clear room chat history (`🧹`), and delete rooms or dummy members.
- **Slow Mode & Global Controls:** Configurable anti-spam `Slow Mode (sec)` and `Clear All Room Chats`.
