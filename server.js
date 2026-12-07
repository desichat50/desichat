const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const db = require("./db");

const PORT = process.env.PORT || 4180;
const ADMIN_PASSCODE = process.env.ADMIN_PASSCODE || "admin123";
const PUBLIC_DIR = path.join(__dirname, "public");
const STATE_FILE = path.join(__dirname, "admin-state.json");
const USERS_FILE = path.join(__dirname, "users-db.json");

const DEFAULT_ROOMS = [
  { id: "all-india", name: "🇮🇳 All India Lobby", desc: "Pan-India General Chat", verifiedOnly: false },
  { id: "rajasthan", name: "🏰 Rajasthan", desc: "Jaipur, Udaipur, Jodhpur", verifiedOnly: false },
  { id: "maharashtra", name: "🌊 Maharashtra", desc: "Mumbai, Pune, Nagpur", verifiedOnly: false },
  { id: "delhi", name: "🏙️ Delhi", desc: "Delhi & NCR", verifiedOnly: false },
  { id: "uttar-pradesh", name: "🌶️ Uttar Pradesh", desc: "Lucknow, Noida, Varanasi", verifiedOnly: false },
  { id: "gujarat", name: "🦁 Gujarat", desc: "Ahmedabad, Surat, Vadodara", verifiedOnly: false },
  { id: "punjab", name: "🌾 Punjab", desc: "Chandigarh, Ludhiana, Amritsar", verifiedOnly: false },
  { id: "karnataka", name: "💻 Karnataka", desc: "Bengaluru, Mysuru", verifiedOnly: false },
  { id: "west-bengal", name: "🎭 West Bengal", desc: "Kolkata & Siliguri", verifiedOnly: false },
  { id: "tamil-nadu", name: "🏛️ Tamil Nadu", desc: "Chennai, Coimbatore", verifiedOnly: false },
  { id: "bihar", name: "🌿 Bihar", desc: "Patna, Gaya", verifiedOnly: false },
  { id: "madhya-pradesh", name: "🐯 Madhya Pradesh", desc: "Indore, Bhopal", verifiedOnly: false },
  { id: "verified-lounge", name: "💎 Verified Lounge", desc: "Verified Users Only", verifiedOnly: true },
];

const DEFAULT_DUMMY_MEMBERS = [
  { id: "bot-1", name: "Aarav_RJ", gender: "Male", city: "Jaipur", roomId: "rajasthan", verified: true, isLive: false },
  { id: "bot-2", name: "Nikita_DL", gender: "Female", city: "Delhi", roomId: "delhi", verified: true, isLive: true },
  { id: "bot-3", name: "Rohan_MH", gender: "Male", city: "Mumbai", roomId: "maharashtra", verified: false, isLive: false },
  { id: "bot-4", name: "Ananya_IN", gender: "Female", city: "India", roomId: "all-india", verified: true, isLive: false },
  { id: "bot-5", name: "Kabir_GJ", gender: "Male", city: "Ahmedabad", roomId: "gujarat", verified: false, isLive: false },
  { id: "bot-6", name: "Priya_KA", gender: "Female", city: "Bengaluru", roomId: "karnataka", verified: true, isLive: false },
];

const DEFAULT_SETTINGS = {
  requireVerifiedForDM: false, // Now respects per-user dmPreference (Everyone / Verified / Friends)
  allowImagesInRooms: "verified",
  allowVoiceNotesInRooms: "verified",
  enableGuestAccounts: true,
  enableVerifiedLounge: true,
  enableDummyMembers: false,
  enableLiveCam: true,
  maintenanceMode: false,
  maintenanceMessage: "BharatChat is currently under scheduled maintenance. We will be back shortly!",
  slowModeSec: 1,
  adPopupEnabled: true,
  adPopupEveryNMessages: 12,
  adSocialBarEnabled: true,
  adSocialBarSrc: "https://carwheelcn.com/14/e14e3e64f195844183bd36184b9c4452",
  adPlacements: [
    {
      id: "top",
      slot: "top",
      label: "SPONSORED",
      title: "Adsterra 320x50",
      copy: "Top Banner Ad Slot",
      link: "",
      html: `<script>atOptions={'key':'8b363b6054333c1ccfb195dd9013b051','format':'iframe','height':50,'width':320,'params':{}};</script><script data-cfasync="false" src="https://carwheelcn.com/22/8b363b6054333c1ccfb195dd9013b051"></script>`,
      enabled: true,
    },
    { id: "sidebar", slot: "sidebar", label: "PARTNER", title: "Sidebar Ad", copy: "Sidebar Card Ad Slot", link: "", html: "", enabled: false },
    { id: "infeed", slot: "infeed", label: "SPONSORED", title: "In-Chat Native Ad", copy: "Sponsored message in chat", link: "", html: "", enabled: false },
    { id: "bottom", slot: "bottom", label: "AD", title: "Bottom Strip", copy: "Footer Banner Ad Slot", link: "", html: "", enabled: false },
  ],
  profanityFilter: true,
  blockPhoneNumbers: true,
  blockSocialIds: true,
  blockedWords: [
    "bc", "mc", "bhenchod", "madarchod", "chutiya", "gandu", "harami", "kamina", "randi",
    "fuck", "shit", "bitch", "asshole", "bastard", "porn", "sexchat", "nude", "xxx",
  ],
};

let persisted = {
  settings: { ...DEFAULT_SETTINGS },
  rooms: DEFAULT_ROOMS.map((r) => ({ ...r })),
  dummyMembers: DEFAULT_DUMMY_MEMBERS.map((d) => ({ ...d })),
  bannedEmails: [],
};
let usersDb = {};

function savePersisted() {
  db.savePersisted(persisted);
}

function saveUsersDb() {
  db.saveUsersDb(usersDb);
}

const clients = new Map(); // socket -> user
const roomHistory = new Map();
const otpStore = new Map();
const mutedUntil = new Map();
const reports = [];

persisted.rooms.forEach((r) => roomHistory.set(r.id, []));

function hasPhoneNumber(text) {
  const digitsOnly = String(text || "").replace(/[\s\-().+]/g, "");
  return /(?:91)?[6-9]\d{9}/.test(digitsOnly);
}

function hasSocialHandle(text) {
  const s = String(text || "").toLowerCase();
  return (
    /(?:^|\s)@[a-z0-9_.]{2,30}/i.test(s) ||
    /\b(?:insta|instagram|ig|snap|snapchat|telegram|tele|whatsapp|wa\.me|t\.me)\b\s*[:\-=@]?\s*[a-z0-9_.]{2,}/i.test(s) ||
    /instagram\.com|snapchat\.com|t\.me\/|wa\.me\//i.test(s)
  );
}

function hasAbuseWord(text) {
  const lower = String(text || "").toLowerCase();
  const list = Array.isArray(persisted.settings.blockedWords) ? persisted.settings.blockedWords : [];
  return list.some((w) => {
    const clean = String(w || "").trim();
    if (!clean) return false;
    const escaped = clean.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(`\\b${escaped}\\b`, "i").test(lower);
  });
}

function cleanPublicText(text) {
  return String(text || "")
    .slice(0, 500)
    .trim()
    .replace(/https?:\/\/\S+/gi, "[link removed]");
}

