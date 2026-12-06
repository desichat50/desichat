const fs = require("fs");
const path = require("path");

const SUPABASE_URL = (process.env.SUPABASE_URL || "").replace(/\/+$/, "");
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
const USE_SUPABASE = Boolean(SUPABASE_URL && SUPABASE_KEY);

const STATE_FILE = path.join(__dirname, "admin-state.json");
const USERS_FILE = path.join(__dirname, "users-db.json");

async function sbFetch(table, query = "", options = {}) {
  const headers = {
    apikey: SUPABASE_KEY,
    "Content-Type": "application/json",
    Prefer: "return=representation",
    ...(options.headers || {}),
  };
  if (SUPABASE_KEY.startsWith("eyJ")) {
    headers.Authorization = `Bearer ${SUPABASE_KEY}`;
  }
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${table}${query}`, {
    ...options,
    headers,
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Supabase ${table} error (${res.status}): ${text}`);
  }
  const text = await res.text();
  return text ? JSON.parse(text) : null;
}

function rowToUser(r) {
  return {
    email: r.email,
    username: r.username,
    name: r.name,
    passwordHash: r.password_hash || undefined,
    gender: r.gender,
    city: r.city,
    dob: r.dob || undefined,
    age: typeof r.age === "number" ? r.age : undefined,
    location: r.location || undefined,
    dmPreference: r.dm_preference || "friends",
    friends: Array.isArray(r.friends) ? r.friends : [],
    pendingIn: Array.isArray(r.pending_in) ? r.pending_in : [],
    termsAcceptedAt: r.terms_accepted_at || undefined,
  };
}

function userToRow(u) {
  return {
    email: u.email,
    username: u.username || u.name,
    name: u.name || u.username,
    password_hash: u.passwordHash || null,
    gender: u.gender || "Male",
    city: u.city || "India",
    dob: u.dob || null,
    age: typeof u.age === "number" ? u.age : null,
    location: u.location || null,
    dm_preference: u.dmPreference || "friends",
    friends: u.friends || [],
    pending_in: u.pendingIn || [],
    terms_accepted_at: u.termsAcceptedAt || null,
  };
}

async function loadInitialData(defaults) {
  let persisted = {
    settings: { ...defaults.DEFAULT_SETTINGS },
    rooms: defaults.DEFAULT_ROOMS.map((r) => ({ ...r })),
    dummyMembers: defaults.DEFAULT_DUMMY_MEMBERS.map((d) => ({ ...d })),
    bannedEmails: [],
  };
  let usersDb = {};

  if (USE_SUPABASE) {
    try {
      const stateRows = await sbFetch("bharatchat_state", "?id=eq.global&select=*");
      if (Array.isArray(stateRows) && stateRows[0]) {
        const s = stateRows[0];
        persisted = {
          settings: { ...defaults.DEFAULT_SETTINGS, ...(s.settings || {}) },
          rooms: Array.isArray(s.rooms) && s.rooms.length ? s.rooms : persisted.rooms,
          dummyMembers: Array.isArray(s.dummy_members) ? s.dummy_members : persisted.dummyMembers,
          bannedEmails: Array.isArray(s.banned_emails) ? s.banned_emails : [],
        };
      } else {
        await savePersisted(persisted);
      }

      const userRows = await sbFetch("bharatchat_users", "?select=*");
      if (Array.isArray(userRows)) {
        userRows.forEach((r) => {
          usersDb[r.email] = rowToUser(r);
        });
      }
      console.log(`[DB] Connected to Supabase (${Object.keys(usersDb).length} users loaded).`);
      return { persisted, usersDb, mode: "supabase" };
    } catch (err) {
      console.error("[DB] Supabase load failed, falling back to local JSON:", err.message);
    }
  }

  try {
    if (fs.existsSync(STATE_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(STATE_FILE, "utf8"));
      persisted = {
        settings: { ...defaults.DEFAULT_SETTINGS, ...(parsed.settings || {}) },
        rooms: Array.isArray(parsed.rooms) && parsed.rooms.length ? parsed.rooms : persisted.rooms,
        dummyMembers: Array.isArray(parsed.dummyMembers) ? parsed.dummyMembers : persisted.dummyMembers,
        bannedEmails: Array.isArray(parsed.bannedEmails) ? parsed.bannedEmails : [],
      };
    }
  } catch {}

  try {
    if (fs.existsSync(USERS_FILE)) {
      usersDb = JSON.parse(fs.readFileSync(USERS_FILE, "utf8"));
    }
  } catch {}

  console.log(`[DB] Using local JSON storage (${Object.keys(usersDb).length} users loaded).`);
  return { persisted, usersDb, mode: "local" };
}

async function savePersisted(persisted) {
  try {
    fs.writeFileSync(STATE_FILE, JSON.stringify(persisted, null, 2));
  } catch {}
  if (USE_SUPABASE) {
    try {
      await sbFetch("bharatchat_state", "?on_conflict=id", {
        method: "POST",
        headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
        body: JSON.stringify({
          id: "global",
          settings: persisted.settings,
          rooms: persisted.rooms,
          dummy_members: persisted.dummyMembers,
          banned_emails: persisted.bannedEmails,
          updated_at: new Date().toISOString(),
        }),
      });
    } catch (err) {
      console.error("[DB] Supabase savePersisted failed:", err.message);
    }
  }
}

async function saveUsersDb(usersDb) {
  try {
    fs.writeFileSync(USERS_FILE, JSON.stringify(usersDb, null, 2));
  } catch {}
  if (USE_SUPABASE) {
    const rows = Object.values(usersDb).map(userToRow);
    if (!rows.length) return;
    try {
      await sbFetch("bharatchat_users", "?on_conflict=email", {
        method: "POST",
        headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
        body: JSON.stringify(rows),
      });
    } catch (err) {
      console.error("[DB] Supabase saveUsersDb failed:", err.message);
    }
  }
}

async function logReport(rep) {
  if (!USE_SUPABASE) return;
  try {
    await sbFetch("bharatchat_reports", "", {
      method: "POST",
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify({
        reporter: rep.reporter,
        target_id: rep.targetId || null,
        target_name: rep.targetName,
        text: rep.text,
        room_id: rep.roomId || null,
      }),
    });
  } catch {}
}

module.exports = {
  USE_SUPABASE,
  loadInitialData,
  savePersisted,
  saveUsersDb,
  logReport,
};
