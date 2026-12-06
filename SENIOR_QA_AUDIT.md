# BharatChat — Senior QA Audit & Bug Report

**Target:** `http://localhost:4180` (`desi-chat-room/`)  
**Viewports Tested:** Desktop (`1280×840`) & Mobile (`375×812`)  
**Status:** Pre-Live QA Complete — **11 Issues Found** (6 Critical/High, 5 Medium/UX)

---

## Summary of Issues to Fix Before Going Live

| ID | Severity | Area | Short Summary | Target Files |
|---|---|---|---|---|
| QA-01 | **Critical** | Session & Background | Page reload / tab reopen kicks both Verified & Guest users back to `#joinScreen` + no WebSocket auto-reconnect on background wake | `public/app.js` |
| QA-02 | **Critical** | Auth / Guest Join | Stale `bharatchat_verified_email` in `localStorage` hijacks subsequent Quick Guest Join into previous Verified account | `public/app.js` |
| QA-03 | **High** | Mobile Admin (`375×812`) | `Edit Dummy Member Names` `<input>` fields squished to ~25px by `<select>` (`width: 100%`) | `public/styles.css`, `public/app.js` |
| QA-04 | **High** | Mobile Ads & DM Layout | `Top Banner Ad` renders at bottom on mobile/tablet; `Bottom Ad` renders above composer; `#dmThreadsBar` clips bottom DM message on `375×812` | `public/index.html`, `public/styles.css` |
| QA-05 | **High** | 1-on-1 DM / Snap | DM thread pill label degrades from `💬 Nikita_DL` to `💬 Friend` after triggering screenshot alert on dummy/bot snap | `server.js`, `public/app.js` |
| QA-06 | **High** | Snap Viewer Toast | Screenshot alert toast (`#toastBar`) is hidden behind `#snapViewerModal` (`z-index` / placement) | `public/styles.css`, `public/app.js` |
| QA-07 | **Medium** | Mobile Bottom Nav | `#mobileBottomNav` stays stuck on `🗺️ Rooms` after opening/closing `#adminModal` | `public/app.js` |
| QA-08 | **Medium** | Admin Modal UI | Safety toggle checkboxes float mid-row; nested scroll containers clip Ad & Room editors on `375×812` | `public/styles.css` |
| QA-09 | **Medium** | Admin Users Inspector | No `Muted` badge or `Unmute` button for muted online users; `All Registered Accounts` view lacks `Ban / Unban Email` action | `server.js`, `public/app.js` |
| QA-10 | **Medium** | Active Rooms Strip | `#activeRoomsStrip` pills allow switching rooms but lack `✕` leave button (only available in left sidebar) | `public/app.js`, `public/styles.css` |
| QA-11 | **Medium** | Join Screen UX | `#rulesCheck` / `#signupTermsCheck` has `width: 100%` spacing gap; Guest validation uses `window.alert()` instead of inline error; Guest room dropdown lists 6/13 rooms | `public/index.html`, `public/styles.css`, `public/app.js` |

---

## Detailed Bug & Issue List

### Critical & High Severity

#### QA-01: Session Persistence Fails on Reload & Background Wake (Verified + Guest)
- **Observed:** Logging in as Verified (`rohit_18`) or joining as Guest (`2000-05-15`) and reloading the page kicks the user back to `#joinScreen`. Additionally, `ws.onclose` only shows `"Disconnected from server. Refresh to reconnect."` instead of automatically reconnecting when a mobile browser returns from the background.
- **Expected:**
  - Persist active session state (`verified` email/username OR active `guest` session in `localStorage`/`sessionStorage`) and auto-restore into `#chatApp` on load/reload (cleared only when user clicks `🚪 Logout / Switch Account`).
  - Auto-reconnect WebSocket with exponential backoff on `ws.onclose` (and on `visibilitychange` when returning to foreground) so backgrounded mobile users stay connected seamlessly.

#### QA-02: Stale Verified Session Hijacks Subsequent Guest Join
- **Observed:** After logging in as `rohit_18` and reloading (landing on `#joinScreen`), filling the **Quick Guest** form (`GuestQA`) still logs in as `rohit_18` (`✓ Verified`) because `connectAndJoin()` unconditionally reads `localStorage.getItem(SAVED_EMAIL_KEY)`.
- **Expected:** Guest Join must explicitly ignore/clear any stale verified email unless the user logs in via Verified Login/Sign Up or auto-restores their active session.

#### QA-03: Mobile (`375×812`) Admin Panel — Dummy Member Name Inputs Squished
- **Observed:** In `#adminModal` at `375×812`, each row in **Edit Dummy Member Names** renders `<select>` at ~80% width because global `input, select { width: 100%; }`, squishing the name `<input>` to ~25px wide.
- **Expected:** Use `flex: 1; min-width: 0;` for name input and `width: auto; min-width: 96px;` for gender `<select>` inside `.inline-row` (or stack cleanly on narrow screens).

#### QA-04: Mobile / Narrow Viewport Ad Placement & DM Thread Pill Clipping
- **Observed:**
  - `#topAdBanner` is outside `#roomChatView` in `.chat-main` without `order: 0` on mobile, causing flex `order` rules (`order: 1..8`) to push it to the bottom on `375×812` / narrow viewports.
  - `#bottomAdBanner` (`order: 6`) renders above `#composerForm` (`order: 7`) on both desktop and mobile.
  - In `#dmPageView` on `375×812`, `#dmThreadsBar` inherits mobile `.active-rooms-strip { order: 4 }` and sits below `#dmMessages` near the composer, partially clipping the bottom-most DM message.