function encodeWsFrame(str) {
  const payload = Buffer.from(str, "utf8");
  const len = payload.length;
  let header;
  if (len < 126) {
    header = Buffer.alloc(2);
    header[0] = 0x81;
    header[1] = len;
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x81;
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x81;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([header, payload]);
}

function sendWs(socket, obj) {
  if (socket && !socket.destroyed) {
    try {
      socket.write(encodeWsFrame(JSON.stringify(obj)));
    } catch {}
  }
}

function broadcastAll(obj) {
  const frame = encodeWsFrame(JSON.stringify(obj));
  for (const sock of clients.keys()) {
    if (!sock.destroyed) sock.write(frame);
  }
}

function broadcastRoom(roomId, obj) {
  const frame = encodeWsFrame(JSON.stringify(obj));
  const unreadFrame = obj.type === "new_message" ? encodeWsFrame(JSON.stringify({ type: "room_unread", roomId })) : null;
  for (const [sock, u] of clients.entries()) {
    if (sock.destroyed) continue;
    if (u.roomId === roomId) {
      sock.write(frame);
    } else if (unreadFrame && Array.isArray(u.joinedRooms) && u.joinedRooms.includes(roomId)) {
      sock.write(unreadFrame);
    }
  }
}

function getRoomCounts() {
  const counts = {};
  persisted.rooms.forEach((r) => (counts[r.id] = 0));
  for (const u of clients.values()) {
    const rooms = Array.isArray(u.joinedRooms) && u.joinedRooms.length ? u.joinedRooms : (u.roomId ? [u.roomId] : []);
    rooms.forEach((rid) => {
      if (counts[rid] !== undefined) counts[rid] += 1;
    });
  }
  if (persisted.settings.enableDummyMembers) {
    persisted.dummyMembers.forEach((d) => {
      if (counts[d.roomId] !== undefined) counts[d.roomId] += 1;
    });
  }
  return persisted.rooms.map((r) => ({ ...r, online: counts[r.id] || 0 }));
}

function getRoomUsers(roomId) {
  const list = [];
  for (const u of clients.values()) {
    const inRoom = u.roomId === roomId || (Array.isArray(u.joinedRooms) && u.joinedRooms.includes(roomId));
    if (inRoom) {
      list.push({
        id: u.id,
        name: u.name,
        city: u.city,
        gender: u.gender,
        verified: u.verified,
        voiceVerified: u.voiceVerified,
        email: u.email || "",
        dmPreference: u.dmPreference,
        isLive: u.isLive,
        isDummy: false,
      });
    }
  }
  if (persisted.settings.enableDummyMembers) {
    persisted.dummyMembers
      .filter((d) => d.roomId === roomId)
      .forEach((d) => {
        list.push({
          id: d.id,
          name: d.name,
          city: d.city,
          gender: d.gender,
          verified: Boolean(d.verified),
          voiceVerified: false,
          email: "",
          dmPreference: "everyone",
          isLive: Boolean(d.isLive),
          isDummy: true,
        });
      });
  }
  return list;
}

function getFriendsPayload(email) {
  const rec = usersDb[email];
  if (!rec) return { friends: [], pendingIn: [] };
  const onlineEmails = new Map();
  for (const u of clients.values()) {
    if (u.email) onlineEmails.set(u.email, u);
  }
  const friends = (rec.friends || []).map((fEmail) => {
    const fRec = usersDb[fEmail] || { email: fEmail, name: fEmail.split("@")[0], gender: "Male" };
    const onlineUser = onlineEmails.get(fEmail);
    return {
      email: fEmail,
      name: onlineUser?.name || fRec.name,
      gender: onlineUser?.gender || fRec.gender,
      online: Boolean(onlineUser),
      userId: onlineUser?.id || null,
      roomId: onlineUser?.roomId || null,
    };
  });
  return { friends, pendingIn: rec.pendingIn || [] };
}

function notifyFriendsOnline(user) {
  if (!user.email) return;
  const rec = usersDb[user.email];
  if (!rec || !rec.friends) return;
  for (const [sock, other] of clients.entries()) {
    if (other.email && rec.friends.includes(other.email)) {
      sendWs(sock, {
        type: "friend_online",
        friend: { email: user.email, name: user.name, userId: user.id, gender: user.gender },
      });
      sendWs(sock, { type: "friends_sync", ...getFriendsPayload(other.email) });
    }
  }
}

function pushHistory(roomId, msg) {
  const arr = roomHistory.get(roomId);
  if (!arr) return;
  arr.push(msg);
  if (arr.length > 60) arr.shift();
}

function findSocketByUserId(userId) {
  for (const [sock, u] of clients.entries()) {
    if (u.id === userId) return { sock, user: u };
  }
  return null;
}

function findSocketByEmail(email) {
  for (const [sock, u] of clients.entries()) {
    if (u.email === email) return { sock, user: u };
  }
  return null;
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = "";
    req.on("data", (chunk) => {
      raw += chunk;
      if (raw.length > 2_500_000) reject(new Error("Too large"));
    });
    req.on("end", () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(new Error("Invalid JSON"));
      }
    });
  });
}

function sendJson(res, status, data) {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(data));
}

function normalizeUsername(raw) {
  return String(raw || "").trim().toLowerCase();
}
function findUserByUsername(username) {
  const norm = normalizeUsername(username);
  if (!norm) return null;
  return Object.values(usersDb).find((u) => normalizeUsername(u.username || u.name) === norm) || null;
}
function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(String(password), salt, 64).toString("hex");
  return `${salt}:${hash}`;
}
function verifyPassword(password, storedHash) {
  if (!storedHash || !storedHash.includes(":")) return false;
  const [salt, key] = storedHash.split(":");
  const derived = crypto.scryptSync(String(password), salt, 64);
  const keyBuf = Buffer.from(key, "hex");
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}
function publicProfile(u) {
  if (!u) return null;
  const { passwordHash, ...safe } = u;
  return safe;
}
function calcAgeFromDob(dobStr) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dobStr || "").trim());
  if (!m) return -1;
  const y = Number(m[1]), mo = Number(m[2]) - 1, d = Number(m[3]);
  const birth = new Date(y, mo, d);
  if (Number.isNaN(birth.getTime()) || birth.getFullYear() !== y || birth.getMonth() !== mo || birth.getDate() !== d) return -1;
  const now = new Date();
  let age = now.getFullYear() - y;
  const mDiff = now.getMonth() - mo;
  if (mDiff < 0 || (mDiff === 0 && now.getDate() < d)) age -= 1;
  return age;
}
function sanitizeLocation(loc) {
  if (!loc || typeof loc !== "object") return { status: "unavailable", label: "Not shared" };
  return {
    lat: typeof loc.lat === "number" ? Number(loc.lat.toFixed(5)) : null,
    lng: typeof loc.lng === "number" ? Number(loc.lng.toFixed(5)) : null,
    accuracy: typeof loc.accuracy === "number" ? Math.round(loc.accuracy) : null,
    status: String(loc.status || "unknown").slice(0, 24),
    label: String(loc.label || "").slice(0, 80),
    capturedAt: Date.now(),
  };
}
function getAdminUsersSnapshot() {
  const onlineUsers = [];
  for (const u of clients.values()) {
    onlineUsers.push({
      id: u.id,
      name: u.name,
      username: u.username || null,
      email: u.email || null,
      verified: Boolean(u.verified),
      gender: u.gender,
      city: u.city,
      dob: u.dob || null,
      age: typeof u.age === "number" ? u.age : null,
      location: u.location || null,
      roomId: u.roomId,
      joinedRooms: u.joinedRooms || [u.roomId],
      joinedAt: u.joinedAt || null,
      muted: Boolean(mutedUntil.get(u.id) > Date.now()),
    });
  }
  const registeredUsers = Object.values(usersDb).map((prof) => ({
    ...publicProfile(prof),
    banned: persisted.bannedEmails.includes(prof.email),
    friendsCount: Array.isArray(prof.friends) ? prof.friends.length : 0,
  }));
  return { onlineUsers, registeredUsers };
}

