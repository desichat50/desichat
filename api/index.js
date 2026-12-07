const crypto = require("crypto");
const db = require("../db");

const ADMIN_PASSCODE = process.env.ADMIN_PASSCODE || "admin123";
const OTP_SECRET = process.env.OTP_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY || "bharatchat-otp-secret";
const SUPABASE_URL = (process.env.SUPABASE_URL || "").replace(/\/+$/, "");
const SUPABASE_PUBLISHABLE_KEY = process.env.SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "";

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
  requireVerifiedForDM: false,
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

function sendJson(res, status, data) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json");
  res.end(JSON.stringify(data));
}

async function readBody(req) {
  if (req.body && typeof req.body === "object") return req.body;
  return new Promise((resolve, reject) => {
    let raw = "";
    req.on("data", (c) => {
      raw += c;
      if (raw.length > 2_000_000) reject(new Error("Payload too large"));
    });
    req.on("end", () => {
      try { resolve(raw ? JSON.parse(raw) : {}); } catch { reject(new Error("Invalid JSON")); }
    });
    req.on("error", reject);
  });
}

function normalizeUsername(raw) {
  return String(raw || "").trim().toLowerCase();
}
function findUserByUsername(usersDb, username) {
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

function signOtpToken(email, code) {
  const exp = Date.now() + 10 * 60 * 1000;
  const payload = Buffer.from(JSON.stringify({ email, code, exp })).toString("base64url");
  const sig = crypto.createHmac("sha256", OTP_SECRET).update(payload).digest("base64url");
  return `${payload}.${sig}`;
}
function verifyOtpToken(token, email, code) {
  if (!token || !String(token).includes(".")) return false;
  const [payload, sig] = String(token).split(".");
  const expected = crypto.createHmac("sha256", OTP_SECRET).update(payload).digest("base64url");
  if (sig.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return false;
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    return data.email === email && data.code === String(code || "").trim() && data.exp >= Date.now();
  } catch {
    return false;
  }
}

module.exports = async (req, res) => {
  const urlPath = (req.url || "").split("?")[0];
  const { persisted, usersDb } = await db.loadInitialData({ DEFAULT_SETTINGS, DEFAULT_ROOMS, DEFAULT_DUMMY_MEMBERS });

  if (req.method === "GET" && urlPath === "/api/public/status") {
    const { adminPasscode: _ap, ...safeSettings } = persisted.settings || {};
    return sendJson(res, 200, {
      ok: true,
      mode: "vercel-supabase",
      maintenanceMode: Boolean(persisted.settings.maintenanceMode),
      maintenanceMessage: persisted.settings.maintenanceMessage || DEFAULT_SETTINGS.maintenanceMessage,
      rooms: persisted.rooms.filter((r) => !r.verifiedOnly),
      allRooms: persisted.rooms,
      settings: safeSettings,
      dummyMembers: persisted.dummyMembers,
      supabaseUrl: SUPABASE_URL,
      supabasePublishableKey: SUPABASE_PUBLISHABLE_KEY,
    });
  }

  const body = req.method === "POST" ? await readBody(req).catch(() => ({})) : {};

  if (req.method === "POST" && urlPath === "/api/auth/request-otp") {
    const cleanEmail = String(body.email || "").trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return sendJson(res, 400, { ok: false, error: "Enter a valid email address." });
    }
    if (persisted.bannedEmails.includes(cleanEmail)) {
      return sendJson(res, 403, { ok: false, error: "🚫 This email is permanently banned by Admin." });
    }
    const code = String(Math.floor(100000 + Math.random() * 900000));
    const otpToken = signOtpToken(cleanEmail, code);
    const payload = { ok: true, otpToken };
    // Until SMTP is attached, return devOtp so email verification works out-of-the-box
    payload.devOtp = code;
    return sendJson(res, 200, payload);
  }

  if (req.method === "POST" && urlPath === "/api/auth/signup") {
    const cleanEmail = String(body.email || "").trim().toLowerCase();
    const cleanUsername = String(body.username || "").trim();
    const rawPassword = String(body.password || "");
    const cleanCity = String(body.city || "India").trim().slice(0, 24) || "India";
    const cleanGender = ["Male", "Female", "Other"].includes(body.gender) ? body.gender : "Male";
    const cleanDob = String(body.dob || "").trim();
    const age = calcAgeFromDob(cleanDob);

    if (!body.termsAccepted) return sendJson(res, 400, { ok: false, error: "Please agree to the Terms of Service, Privacy Policy & 18+ Rules." });
    if (age < 18) return sendJson(res, 400, { ok: false, error: "🔞 You must be 18+ years old to use BharatChat." });
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) return sendJson(res, 400, { ok: false, error: "Enter a valid email address." });
    if (persisted.bannedEmails.includes(cleanEmail)) return sendJson(res, 403, { ok: false, error: "🚫 This email is permanently banned by Admin." });
    if (usersDb[cleanEmail]) return sendJson(res, 409, { ok: false, error: "This email is already registered. Please use Login." });
    if (!/^[a-zA-Z0-9_]{3,20}$/.test(cleanUsername)) return sendJson(res, 400, { ok: false, error: "Username must be 3-20 characters (letters, numbers, underscore)." });
    if (findUserByUsername(usersDb, cleanUsername)) return sendJson(res, 409, { ok: false, error: "Username is already taken. Try another one." });
    if (rawPassword.length < 6) return sendJson(res, 400, { ok: false, error: "Password must be at least 6 characters." });
    if (!verifyOtpToken(body.otpToken, cleanEmail, body.code)) return sendJson(res, 400, { ok: false, error: "Invalid or expired Email OTP." });

    usersDb[cleanEmail] = {
      email: cleanEmail,
      username: cleanUsername,
      name: cleanUsername,
      passwordHash: hashPassword(rawPassword),
      gender: cleanGender,
      city: cleanCity,
      dob: cleanDob,
      age,
      location: sanitizeLocation(body.location),
      termsAcceptedAt: Date.now(),
      friends: [],
      pendingIn: [],
      dmPreference: "friends",
    };
    await db.saveUsersDb(usersDb);
    return sendJson(res, 200, { ok: true, profile: publicProfile(usersDb[cleanEmail]) });
  }

  if (req.method === "POST" && urlPath === "/api/auth/login-password") {
    const cleanId = String(body.identifier || "").trim().toLowerCase();
    const rawPassword = String(body.password || "");
    if (!cleanId || !rawPassword) return sendJson(res, 400, { ok: false, error: "Enter your username/email and password." });
    const profile = usersDb[cleanId] || findUserByUsername(usersDb, cleanId);
    if (!profile) return sendJson(res, 404, { ok: false, error: "Account not found. Check your username/email or Sign Up." });
    if (persisted.bannedEmails.includes(profile.email)) return sendJson(res, 403, { ok: false, error: "🚫 This account is permanently banned by Admin." });
    if (!profile.passwordHash) return sendJson(res, 400, { ok: false, error: "No password set for this account. Use Email OTP login below." });
    if (!verifyPassword(rawPassword, profile.passwordHash)) return sendJson(res, 401, { ok: false, error: "Incorrect password." });
    return sendJson(res, 200, { ok: true, profile: publicProfile(profile) });
  }

  if (req.method === "POST" && urlPath === "/api/auth/direct-login") {
    const cleanEmail = String(body.email || "").trim().toLowerCase();
    if (persisted.bannedEmails.includes(cleanEmail)) return sendJson(res, 403, { ok: false, error: "🚫 This email is permanently banned." });
    if (!verifyOtpToken(body.otpToken, cleanEmail, body.code)) return sendJson(res, 400, { ok: false, error: "Invalid or expired OTP." });
    if (!usersDb[cleanEmail]) return sendJson(res, 404, { ok: false, error: "No verified account found for this email." });
    return sendJson(res, 200, { ok: true, profile: publicProfile(usersDb[cleanEmail]) });
  }

  if (req.method === "POST" && urlPath === "/api/auth/verify-otp") {
    const cleanEmail = String(body.email || "").trim().toLowerCase();
    if (persisted.bannedEmails.includes(cleanEmail)) return sendJson(res, 403, { ok: false, error: "🚫 This email is banned." });
    if (!verifyOtpToken(body.otpToken, cleanEmail, body.code)) return sendJson(res, 400, { ok: false, error: "Invalid or expired OTP." });
    if (!usersDb[cleanEmail]) {
      usersDb[cleanEmail] = {
        email: cleanEmail,
        name: String(body.name || "VerifiedUser").slice(0, 20),
        gender: body.gender || "Male",
        city: body.city || "India",
        friends: [],
        pendingIn: [],
        dmPreference: "friends",
      };
      await db.saveUsersDb(usersDb);
    }
    return sendJson(res, 200, { ok: true, verified: true, profile: publicProfile(usersDb[cleanEmail]) });
  }

  if (req.method === "POST" && urlPath === "/api/auth/verify-voice") {
    if (!body.phraseMatched) return sendJson(res, 400, { ok: false, error: "Phrase did not match!" });
    if (!body.durationMs || body.durationMs < 900) return sendJson(res, 400, { ok: false, error: "Voice clip too short." });
    const pitch = Number(body.avgPitchHz || 0);
    if (body.claimedGender === "Female" && pitch > 0 && pitch < 148) return sendJson(res, 400, { ok: false, error: `Pitch (${Math.round(pitch)} Hz) did not match Female range.` });
    if (body.claimedGender === "Male" && pitch > 185) return sendJson(res, 400, { ok: false, error: `Pitch (${Math.round(pitch)} Hz) did not match Male range.` });
    return sendJson(res, 200, { ok: true, voiceVerified: true });
  }

  if (req.method === "POST" && urlPath === "/api/auth/profile-sync") {
    const cleanEmail = String(body.email || "").trim().toLowerCase();
    if (!cleanEmail || !usersDb[cleanEmail]) return sendJson(res, 404, { ok: false, error: "Not found" });
    if (body.dmPreference) usersDb[cleanEmail].dmPreference = body.dmPreference;
    if (body.location) usersDb[cleanEmail].location = sanitizeLocation(body.location);
    await db.saveUsersDb(usersDb);
    return sendJson(res, 200, { ok: true });
  }

  if (req.method === "POST" && urlPath === "/api/report") {
    await db.logReport({
      reporter: String(body.reporter || "User"),
      targetId: body.targetId,
      targetName: String(body.targetName || "Unknown"),
      text: String(body.text || "").slice(0, 120),
      roomId: body.roomId,
    });
    return sendJson(res, 200, { ok: true });
  }

  const activeAdminPass = (persisted.settings && persisted.settings.adminPasscode) || ADMIN_PASSCODE;

  if (req.method === "POST" && urlPath === "/api/admin/login") {
    if (body.passcode !== activeAdminPass) return sendJson(res, 401, { ok: false, error: "Invalid Admin Passcode" });
    const { adminPasscode: _ap, ...safeSettings } = persisted.settings || {};
    const registeredUsers = Object.values(usersDb).map((prof) => ({
      ...publicProfile(prof),
      banned: persisted.bannedEmails.includes(prof.email),
      friendsCount: Array.isArray(prof.friends) ? prof.friends.length : 0,
    }));
    return sendJson(res, 200, {
      ok: true,
      settings: safeSettings,
      rooms: persisted.rooms,
      dummyMembers: persisted.dummyMembers,
      bannedEmails: persisted.bannedEmails,
      reports: [],
      onlineUsers: [],
      registeredUsers,
    });
  }

  if (req.method === "POST" && urlPath === "/api/admin/change-password") {
    if (body.passcode !== activeAdminPass) return sendJson(res, 401, { ok: false, error: "Unauthorized" });
    const nextPass = String(body.newPasscode || "").trim();
    if (nextPass.length < 6) return sendJson(res, 400, { ok: false, error: "Password must be at least 6 characters." });
    persisted.settings = { ...(persisted.settings || {}), adminPasscode: nextPass };
    await db.savePersisted(persisted);
    return sendJson(res, 200, { ok: true });
  }

  if (req.method === "POST" && urlPath === "/api/admin/users") {
    if (body.passcode !== activeAdminPass) return sendJson(res, 401, { ok: false, error: "Unauthorized" });
    const registeredUsers = Object.values(usersDb).map((prof) => ({
      ...publicProfile(prof),
      banned: persisted.bannedEmails.includes(prof.email),
      friendsCount: Array.isArray(prof.friends) ? prof.friends.length : 0,
    }));
    return sendJson(res, 200, { ok: true, onlineUsers: [], registeredUsers, bannedEmails: persisted.bannedEmails });
  }

  if (req.method === "POST" && urlPath === "/api/admin/update") {
    if (body.passcode !== activeAdminPass) return sendJson(res, 401, { ok: false, error: "Unauthorized" });
    if (body.settings) {
      const keptPass = persisted.settings?.adminPasscode;
      persisted.settings = { ...persisted.settings, ...body.settings };
      if (keptPass) persisted.settings.adminPasscode = keptPass;
    }
    if (Array.isArray(body.rooms)) {
      persisted.rooms = body.rooms.map((r) => ({
        id: String(r.id).trim().toLowerCase().replace(/[^a-z0-9-_]/g, "-") || `room-${Date.now()}`,
        name: String(r.name).slice(0, 36),
        desc: String(r.desc || "").slice(0, 60),
        verifiedOnly: Boolean(r.verifiedOnly),
      }));
    }
    if (Array.isArray(body.dummyMembers)) {
      persisted.dummyMembers = body.dummyMembers.map((d, idx) => ({
        id: d.id || `bot-${idx + 1}`,
        name: String(d.name).slice(0, 20),
        gender: d.gender || "Male",
        city: String(d.city || "India").slice(0, 24),
        roomId: d.roomId || "all-india",
        verified: Boolean(d.verified),
        isLive: Boolean(d.isLive),
      }));
    }
    await db.savePersisted(persisted);
    return sendJson(res, 200, { ok: true });
  }

  if (req.method === "POST" && urlPath === "/api/admin/action") {
    if (body.passcode !== activeAdminPass) return sendJson(res, 401, { ok: false, error: "Unauthorized" });
    if (body.action === "unban_email" && body.email) {
      persisted.bannedEmails = persisted.bannedEmails.filter((e) => e !== String(body.email).toLowerCase());
      await db.savePersisted(persisted);
    } else if (body.action === "ban_email" && body.email) {
      const cleanEm = String(body.email).trim().toLowerCase();
      if (!persisted.bannedEmails.includes(cleanEm)) {
        persisted.bannedEmails.push(cleanEm);
        await db.savePersisted(persisted);
      }
    }
    const registeredUsers = Object.values(usersDb).map((prof) => ({
      ...publicProfile(prof),
      banned: persisted.bannedEmails.includes(prof.email),
      friendsCount: Array.isArray(prof.friends) ? prof.friends.length : 0,
    }));
    return sendJson(res, 200, { ok: true, bannedEmails: persisted.bannedEmails, registeredUsers });
  }

  return sendJson(res, 404, { ok: false, error: "Not found" });
};