- **Expected:**
  - Keep `#topAdBanner` pinned at the very top (`order: 0`) on all viewports.
  - Place `#bottomAdBanner` cleanly at the bottom below `.composer` (or above `#mobileBottomNav` on mobile).
  - Keep `#dmThreadsBar` scoped at the top of `#dmPageView` below `.room-header` on both Desktop and Mobile so it never overlaps `#dmMessages`.

#### QA-05: DM Thread Pill Label Changes from `💬 Nikita_DL` to `💬 Friend` After Screenshot Alert
- **Observed:** After triggering `#btnSimScreenshot` inside `#snapViewerModal` on a dummy DM snap, the `screenshot_alert` handler in `server.js` only checked `findSocketByUserId(data.ownerId)` (which returns `null` for dummy members), falling back to `toName: "Friend"`. `renderDmThreadsBar()` then overwrote the peer label with `"Friend"`.
- **Expected:** Resolve dummy member names (`persisted.dummyMembers.find((d) => d.id === data.ownerId)?.name`) in `screenshot_alert`, and ensure `renderDmThreadsBar()` preserves the known peer name.

#### QA-06: Screenshot Alert Toast Invisible Inside `#snapViewerModal`
- **Observed:** Clicking `#btnSimScreenshot` inserts `⚠️ rohit_18 took a screenshot!` into `#dmMessages`, but `#toastBar` renders inside `#roomChatView` behind `#snapViewerModal` (`z-index: 50`), so the user sees no alert banner while the modal is open.
- **Expected:** Show an inline alert pill inside `#snapViewerModal` (and/or move `#toastBar` to root with `z-index: 70`) so screenshot alerts are immediately visible.

---

### Medium / UX & Functional Issues

#### QA-07: Mobile `#mobileBottomNav` Active Tab Stuck on `🗺️ Rooms` After Admin Modal
- **Observed:** Opening the left sidebar (`🗺️ Rooms`) and tapping `⚙️ Admin Panel` leaves `🗺️ Rooms` highlighted in `#mobileBottomNav` even after closing `#adminModal`.
- **Expected:** Reset `setMobileNavActive("chat")` in `closeDrawers()` when opening modals (unless `#dmPageView` is open).

#### QA-08: Admin Modal Checkbox Alignment & Nested Scroll Clipping
- **Observed:** Global `input { width: 100%; }` affects `<input type="checkbox">` inside `.toggle-row`, causing checkboxes to float mid-row. On `375×812`, `.editor-list` / `.reports-list` nested `max-height` boxes clip content inside `#adminModal`.
- **Expected:** Set `input[type="checkbox"] { width: auto; flex-shrink: 0; }` globally and relax nested `max-height` inside `#adminModal` on mobile.

#### QA-09: Admin Users Inspector Missing Mute Status/Unmute & Registered Account Ban Action
- **Observed:** Muting an online user shows no `Muted` indicator or `Unmute` button in `#adminUsersList`, and `All Registered Accounts` filter has no `Ban Email 🚫` / `Unban` button.
- **Expected:** Include `muted: Boolean(mutedUntil.get(u.id) > Date.now())` in `getAdminUsersSnapshot()`, add `Unmute` action on the server/UI, and add `Ban Email` / `Unban` buttons on Registered Accounts rows.

#### QA-10: `#activeRoomsStrip` Missing Quick Leave (`✕`) Action
- **Observed:** Users can switch rooms from `#activeRoomsStrip`, but must open the left sidebar to leave a room.
- **Expected:** Add a subtle `✕` button on non-last room chips in `#activeRoomsStrip` (or on the active/joined chip) for 1-tap room leaving.

#### QA-11: Join Screen Checkbox Alignment, Native `alert()`, and Room List Completeness
- **Observed:** `.rules-check input[type="checkbox"]` inherits `width: 100%`, creating whitespace to the left of the checkbox; Guest validation uses blocking `window.alert()` instead of inline `#guestJoinHint`; Guest room dropdown lists 6 of 13 rooms.
- **Expected:** Fix checkbox `width: auto`, render inline `#guestJoinHint` errors (matching `#signupHint`), and populate `#joinRoom` with all non-verified rooms.

---

## Verified Working Flows (Passed QA)
- **18+ Age Gate:** Underage DOB (`2012-01-01`) blocked on both Guest Join and Sign Up.
- **Guest Join & Verified Lounge Lock:** Valid 18+ DOB enters as `Guest`, `💎 Verified Lounge 🔒` remains locked.
- **Verified Sign Up & Login:** Unique Username + Email OTP + Password Sign Up, Username+Password Login, Email+Password Login, and `🚪 Logout` all work.
- **Public Chat & Safety Filters:** Text, Reply (`↩`), Emoji Reaction (`❤️`), Animated GIF (`#btnRoomGif`), and dynamic blocking of mobile numbers, Instagram `@handles`, and Admin `blockedWords` all pass.
- **Multi-Room & Full-Page 1-on-1 DM:** Joining/switching/leaving rooms, `#dmPageView` full-height DM with text + GIF + 15s Snapchat disappearing photo + blur shield + expiration (`💨 Photo disappeared`), and `←` back navigation all pass.
- **Admin Panel (`admin123`):** Live Users Inspector, Dynamic Ad Placements (`top`, `sidebar`, `infeed`, `bottom`), Dynamic Blocked Words, and Global Broadcast all pass.