const MIME = {
  ".html": "text/html",
  ".css": "text/css",
  ".js": "application/javascript",
  ".json": "application/json",
};

const server = http.createServer(async (req, res) => {
  const urlPath = req.url.split("?")[0];

  if (req.method === "GET" && urlPath === "/api/public/status") {
    return sendJson(res, 200, {
      ok: true,
      maintenanceMode: Boolean(persisted.settings.maintenanceMode),
      maintenanceMessage: persisted.settings.maintenanceMessage || DEFAULT_SETTINGS.maintenanceMessage,
      rooms: persisted.rooms.filter((r) => !r.verifiedOnly),
    });
  }

  if (req.method === "POST" && urlPath === "/api/auth/request-otp") {
    try {
      const { email } = await readJsonBody(req);
      const cleanEmail = String(email || "").trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
        return sendJson(res, 400, { ok: false, error: "Enter a valid email address." });
      }
      if (persisted.bannedEmails.includes(cleanEmail)) {
        return sendJson(res, 403, { ok: false, error: "🚫 This email is permanently banned by Admin." });
      }
      const code = String(Math.floor(100000 + Math.random() * 900000));
      otpStore.set(cleanEmail, { code, expiresAt: Date.now() + 10 * 60 * 1000 });
      console.log(`[OTP] ${cleanEmail} -> ${code}`);
      const payload = { ok: true };
      if (process.env.NODE_ENV !== "production") payload.devOtp = code;
      return sendJson(res, 200, payload);
    } catch (err) {
      return sendJson(res, 400, { ok: false, error: err.message });
    }
  }

      if (req.method === "POST" && urlPath === "/api/auth/direct-login") {
    try {
      const { email, code } = await readJsonBody(req);
      const cleanEmail = String(email || "").trim().toLowerCase();
      if (persisted.bannedEmails.includes(cleanEmail)) {
        return sendJson(res, 403, { ok: false, error: "🚫 This email is permanently banned." });
      }
      const entry = otpStore.get(cleanEmail);
      if (!entry || entry.expiresAt < Date.now() || entry.code !== String(code || "").trim()) {
        return sendJson(res, 400, { ok: false, error: "Invalid or expired OTP." });
      }
      if (!usersDb[cleanEmail]) {
        return sendJson(res, 404, { ok: false, error: "No verified account found for this email. Join as Guest & verify first." });
      }
      otpStore.delete(cleanEmail);
      return sendJson(res, 200, { ok: true, profile: publicProfile(usersDb[cleanEmail]) });
    } catch (err) {
      return sendJson(res, 400, { ok: false, error: err.message });
    }
  }

  if (req.method === "POST" && urlPath === "/api/auth/signup") {
    try {
      const { email, code, username, password, city, gender, dob, termsAccepted, location } = await readJsonBody(req);
      const cleanEmail = String(email || "").trim().toLowerCase();
      const cleanUsername = String(username || "").trim();
      const rawPassword = String(password || "");
      const cleanCity = String(city || "India").trim().slice(0, 24) || "India";
      const cleanGender = ["Male", "Female", "Other"].includes(gender) ? gender : "Male";
      const cleanDob = String(dob || "").trim();
      const age = calcAgeFromDob(cleanDob);

      if (!termsAccepted) {
        return sendJson(res, 400, { ok: false, error: "Please agree to the Terms of Service, Privacy Policy & 18+ Rules." });
      }
      if (age < 18) {
        return sendJson(res, 400, { ok: false, error: "🔞 You must be 18+ years old to use BharatChat." });
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
        return sendJson(res, 400, { ok: false, error: "Enter a valid email address." });
      }
      if (persisted.bannedEmails.includes(cleanEmail)) {
        return sendJson(res, 403, { ok: false, error: "🚫 This email is permanently banned by Admin." });
      }
      if (usersDb[cleanEmail]) {
        return sendJson(res, 409, { ok: false, error: "This email is already registered. Please use Login." });
      }
      if (!/^[a-zA-Z0-9_]{3,20}$/.test(cleanUsername)) {
        return sendJson(res, 400, { ok: false, error: "Username must be 3-20 characters (letters, numbers, underscore)." });
      }
      if (findUserByUsername(cleanUsername)) {
        return sendJson(res, 409, { ok: false, error: "Username is already taken. Try another one." });
      }
      if (rawPassword.length < 6) {
        return sendJson(res, 400, { ok: false, error: "Password must be at least 6 characters." });
      }
      const entry = otpStore.get(cleanEmail);
      if (!entry || entry.expiresAt < Date.now() || entry.code !== String(code || "").trim()) {
        return sendJson(res, 400, { ok: false, error: "Invalid or expired Email OTP." });
      }
      otpStore.delete(cleanEmail);

      usersDb[cleanEmail] = {
        email: cleanEmail,
        username: cleanUsername,
        name: cleanUsername,
        passwordHash: hashPassword(rawPassword),
        gender: cleanGender,
        city: cleanCity,
        dob: cleanDob,
        age,
        location: sanitizeLocation(location),
        termsAcceptedAt: Date.now(),
        friends: [],
        pendingIn: [],
        dmPreference: "friends",
      };
      saveUsersDb();
      return sendJson(res, 200, { ok: true, profile: publicProfile(usersDb[cleanEmail]) });
    } catch (err) {
      return sendJson(res, 400, { ok: false, error: err.message });
    }
  }

  if (req.method === "POST" && urlPath === "/api/auth/login-password") {
    try {
      const { identifier, password } = await readJsonBody(req);
      const cleanId = String(identifier || "").trim().toLowerCase();
      const rawPassword = String(password || "");
      if (!cleanId || !rawPassword) {
        return sendJson(res, 400, { ok: false, error: "Enter your username/email and password." });
      }
      const profile = usersDb[cleanId] || findUserByUsername(cleanId);
      if (!profile) {
        return sendJson(res, 404, { ok: false, error: "Account not found. Check your username/email or Sign Up." });
      }
      if (persisted.bannedEmails.includes(profile.email)) {
        return sendJson(res, 403, { ok: false, error: "🚫 This account is permanently banned by Admin." });
      }
      if (!profile.passwordHash) {
        return sendJson(res, 400, { ok: false, error: "No password set for this account. Use Email OTP login below." });
      }
      if (!verifyPassword(rawPassword, profile.passwordHash)) {
        return sendJson(res, 401, { ok: false, error: "Incorrect password." });
      }
      return sendJson(res, 200, { ok: true, profile: publicProfile(profile) });
    } catch (err) {
      return sendJson(res, 400, { ok: false, error: err.message });
    }
  }

  if (req.method === "POST" && urlPath === "/api/auth/verify-otp") {
    try {
      const { email, code, userId } = await readJsonBody(req);
      const cleanEmail = String(email || "").trim().toLowerCase();
      if (persisted.bannedEmails.includes(cleanEmail)) {
        return sendJson(res, 403, { ok: false, error: "🚫 This email is banned." });
      }
      const entry = otpStore.get(cleanEmail);
      if (!entry || entry.expiresAt < Date.now() || entry.code !== String(code || "").trim()) {
        return sendJson(res, 400, { ok: false, error: "Invalid or expired OTP." });
      }
      otpStore.delete(cleanEmail);

      const found = findSocketByUserId(userId);
      if (found) {
        found.user.email = cleanEmail;
        found.user.emailVerified = true;
        found.user.verified = true; // Email verification grants Verified status!
        if (!usersDb[cleanEmail]) {
          usersDb[cleanEmail] = {
            email: cleanEmail,
            name: found.user.name,
            gender: found.user.gender,
            city: found.user.city,
            friends: [],
            pendingIn: [],
            dmPreference: "friends",
          };
        } else {
          usersDb[cleanEmail].name = found.user.name;
          usersDb[cleanEmail].gender = found.user.gender;
          found.user.dmPreference = usersDb[cleanEmail].dmPreference || "friends";
        }
        saveUsersDb();

        sendWs(found.sock, { type: "self_update", user: found.user });
        sendWs(found.sock, { type: "friends_sync", ...getFriendsPayload(cleanEmail) });
        broadcastRoom(found.user.roomId, { type: "room_users", users: getRoomUsers(found.user.roomId) });
        notifyFriendsOnline(found.user);
      }
      return sendJson(res, 200, { ok: true, verified: true });
    } catch (err) {
      return sendJson(res, 400, { ok: false, error: err.message });
    }
  }

  if (req.method === "POST" && urlPath === "/api/auth/verify-voice") {
    try {
      const { userId, claimedGender, avgPitchHz, phraseMatched, durationMs } = await readJsonBody(req);
      if (!phraseMatched) return sendJson(res, 400, { ok: false, error: "Phrase did not match!" });
      if (!durationMs || durationMs < 900) return sendJson(res, 400, { ok: false, error: "Voice clip too short." });
      const pitch = Number(avgPitchHz || 0);
      if (claimedGender === "Female" && pitch > 0 && pitch < 148) {
        return sendJson(res, 400, { ok: false, error: `Pitch (${Math.round(pitch)} Hz) did not match Female range.` });
      }
      if (claimedGender === "Male" && pitch > 185) {
        return sendJson(res, 400, { ok: false, error: `Pitch (${Math.round(pitch)} Hz) did not match Male range.` });
      }
      const found = findSocketByUserId(userId);
      if (found) {
        found.user.voiceVerified = true;
        sendWs(found.sock, { type: "self_update", user: found.user });
        broadcastRoom(found.user.roomId, { type: "room_users", users: getRoomUsers(found.user.roomId) });
      }
      return sendJson(res, 200, { ok: true, voiceVerified: true });
    } catch (err) {
      return sendJson(res, 400, { ok: false, error: err.message });
    }
  }

  if (req.method === "POST" && urlPath === "/api/admin/login") {
    try {
      const { passcode } = await readJsonBody(req);
      const activePass = persisted.settings?.adminPasscode || ADMIN_PASSCODE;
      if (passcode !== activePass) return sendJson(res, 401, { ok: false, error: "Invalid Admin Passcode" });
      return sendJson(res, 200, {
        ok: true,
        settings: persisted.settings,
        rooms: persisted.rooms,
        dummyMembers: persisted.dummyMembers,
        bannedEmails: persisted.bannedEmails,
        reports: reports.slice(-30).reverse(),
        ...getAdminUsersSnapshot(),
      });
    } catch (err) {
      return sendJson(res, 400, { ok: false, error: err.message });
    }
  }

  if (req.method === "POST" && urlPath === "/api/admin/change-password") {
    try {
      const { passcode, newPasscode } = await readJsonBody(req);
      const activePass = persisted.settings?.adminPasscode || ADMIN_PASSCODE;
      if (passcode !== activePass) return sendJson(res, 401, { ok: false, error: "Unauthorized" });
      const nextPass = String(newPasscode || "").trim();
      if (nextPass.length < 6) return sendJson(res, 400, { ok: false, error: "Password must be at least 6 characters." });
      persisted.settings = { ...(persisted.settings || {}), adminPasscode: nextPass };
      savePersisted();
      return sendJson(res, 200, { ok: true });
    } catch (err) {
      return sendJson(res, 400, { ok: false, error: err.message });
    }
  }

  if (req.method === "POST" && urlPath === "/api/admin/users") {
    try {
      const { passcode } = await readJsonBody(req);
      const activePass = persisted.settings?.adminPasscode || ADMIN_PASSCODE;
      if (passcode !== activePass) return sendJson(res, 401, { ok: false, error: "Unauthorized" });
      return sendJson(res, 200, { ok: true, ...getAdminUsersSnapshot(), bannedEmails: persisted.bannedEmails });
    } catch (err) {
      return sendJson(res, 400, { ok: false, error: err.message });
    }
  }

  if (req.method === "POST" && urlPath === "/api/admin/update") {
    try {
      const { passcode, settings, rooms, dummyMembers } = await readJsonBody(req);
      const activePass = persisted.settings?.adminPasscode || ADMIN_PASSCODE;
      if (passcode !== activePass) return sendJson(res, 401, { ok: false, error: "Unauthorized" });

      if (settings) {
        const keptPass = persisted.settings?.adminPasscode;
        persisted.settings = { ...persisted.settings, ...settings };
        if (keptPass) persisted.settings.adminPasscode = keptPass;
      }
      if (Array.isArray(rooms)) {
        persisted.rooms = rooms.map((r) => ({
          id: String(r.id).trim().toLowerCase().replace(/[^a-z0-9-_]/g, "-") || `room-${Date.now()}`,
          name: String(r.name).slice(0, 36),
          desc: String(r.desc || "").slice(0, 60),
          verifiedOnly: Boolean(r.verifiedOnly),
        }));
        persisted.rooms.forEach((r) => {
          if (!roomHistory.has(r.id)) roomHistory.set(r.id, []);
        });
      }
      if (Array.isArray(dummyMembers)) {
        persisted.dummyMembers = dummyMembers.map((d, idx) => ({
          id: d.id || `bot-${idx + 1}`,
          name: String(d.name).slice(0, 20),
          gender: d.gender || "Male",
          city: String(d.city || "India").slice(0, 24),
          roomId: d.roomId || "all-india",
          verified: Boolean(d.verified),
          isLive: Boolean(d.isLive),
        }));
      }
      savePersisted();

      broadcastAll({ type: "settings_update", settings: persisted.settings });
      broadcastAll({ type: "rooms_update", rooms: getRoomCounts() });
      persisted.rooms.forEach((r) => broadcastRoom(r.id, { type: "room_users", users: getRoomUsers(r.id) }));
      return sendJson(res, 200, { ok: true });
    } catch (err) {
      return sendJson(res, 400, { ok: false, error: err.message });
    }
  }

  if (req.method === "POST" && urlPath === "/api/admin/action") {
    try {
      const { passcode, action, targetId, email, message } = await readJsonBody(req);
      const activePass = persisted.settings?.adminPasscode || ADMIN_PASSCODE;
      if (passcode !== activePass) return sendJson(res, 401, { ok: false, error: "Unauthorized" });

      if (action === "announce" && message) {
        broadcastAll({ type: "system_announce", text: String(message).slice(0, 240) });
        return sendJson(res, 200, { ok: true });
      }
      if (action === "unban_email" && email) {
        persisted.bannedEmails = persisted.bannedEmails.filter((e) => e !== email.toLowerCase());
        savePersisted();
        return sendJson(res, 200, { ok: true, bannedEmails: persisted.bannedEmails, ...getAdminUsersSnapshot() });
      }
      if (action === "ban_email" && email && !targetId) {
        const cleanEm = email.trim().toLowerCase();
        if (!persisted.bannedEmails.includes(cleanEm)) {
          persisted.bannedEmails.push(cleanEm);
          savePersisted();
        }
        for (const [sock, u] of clients.entries()) {
          if (u.email === cleanEm) {
            sendWs(sock, { type: "kicked", text: "Your account & email have been banned by Admin." });
            sock.destroy();
          }
        }
        return sendJson(res, 200, { ok: true, bannedEmails: persisted.bannedEmails, ...getAdminUsersSnapshot() });
      }
      if (action === "clear_history") {
        if (targetId && targetId !== "all") {
          roomHistory.set(targetId, []);
          broadcastRoom(targetId, { type: "room_cleared", roomId: targetId });
        } else {
          persisted.rooms.forEach((r) => roomHistory.set(r.id, []));
          broadcastAll({ type: "room_cleared", roomId: "all" });
        }
        return sendJson(res, 200, { ok: true });
      }

      const target = findSocketByUserId(targetId);
      if (target) {
        if (action === "mute") {
          mutedUntil.set(targetId, Date.now() + 10 * 60 * 1000);
          sendWs(target.sock, { type: "error_toast", text: "You were muted for 10 minutes by Admin." });
        } else if (action === "unmute") {
          mutedUntil.delete(targetId);
          sendWs(target.sock, { type: "error_toast", text: "You were unmuted by Admin." });
        } else if (action === "kick") {
          sendWs(target.sock, { type: "kicked", text: "Removed by Admin." });
          target.sock.destroy();
        } else if (action === "ban_email") {
          if (target.user.email && !persisted.bannedEmails.includes(target.user.email)) {
            persisted.bannedEmails.push(target.user.email);
            savePersisted();
          }
          sendWs(target.sock, { type: "kicked", text: "Your account & email have been banned by Admin." });
          target.sock.destroy();
        }
      }
      return sendJson(res, 200, { ok: true, bannedEmails: persisted.bannedEmails, ...getAdminUsersSnapshot() });
    } catch (err) {
      return sendJson(res, 400, { ok: false, error: err.message });
    }
  }

  let safePath = urlPath === "/" ? "/index.html" : urlPath === "/admin" ? "/admin.html" : urlPath;
  const fullPath = path.join(PUBLIC_DIR, path.normalize(safePath));
  if (!fullPath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    return res.end("Forbidden");
  }
  fs.readFile(fullPath, (err, content) => {
    if (err) {
      res.writeHead(404);
      return res.end("Not found");
    }
    const ext = path.extname(fullPath);
    res.writeHead(200, { "Content-Type": MIME[ext] || "application/octet-stream" });
    res.end(content);
  });
});

server.on("upgrade", (req, socket) => {
  const key = req.headers["sec-websocket-key"];
  if (!key) return socket.destroy();

  const accept = crypto
    .createHash("sha1")
    .update(key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11")
    .digest("base64");

  socket.write(
    [
      "HTTP/1.1 101 Switching Protocols",
      "Upgrade: websocket",
      "Connection: Upgrade",
      `Sec-WebSocket-Accept: ${accept}`,
      "",
      "",
    ].join("\r\n")
  );

  const user = {
    id: crypto.randomUUID().slice(0, 8),
    name: "Guest",
    city: "India",
    gender: "Male",
    roomId: "all-india",
    email: "",
    emailVerified: false,
    voiceVerified: false,
    verified: false,
    dmPreference: "everyone", // Guest default: everyone (can toggle to verified or friends)
    isLive: false,
    lastMsgAt: 0,
  };
  clients.set(socket, user);

  let buffer = Buffer.alloc(0);
  socket.on("data", (chunk) => {
    buffer = Buffer.concat([buffer, chunk]);
    while (buffer.length >= 2) {
      const opcode = buffer[0] & 0x0f;
      const masked = (buffer[1] & 0x80) !== 0;
      let len = buffer[1] & 0x7f;
      let offset = 2;
      if (len === 126) {
        if (buffer.length < 4) return;
        len = buffer.readUInt16BE(2);
        offset = 4;
      } else if (len === 127) {
        if (buffer.length < 10) return;
        len = Number(buffer.readBigUInt64BE(2));
        offset = 10;
      }
      const maskLen = masked ? 4 : 0;
      if (buffer.length < offset + maskLen + len) return;
      const maskKey = masked ? buffer.subarray(offset, offset + 4) : null;
      const payload = Buffer.from(buffer.subarray(offset + maskLen, offset + maskLen + len));
      if (masked && maskKey) {
        for (let i = 0; i < payload.length; i++) payload[i] ^= maskKey[i % 4];
      }
      buffer = buffer.subarray(offset + maskLen + len);

      if (opcode === 0x8) return socket.end();
      if (opcode === 0x9) {
        socket.write(Buffer.from([0x8a, 0x00]));
        continue;
      }
      if (opcode === 0x1) {
        try {
          handleWsMessage(socket, user, JSON.parse(payload.toString("utf8")));
        } catch {}
      }
    }
  });

  socket.on("close", () => {
    const oldRoom = user.roomId;
    clients.delete(socket);
    if (oldRoom) {
      broadcastRoom(oldRoom, { type: "room_users", users: getRoomUsers(oldRoom) });
      broadcastAll({ type: "rooms_update", rooms: getRoomCounts() });
    }
  });

  socket.on("error", () => clients.delete(socket));
});

function handleWsMessage(socket, user, data) {
  switch (data.type) {
    case "join": {
      if (persisted.settings.maintenanceMode) {
        return sendWs(socket, {
          type: "maintenance_state",
          maintenanceMode: true,
          maintenanceMessage: persisted.settings.maintenanceMessage,
        });
      }
      if (!persisted.settings.enableGuestAccounts && !user.verified) {
        return sendWs(socket, { type: "error_toast", text: "Guest accounts are disabled by Admin." });
      }
      user.name = String(data.name || "DesiUser").slice(0, 20).trim() || "DesiUser";
      user.city = String(data.city || "India").slice(0, 24);
      user.gender = ["Male", "Female", "Other"].includes(data.gender) ? data.gender : "Male";
      user.roomId = persisted.rooms.some((r) => r.id === data.roomId) ? data.roomId : persisted.rooms[0].id;
      user.joinedRooms = [user.roomId];
      user.dmPreference = ["everyone", "verified", "friends"].includes(data.dmPreference) ? data.dmPreference : "everyone";
      user.joinedAt = Date.now();
      if (data.location) user.location = sanitizeLocation(data.location);

      // Auto-restore verified status if returning with same email (non-banned)
      const savedEmail = String(data.savedEmail || "").trim().toLowerCase();
      if (savedEmail && usersDb[savedEmail] && !persisted.bannedEmails.includes(savedEmail)) {
        const prof = usersDb[savedEmail];
        user.email = savedEmail;
        user.emailVerified = true;
        user.verified = true;
        user.username = prof.username || prof.name || user.name;
        user.name = user.username;
        user.city = prof.city || user.city;
        user.gender = prof.gender || user.gender;
        user.dob = prof.dob || data.dob || null;
        user.age = typeof prof.age === "number" ? prof.age : calcAgeFromDob(user.dob);
        if (data.location && data.location.status === "granted") {
          prof.location = sanitizeLocation(data.location);
          saveUsersDb();
        }
        user.location = prof.location || user.location || { status: "unavailable", label: "Not shared" };
        user.dmPreference = prof.dmPreference || "friends";
      } else {
        const cleanDob = String(data.dob || "").trim();
        const age = calcAgeFromDob(cleanDob);
        if (!data.termsAccepted) {
          return sendWs(socket, { type: "kicked", text: "Please accept Terms of Service, Privacy Policy & 18+ Rules." });
        }
        if (age < 18) {
          return sendWs(socket, { type: "kicked", text: "🔞 You must be 18+ years old to use BharatChat." });
        }
        user.dob = cleanDob;
        user.age = age;
      }

      sendWs(socket, {
        type: "init_state",
        user,
        settings: persisted.settings,
        rooms: getRoomCounts(),
        joinedRooms: user.joinedRooms,
        history: roomHistory.get(user.roomId) || [],
        users: getRoomUsers(user.roomId),
        ...(user.email ? getFriendsPayload(user.email) : { friends: [], pendingIn: [] }),
      });
      broadcastRoom(user.roomId, { type: "room_users", users: getRoomUsers(user.roomId) });
      broadcastAll({ type: "rooms_update", rooms: getRoomCounts() });
      if (user.email) notifyFriendsOnline(user);
      break;
    }

    case "set_dm_pref": {
      const pref = ["everyone", "verified", "friends"].includes(data.dmPreference) ? data.dmPreference : "everyone";
      user.dmPreference = pref;
      if (user.email && usersDb[user.email]) {
        usersDb[user.email].dmPreference = pref;
        saveUsersDb();
      }
      sendWs(socket, { type: "self_update", user });
      broadcastRoom(user.roomId, { type: "room_users", users: getRoomUsers(user.roomId) });
      break;
    }

    case "update_location": {
      if (data.location) {
        user.location = sanitizeLocation(data.location);
        if (user.email && usersDb[user.email]) {
          usersDb[user.email].location = user.location;
          saveUsersDb();
        }
      }
      break;
    }

    case "switch_room": {
      const targetRoom = persisted.rooms.find((r) => r.id === data.roomId);
      if (!targetRoom) return;
      if (targetRoom.verifiedOnly && (!persisted.settings.enableVerifiedLounge || !user.verified)) {
        return sendWs(socket, { type: "error_toast", text: "💎 Verified Lounge requires Verified Account!" });
      }
      if (!Array.isArray(user.joinedRooms)) user.joinedRooms = [user.roomId];
      if (!user.joinedRooms.includes(targetRoom.id)) user.joinedRooms.push(targetRoom.id);
      const oldRoom = user.roomId;
      user.roomId = targetRoom.id;
      sendWs(socket, {
        type: "room_joined",
        roomId: targetRoom.id,
        joinedRooms: user.joinedRooms,
        history: roomHistory.get(targetRoom.id) || [],
        users: getRoomUsers(targetRoom.id),
      });
      broadcastRoom(oldRoom, { type: "room_users", users: getRoomUsers(oldRoom) });
      broadcastRoom(targetRoom.id, { type: "room_users", users: getRoomUsers(targetRoom.id) });
      broadcastAll({ type: "rooms_update", rooms: getRoomCounts() });
      break;
    }

    case "leave_room": {
      if (!Array.isArray(user.joinedRooms) || user.joinedRooms.length <= 1) {
        return sendWs(socket, { type: "error_toast", text: "You must stay in at least 1 active chat room." });
      }
      const rid = String(data.roomId || "");
      user.joinedRooms = user.joinedRooms.filter((id) => id !== rid);
      if (user.roomId === rid) {
        user.roomId = user.joinedRooms[0];
        sendWs(socket, {
          type: "room_joined",
          roomId: user.roomId,
          joinedRooms: user.joinedRooms,
          history: roomHistory.get(user.roomId) || [],
          users: getRoomUsers(user.roomId),
        });
      } else {
        sendWs(socket, { type: "joined_rooms_update", joinedRooms: user.joinedRooms });
      }
      broadcastRoom(rid, { type: "room_users", users: getRoomUsers(rid) });
      broadcastRoom(user.roomId, { type: "room_users", users: getRoomUsers(user.roomId) });
      broadcastAll({ type: "rooms_update", rooms: getRoomCounts() });
      break;
    }

    case "chat_message": {
      const muteExp = mutedUntil.get(user.id);
      if (muteExp && muteExp > Date.now()) return sendWs(socket, { type: "error_toast", text: "You are muted." });
      const now = Date.now();
      const slowMs = Math.max(500, Number(persisted.settings.slowModeSec || 1) * 1000);
      if (now - user.lastMsgAt < slowMs) return sendWs(socket, { type: "error_toast", text: "Slow down! Anti-spam active." });
      user.lastMsgAt = now;

      const kind = data.kind || "text";
      if (kind === "image" && (persisted.settings.allowImagesInRooms === "off" || (persisted.settings.allowImagesInRooms === "verified" && !user.verified))) {
        return sendWs(socket, { type: "error_toast", text: "🔒 Only Verified users can send Images!" });
      }
      if (kind === "voice" && (persisted.settings.allowVoiceNotesInRooms === "off" || (persisted.settings.allowVoiceNotesInRooms === "verified" && !user.verified))) {
        return sendWs(socket, { type: "error_toast", text: "🔒 Only Verified users can send Voice Notes!" });
      }

      if (kind === "text") {
        const rawText = String(data.text || "");
        if (persisted.settings.blockPhoneNumbers && hasPhoneNumber(rawText)) {
          return sendWs(socket, { type: "error_toast", text: "🚫 Mobile numbers are not allowed in public chat!" });
        }
        if (persisted.settings.blockSocialIds && hasSocialHandle(rawText)) {
          return sendWs(socket, { type: "error_toast", text: "🚫 Instagram / Social IDs (@handles) are not allowed in public chat!" });
        }
        if (persisted.settings.profanityFilter && hasAbuseWord(rawText)) {
          return sendWs(socket, { type: "error_toast", text: "🚫 That word/message is blocked by Admin rules!" });
        }
      }

      const msg = {
        id: crypto.randomUUID().slice(0, 8),
        roomId: user.roomId,
        userId: user.id,
        name: user.name,
        city: user.city,
        gender: user.gender,
        verified: user.verified,
        kind,
        text: kind === "text" ? cleanPublicText(data.text) : "",
        mediaUrl: kind !== "text" ? String(data.mediaUrl || "").slice(0, 1_600_000) : "",
        disappearSec: kind === "image" ? Math.max(0, Math.min(60, Number(data.disappearSec || 0))) : 0,
        expired: false,
        replyTo: data.replyTo || null,
        reactions: {},
        time: now,
      };
      if (kind === "text" && !msg.text) return;
      pushHistory(user.roomId, msg);
      broadcastRoom(user.roomId, { type: "new_message", message: msg });

      if (msg.kind === "image" && msg.disappearSec > 0) {
        const expRoomId = user.roomId;
        const expMsgId = msg.id;
        setTimeout(() => {
          msg.mediaUrl = "";
          msg.expired = true;
          broadcastRoom(expRoomId, { type: "media_expired", msgId: expMsgId });
        }, msg.disappearSec * 1000);
      }
      break;
    }

    case "expire_media": {
      const arr = roomHistory.get(user.roomId) || [];
      const target = arr.find((m) => m.id === data.msgId);
      if (target && target.disappearSec > 0) {
        target.mediaUrl = "";
        target.expired = true;
        broadcastRoom(user.roomId, { type: "media_expired", msgId: target.id });
      }
      break;
    }

    case "screenshot_alert": {
      const target = findSocketByUserId(data.ownerId);
      const dummyOwner = persisted.dummyMembers.find((d) => d.id === data.ownerId);
      if (data.isDm) {
        const alertDm = {
          id: crypto.randomUUID().slice(0, 8),
          fromId: user.id,
          fromName: user.name,
          fromGender: user.gender,
          toId: data.ownerId,
          toName: target?.user.name || dummyOwner?.name || "Member",
          kind: "alert",
          text: `⚠️ ${user.name} took a screenshot!`,
          time: Date.now(),
        };
        sendWs(socket, { type: "dm_received", dm: alertDm });
        if (target) sendWs(target.sock, { type: "dm_received", dm: alertDm });
      }
      if (target) {
        sendWs(target.sock, {
          type: "error_toast",
          text: `⚠️ Snapchat Alert: ${user.name} took a screenshot!`,
        });
      }
      break;
    }

    case "whisper": {
      const rawText = String(data.text || "").trim();
      if (!rawText) return;
      if (persisted.settings.blockPhoneNumbers && hasPhoneNumber(rawText)) {
        return sendWs(socket, { type: "error_toast", text: "🚫 Mobile numbers cannot be shared in whispers!" });
      }
      if (persisted.settings.blockSocialIds && hasSocialHandle(rawText)) {
        return sendWs(socket, { type: "error_toast", text: "🚫 Instagram / Social IDs cannot be shared in whispers!" });
      }
      if (persisted.settings.profanityFilter && hasAbuseWord(rawText)) {
        return sendWs(socket, { type: "error_toast", text: "🚫 That word is blocked by Admin rules!" });
      }
      const dummy = persisted.dummyMembers.find((d) => d.id === data.toUserId);
      const target = findSocketByUserId(data.toUserId);
      const whisperObj = {
        id: crypto.randomUUID().slice(0, 8),
        fromId: user.id,
        fromName: user.name,
        fromGender: user.gender,
        toId: data.toUserId,
        toName: data.toName || target?.user.name || dummy?.name || "Member",
        text: cleanPublicText(rawText),
        time: Date.now(),
      };
      sendWs(socket, { type: "whisper_msg", whisper: whisperObj });
      if (target) sendWs(target.sock, { type: "whisper_msg", whisper: whisperObj });
      if (dummy) {
        setTimeout(() => {
          sendWs(socket, {
            type: "whisper_msg",
            whisper: {
              id: crypto.randomUUID().slice(0, 8),
              fromId: dummy.id,
              fromName: dummy.name,
              fromGender: dummy.gender,
              toId: user.id,
              toName: user.name,
              text: `Hey ${user.name}! Got your whisper 😉`,
              time: Date.now(),
            },
          });
        }, 700);
      }
      break;
    }

    case "friend_request": {
      if (!user.verified || !user.email) {
        return sendWs(socket, { type: "error_toast", text: "🔒 Only Verified users can send Friend Requests!" });
      }
      const dummy = persisted.dummyMembers.find((d) => d.id === data.toUserId && d.verified);
      if (dummy) {
        const botEmail = `${dummy.id}@demo.bharatchat`;
        if (!usersDb[botEmail]) {
          usersDb[botEmail] = { email: botEmail, name: dummy.name, gender: dummy.gender, city: dummy.city, friends: [], pendingIn: [], dmPreference: "everyone" };
        }
        const myRec = usersDb[user.email];
        if (myRec && !myRec.friends.includes(botEmail)) {
          myRec.friends.push(botEmail);
          if (!usersDb[botEmail].friends.includes(user.email)) usersDb[botEmail].friends.push(user.email);
          saveUsersDb();
        }
        sendWs(socket, { type: "error_toast", text: `✅ Friend request sent to ${dummy.name}!` });
        setTimeout(() => {
          sendWs(socket, { type: "friends_sync", ...getFriendsPayload(user.email) });
          sendWs(socket, { type: "error_toast", text: `🎉 ${dummy.name} accepted your Friend Request!` });
        }, 800);
        break;
      }
      const target = findSocketByUserId(data.toUserId);
      if (!target || !target.user.verified || !target.user.email) {
        return sendWs(socket, { type: "error_toast", text: "Both users must be Verified to add as Friends." });
      }
      const targetRec = usersDb[target.user.email];
      if (!targetRec) return;
      if (targetRec.friends.includes(user.email)) {
        return sendWs(socket, { type: "error_toast", text: `You and ${target.user.name} are already Friends!` });
      }
      if (!targetRec.pendingIn.some((p) => p.fromEmail === user.email)) {
        targetRec.pendingIn.push({ fromEmail: user.email, fromName: user.name, fromGender: user.gender });
        saveUsersDb();
      }
      sendWs(socket, { type: "error_toast", text: `✅ Friend request sent to ${target.user.name}!` });
      sendWs(target.sock, { type: "friends_sync", ...getFriendsPayload(target.user.email) });
      sendWs(target.sock, { type: "error_toast", text: `🤝 New Friend Request from ${user.name}!` });
      break;
    }

    case "friend_respond": {
      if (!user.email || !usersDb[user.email]) return;
      const myRec = usersDb[user.email];
      const fromEmail = String(data.fromEmail || "").toLowerCase();
      myRec.pendingIn = (myRec.pendingIn || []).filter((p) => p.fromEmail !== fromEmail);

      if (data.accept && usersDb[fromEmail]) {
        if (!myRec.friends.includes(fromEmail)) myRec.friends.push(fromEmail);
        if (!usersDb[fromEmail].friends.includes(user.email)) usersDb[fromEmail].friends.push(user.email);
        const other = findSocketByEmail(fromEmail);
        if (other) {
          sendWs(other.sock, { type: "friends_sync", ...getFriendsPayload(fromEmail) });
          sendWs(other.sock, { type: "error_toast", text: `🎉 ${user.name} accepted your Friend Request!` });
        }
      }
      saveUsersDb();
      sendWs(socket, { type: "friends_sync", ...getFriendsPayload(user.email) });
      break;
    }

    case "dm_message": {
      if (persisted.settings.requireVerifiedForDM && !user.verified) {
        return sendWs(socket, { type: "error_toast", text: "🔒 Only Verified users can send Personal DMs!" });
      }
      const dummy = persisted.dummyMembers.find((d) => d.id === data.toUserId);
      if (dummy) {
        const dmKind = ["image", "gif"].includes(data.kind) ? data.kind : "text";
        const dm = {
          id: crypto.randomUUID().slice(0, 8),
          fromId: user.id,
          fromName: user.name,
          fromGender: user.gender,
          toId: dummy.id,
          toName: dummy.name,
          kind: dmKind,
          text: dmKind === "text" ? cleanPublicText(data.text) : "",
          mediaUrl: dmKind !== "text" ? String(data.mediaUrl || "").slice(0, 1_600_000) : "",
          disappearSec: dmKind === "image" ? Math.max(0, Math.min(60, Number(data.disappearSec || 0))) : 0,
          expired: false,
          time: Date.now(),
        };
        sendWs(socket, { type: "dm_received", dm });
        setTimeout(() => {
          // Dummy replies with text + a 15s Snapchat disappearing photo so user can test!
          sendWs(socket, {
            type: "dm_received",
            dm: {
              id: crypto.randomUUID().slice(0, 8),
              fromId: dummy.id,
              fromName: dummy.name,
              fromGender: dummy.gender,
              toId: user.id,
              toName: user.name,
              kind: "text",
              text: `Hey ${user.name}! Here is a 15s Snapchat-style test pic 👇`,
              time: Date.now(),
            },
          });
          const svgSnap = "data:image/svg+xml;utf8," + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="360" height="240"><rect width="360" height="240" fill="#ecfdf5"/><text x="180" y="110" font-family="sans-serif" font-size="24" font-weight="bold" fill="#059669" text-anchor="middle">📸 Snap from ${dummy.name}</text><text x="180" y="145" font-family="sans-serif" font-size="14" fill="#475569" text-anchor="middle">Disappears in 15s!</text></svg>`);
          sendWs(socket, {
            type: "dm_received",
            dm: {
              id: crypto.randomUUID().slice(0, 8),
              fromId: dummy.id,
              fromName: dummy.name,
              fromGender: dummy.gender,
              toId: user.id,
              toName: user.name,
              kind: "image",
              mediaUrl: svgSnap,
              disappearSec: 15,
              expired: false,
              time: Date.now(),
            },
          });
        }, 700);
        break;
      }
      const target = findSocketByUserId(data.toUserId);
      if (!target) return sendWs(socket, { type: "error_toast", text: "User is offline." });

      // Enforce receiver's DM Privacy Preference!
      const pref = target.user.dmPreference || "everyone";
      if (pref === "verified" && !user.verified) {
        return sendWs(socket, { type: "error_toast", text: `🔒 ${target.user.name} only accepts DMs from Verified users.` });
      }
      if (pref === "friends") {
        const isFriend = user.email && target.user.email && usersDb[target.user.email]?.friends?.includes(user.email);
        if (!isFriend) {
          return sendWs(socket, { type: "error_toast", text: `🔒 ${target.user.name} only accepts DMs from Friends. Send a Friend Request first!` });
        }
      }

      const dmKind = ["image", "gif"].includes(data.kind) ? data.kind : "text";
      const dm = {
        id: crypto.randomUUID().slice(0, 8),
        fromId: user.id,
        fromName: user.name,
        fromGender: user.gender,
        toId: target.user.id,
        toName: target.user.name,
        kind: dmKind,
        text: dmKind === "text" ? cleanPublicText(data.text) : "",
        mediaUrl: dmKind !== "text" ? String(data.mediaUrl || "").slice(0, 1_600_000) : "",
        disappearSec: dmKind === "image" ? Math.max(0, Math.min(60, Number(data.disappearSec || 0))) : 0,
        expired: false,
        time: Date.now(),
      };
      if (dmKind === "text" && !dm.text) return;
      sendWs(socket, { type: "dm_received", dm });
      sendWs(target.sock, { type: "dm_received", dm });
      break;
    }

    // Live Cam & Voice WebRTC Signaling
    case "toggle_live": {
      if (!persisted.settings.enableLiveCam || !user.verified) {
        return sendWs(socket, { type: "error_toast", text: "🔒 Only Verified users can Go Live with Cam!" });
      }
      user.isLive = Boolean(data.isLive);
      sendWs(socket, { type: "self_update", user });
      broadcastRoom(user.roomId, { type: "room_users", users: getRoomUsers(user.roomId) });
      break;
    }

    case "cam_request": {
      const dummy = persisted.dummyMembers.find((d) => d.id === data.toUserId && d.isLive);
      if (dummy) {
        setTimeout(() => {
          sendWs(socket, {
            type: "cam_response_in",
            accepted: true,
            fromId: dummy.id,
            fromName: dummy.name,
          });
        }, 700);
        break;
      }
      const target = findSocketByUserId(data.toUserId);
      if (!target || !target.user.isLive) {
        return sendWs(socket, { type: "error_toast", text: "This user is not Live right now." });
      }
      sendWs(target.sock, {
        type: "cam_request_in",
        fromId: user.id,
        fromName: user.name,
        fromGender: user.gender,
      });
      sendWs(socket, { type: "error_toast", text: `📹 Cam call request sent to ${target.user.name}...` });
      break;
    }

    case "cam_response": {
      const target = findSocketByUserId(data.toUserId);
      if (!target) return;
      sendWs(target.sock, {
        type: "cam_response_in",
        accepted: Boolean(data.accepted),
        fromId: user.id,
        fromName: user.name,
      });
      break;
    }

    case "rtc_signal": {
      const target = findSocketByUserId(data.toUserId);
      if (!target) return;
      sendWs(target.sock, {
        type: "rtc_signal",
        fromId: user.id,
        signal: data.signal,
      });
      break;
    }

    case "react": {
      const arr = roomHistory.get(user.roomId) || [];
      const target = arr.find((m) => m.id === data.msgId);
      if (!target) return;
      const emoji = String(data.emoji || "❤️").slice(0, 4);
      target.reactions[emoji] = (target.reactions[emoji] || 0) + 1;
      broadcastRoom(user.roomId, { type: "reaction_update", msgId: target.id, reactions: target.reactions });
      break;
    }

    case "report": {
      const rep = {
        id: crypto.randomUUID().slice(0, 8),
        reporter: user.name,
        targetId: data.targetId,
        targetName: data.targetName,
        text: String(data.text || "").slice(0, 120),
        roomId: user.roomId,
        time: Date.now(),
      };
      reports.push(rep);
      db.logReport(rep);
      sendWs(socket, { type: "error_toast", text: "🚩 Report sent to Admin Panel." });
      break;
    }
  }
}

(async function startServer() {
  const loaded = await db.loadInitialData({ DEFAULT_SETTINGS, DEFAULT_ROOMS, DEFAULT_DUMMY_MEMBERS });
  persisted = loaded.persisted;
  usersDb = loaded.usersDb;
  persisted.rooms.forEach((r) => {
    if (!roomHistory.has(r.id)) roomHistory.set(r.id, []);
  });
  server.listen(PORT, () => {
    console.log(`BharatChat running on http://localhost:${PORT} (DB: ${loaded.mode})`);
  });
})();
