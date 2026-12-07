(() => {
  // Drop-in Supabase Realtime (Presence + Broadcast) transport for 100% Vercel + Supabase mode
  let activeChannel = null;
  let cachedOnlineUsers = [];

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
  function hasAbuseWord(text, settings) {
    const lower = String(text || "").toLowerCase();
    const list = Array.isArray(settings?.blockedWords) ? settings.blockedWords : [];
    return list.some((w) => {
      const clean = String(w || "").trim();
      if (!clean) return false;
      const escaped = clean.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      return new RegExp(`\\b${escaped}\\b`, "i").test(lower);
    });
  }

  function createTransport(config) {
    const { supabaseUrl, supabaseKey, bootstrap } = config;
    const client = window.supabase.createClient(supabaseUrl, supabaseKey);
    const userId = "u-" + Math.random().toString(36).slice(2, 10);
    const roomHistory = new Map();
    let settings = bootstrap.settings || {};
    let rooms = bootstrap.allRooms || bootstrap.rooms || [];
    let dummyMembers = bootstrap.dummyMembers || [];
    let mutedUntilMs = 0;

    let selfUser = {
      id: userId,
      name: "Guest",
      city: "India",
      gender: "Male",
      roomId: "all-india",
      joinedRooms: ["all-india"],
      email: "",
      emailVerified: false,
      voiceVerified: false,
      verified: false,
      dmPreference: "everyone",
      isLive: false,
      lastMsgAt: 0,
    };

    const transport = {
      readyState: 0,
      onopen: null,
      onmessage: null,
      onclose: null,
      send(raw) {
        handleOutbound(JSON.parse(raw));
      },
      close() {
        transport.readyState = 3;
        if (activeChannel) {
          client.removeChannel(activeChannel);
          activeChannel = null;
        }
        if (transport.onclose) transport.onclose();
      },
    };

    function emit(obj) {
      if (transport.onmessage) transport.onmessage({ data: JSON.stringify(obj) });
    }

    function getPresenceUsers() {
      if (!activeChannel) return [];
      const state = activeChannel.presenceState();
      const list = [];
      Object.values(state).forEach((entries) => {
        if (Array.isArray(entries) && entries[0]) list.push(entries[0]);
      });
      cachedOnlineUsers = list;
      return list;
    }

    function getRoomUsers(roomId) {
      const live = getPresenceUsers().filter((u) => u.roomId === roomId || (Array.isArray(u.joinedRooms) && u.joinedRooms.includes(roomId)));
      const dummies = settings.enableDummyMembers
        ? dummyMembers.filter((d) => d.roomId === roomId).map((d) => ({ ...d, isDummy: true }))
        : [];
      return [...live, ...dummies];
    }

    function getRoomCounts() {
      const counts = {};
      rooms.forEach((r) => (counts[r.id] = 0));
      getPresenceUsers().forEach((u) => {
        const j = Array.isArray(u.joinedRooms) && u.joinedRooms.length ? u.joinedRooms : [u.roomId];
        j.forEach((rid) => { if (counts[rid] !== undefined) counts[rid] += 1; });
      });
      if (settings.enableDummyMembers) {
        dummyMembers.forEach((d) => { if (counts[d.roomId] !== undefined) counts[d.roomId] += 1; });
      }
      return rooms.map((r) => ({ ...r, online: counts[r.id] || 0 }));
    }

    async function syncPresence() {
      if (activeChannel && transport.readyState === 1) {
        await activeChannel.track({ ...selfUser, joinedAt: selfUser.joinedAt || Date.now() });
      }
    }

    function sendBroadcast(event, payload) {
      if (!activeChannel) return;
      activeChannel.send({ type: "broadcast", event, payload });
    }

    function handleOutbound(data) {
      switch (data.type) {
        case "join": {
          selfUser.name = String(data.name || "DesiUser").slice(0, 20).trim() || "DesiUser";
          selfUser.city = String(data.city || "India").slice(0, 24);
          selfUser.gender = ["Male", "Female", "Other"].includes(data.gender) ? data.gender : "Male";
          selfUser.roomId = rooms.some((r) => r.id === data.roomId) ? data.roomId : rooms[0]?.id || "all-india";
          selfUser.joinedRooms = [selfUser.roomId];
          selfUser.dob = data.dob || null;
          selfUser.location = data.location || null;
          if (data.savedEmail) {
            selfUser.email = String(data.savedEmail).trim().toLowerCase();
            selfUser.emailVerified = true;
            selfUser.verified = true;
            selfUser.dmPreference = data.dmPreference || "friends";
          }
          syncPresence().then(() => {
            emit({
              type: "init_state",
              user: selfUser,
              settings,
              rooms: getRoomCounts(),
              joinedRooms: selfUser.joinedRooms,
              history: roomHistory.get(selfUser.roomId) || [],
              users: getRoomUsers(selfUser.roomId),
              friends: [],
              pendingIn: [],
            });
          });
          break;
        }
        case "switch_room": {
          const rm = rooms.find((r) => r.id === data.roomId);
          if (!rm) return;
          if (rm.verifiedOnly && (!settings.enableVerifiedLounge || !selfUser.verified)) {
            return emit({ type: "error_toast", text: "💎 Verified Lounge requires Verified Account!" });
          }
          if (!selfUser.joinedRooms.includes(rm.id)) selfUser.joinedRooms.push(rm.id);
          selfUser.roomId = rm.id;
          syncPresence();
          emit({
            type: "room_joined",
            roomId: rm.id,
            joinedRooms: selfUser.joinedRooms,
            history: roomHistory.get(rm.id) || [],
            users: getRoomUsers(rm.id),
          });
          emit({ type: "rooms_update", rooms: getRoomCounts() });
          break;
        }
        case "leave_room": {
          if (selfUser.joinedRooms.length <= 1) return emit({ type: "error_toast", text: "You must stay in at least 1 active chat room." });
          selfUser.joinedRooms = selfUser.joinedRooms.filter((id) => id !== data.roomId);
          if (selfUser.roomId === data.roomId) {
            selfUser.roomId = selfUser.joinedRooms[0];
            emit({
              type: "room_joined",
              roomId: selfUser.roomId,
              joinedRooms: selfUser.joinedRooms,
              history: roomHistory.get(selfUser.roomId) || [],
              users: getRoomUsers(selfUser.roomId),
            });
          } else {
            emit({ type: "joined_rooms_update", joinedRooms: selfUser.joinedRooms });
          }
          syncPresence();
          emit({ type: "rooms_update", rooms: getRoomCounts() });
          break;
        }
        case "set_dm_pref": {
          selfUser.dmPreference = data.dmPreference || "everyone";
          syncPresence();
          emit({ type: "self_update", user: selfUser });
          if (selfUser.email) {
            fetch("/api/auth/profile-sync", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ email: selfUser.email, dmPreference: selfUser.dmPreference }),
            }).catch(() => {});
          }
          break;
        }
        case "update_location": {
          selfUser.location = data.location;
          syncPresence();
          if (selfUser.email) {
            fetch("/api/auth/profile-sync", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ email: selfUser.email, location: data.location }),
            }).catch(() => {});
          }
          break;
        }
        case "toggle_live": {
          if (!settings.enableLiveCam || !selfUser.verified) {
            return emit({ type: "error_toast", text: "🔒 Only Verified users can Go Live with Cam!" });
          }
          selfUser.isLive = Boolean(data.isLive);
          syncPresence();
          emit({ type: "self_update", user: selfUser });
          break;
        }
        case "chat_message": {
          if (mutedUntilMs > Date.now()) return emit({ type: "error_toast", text: "You are muted by Admin." });
          const now = Date.now();
          const slowMs = Math.max(500, Number(settings.slowModeSec || 1) * 1000);
          if (now - selfUser.lastMsgAt < slowMs) return emit({ type: "error_toast", text: "Slow down! Anti-spam active." });
          selfUser.lastMsgAt = now;

          const kind = data.kind || "text";
          if (kind === "image" && (settings.allowImagesInRooms === "off" || (settings.allowImagesInRooms === "verified" && !selfUser.verified))) {
            return emit({ type: "error_toast", text: "🔒 Only Verified users can send Images!" });
          }
          if (kind === "voice" && (settings.allowVoiceNotesInRooms === "off" || (settings.allowVoiceNotesInRooms === "verified" && !selfUser.verified))) {
            return emit({ type: "error_toast", text: "🔒 Only Verified users can send Voice Notes!" });
          }
          if (kind === "text") {
            const rawText = String(data.text || "");
            if (settings.blockPhoneNumbers && hasPhoneNumber(rawText)) return emit({ type: "error_toast", text: "🚫 Mobile numbers are not allowed in public chat!" });
            if (settings.blockSocialIds && hasSocialHandle(rawText)) return emit({ type: "error_toast", text: "🚫 Instagram / Social IDs (@handles) are not allowed in public chat!" });
            if (settings.profanityFilter && hasAbuseWord(rawText, settings)) return emit({ type: "error_toast", text: "🚫 That word/message is blocked by Admin rules!" });
          }
          const msg = {
            id: Math.random().toString(36).slice(2, 10),
            roomId: selfUser.roomId,
            userId: selfUser.id,
            name: selfUser.name,
            city: selfUser.city,
            gender: selfUser.gender,
            verified: selfUser.verified,
            kind,
            text: kind === "text" ? String(data.text || "").slice(0, 400).trim() : "",
            mediaUrl: kind !== "text" ? String(data.mediaUrl || "").slice(0, 220000) : "",
            disappearSec: kind === "image" ? Math.max(0, Math.min(60, Number(data.disappearSec || 0))) : 0,
            expired: false,
            replyTo: data.replyTo || null,
            reactions: {},
            time: now,
          };
          if (kind === "text" && !msg.text) return;
          sendBroadcast("chat_message", msg);
          if (msg.kind === "image" && msg.disappearSec > 0) {
            setTimeout(() => sendBroadcast("media_expired", { roomId: msg.roomId, msgId: msg.id }), msg.disappearSec * 1000);
          }
          break;
        }
        case "expire_media": {
          sendBroadcast("media_expired", { roomId: selfUser.roomId, msgId: data.msgId });
          break;
        }
        case "react": {
          sendBroadcast("react", { roomId: selfUser.roomId, msgId: data.msgId, emoji: data.emoji || "❤️" });
          break;
        }
        case "whisper": {
          const dummy = dummyMembers.find((d) => d.id === data.toUserId);
          const w = {
            id: Math.random().toString(36).slice(2, 10),
            fromId: selfUser.id,
            fromName: selfUser.name,
            fromGender: selfUser.gender,
            toId: data.toUserId,
            toName: data.toName || dummy?.name || "Member",
            text: String(data.text || "").slice(0, 300),
            time: Date.now(),
          };
          sendBroadcast("whisper", w);
          if (dummy) {
            setTimeout(() => {
              emit({ type: "whisper_msg", whisper: { ...w, id: "w-" + Date.now(), fromId: dummy.id, fromName: dummy.name, fromGender: dummy.gender, toId: selfUser.id, toName: selfUser.name, text: `Hey ${selfUser.name}! Got your whisper 😉` } });
            }, 600);
          }
          break;
        }
        case "dm_message": {
          const dummy = dummyMembers.find((d) => d.id === data.toUserId);
          const dmKind = ["image", "gif"].includes(data.kind) ? data.kind : "text";
          const dm = {
            id: Math.random().toString(36).slice(2, 10),
            fromId: selfUser.id,
            fromName: selfUser.name,
            fromGender: selfUser.gender,
            toId: data.toUserId,
            toName: dummy?.name || "Member",
            kind: dmKind,
            text: dmKind === "text" ? String(data.text || "").slice(0, 400) : "",
            mediaUrl: dmKind !== "text" ? String(data.mediaUrl || "").slice(0, 220000) : "",
            disappearSec: dmKind === "image" ? Math.max(0, Math.min(60, Number(data.disappearSec || 0))) : 0,
            expired: false,
            time: Date.now(),
          };
          if (dummy) {
            emit({ type: "dm_received", dm });
            setTimeout(() => {
              const svgSnap = "data:image/svg+xml;utf8," + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="360" height="240"><rect width="360" height="240" fill="#ecfdf5"/><text x="180" y="110" font-family="sans-serif" font-size="24" font-weight="bold" fill="#059669" text-anchor="middle">📸 Snap from ${dummy.name}</text><text x="180" y="145" font-family="sans-serif" font-size="14" fill="#475569" text-anchor="middle">Disappears in 15s!</text></svg>`);
              emit({ type: "dm_received", dm: { id: "d-" + Date.now(), fromId: dummy.id, fromName: dummy.name, fromGender: dummy.gender, toId: selfUser.id, toName: selfUser.name, kind: "image", mediaUrl: svgSnap, disappearSec: 15, expired: false, time: Date.now() } });
            }, 600);
          } else {
            sendBroadcast("dm_message", dm);
          }
          break;
        }
        case "screenshot_alert": {
          const dummyOwner = dummyMembers.find((d) => d.id === data.ownerId);
          const alertDm = {
            id: Math.random().toString(36).slice(2, 10),
            fromId: selfUser.id,
            fromName: selfUser.name,
            fromGender: selfUser.gender,
            toId: data.ownerId,
            toName: dummyOwner?.name || "Member",
            kind: "alert",
            text: `⚠️ ${selfUser.name} took a screenshot!`,
            time: Date.now(),
          };
          if (dummyOwner) emit({ type: "dm_received", dm: alertDm });
          else sendBroadcast("screenshot_alert", alertDm);
          break;
        }
        case "cam_request":
        case "cam_response":
        case "rtc_signal": {
          sendBroadcast("rtc_event", { ...data, fromId: selfUser.id, fromName: selfUser.name });
          break;
        }
        case "report": {
          fetch("/api/report", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ reporter: selfUser.name, targetId: data.targetId, targetName: data.targetName, text: data.text, roomId: selfUser.roomId }),
          }).catch(() => {});
          emit({ type: "error_toast", text: "🚩 Report sent to Admin Panel." });
          break;
        }
      }
    }

    activeChannel = client.channel("bharatchat:global", {
      config: { presence: { key: userId }, broadcast: { self: true } },
    });

    activeChannel
      .on("presence", { event: "sync" }, () => {
        emit({ type: "room_users", users: getRoomUsers(selfUser.roomId) });
        emit({ type: "rooms_update", rooms: getRoomCounts() });
      })
      .on("broadcast", { event: "chat_message" }, ({ payload: msg }) => {
        const arr = roomHistory.get(msg.roomId) || [];
        arr.push(msg);
        if (arr.length > 60) arr.shift();
        roomHistory.set(msg.roomId, arr);
        if (msg.roomId === selfUser.roomId) emit({ type: "new_message", message: msg });
        else if (selfUser.joinedRooms.includes(msg.roomId)) emit({ type: "room_unread", roomId: msg.roomId });
      })
      .on("broadcast", { event: "media_expired" }, ({ payload }) => {
        const arr = roomHistory.get(payload.roomId) || [];
        const t = arr.find((m) => m.id === payload.msgId);
        if (t) { t.mediaUrl = ""; t.expired = true; }
        if (payload.roomId === selfUser.roomId) emit({ type: "media_expired", msgId: payload.msgId });
      })
      .on("broadcast", { event: "react" }, ({ payload }) => {
        const arr = roomHistory.get(payload.roomId) || [];
        const t = arr.find((m) => m.id === payload.msgId);
        if (t) {
          t.reactions[payload.emoji] = (t.reactions[payload.emoji] || 0) + 1;
          if (payload.roomId === selfUser.roomId) emit({ type: "reaction_update", msgId: t.id, reactions: t.reactions });
        }
      })
      .on("broadcast", { event: "whisper" }, ({ payload: w }) => {
        if (w.fromId === selfUser.id || w.toId === selfUser.id) emit({ type: "whisper_msg", whisper: w });
      })
      .on("broadcast", { event: "dm_message" }, ({ payload: dm }) => {
        if (dm.fromId === selfUser.id || dm.toId === selfUser.id) emit({ type: "dm_received", dm });
      })
      .on("broadcast", { event: "screenshot_alert" }, ({ payload: alertDm }) => {
        if (alertDm.fromId === selfUser.id || alertDm.toId === selfUser.id) {
          emit({ type: "dm_received", dm: alertDm });
          if (alertDm.toId === selfUser.id) emit({ type: "error_toast", text: `⚠️ Snapchat Alert: ${alertDm.fromName} took a screenshot!` });
        }
      })
      .on("broadcast", { event: "rtc_event" }, ({ payload }) => {
        if (payload.toUserId !== selfUser.id) return;
        if (payload.type === "cam_request") emit({ type: "cam_request_in", fromId: payload.fromId, fromName: payload.fromName });
        else if (payload.type === "cam_response") emit({ type: "cam_response_in", accepted: payload.accepted, fromId: payload.fromId, fromName: payload.fromName });
        else if (payload.type === "rtc_signal") emit({ type: "rtc_signal", fromId: payload.fromId, signal: payload.signal });
      })
      .on("broadcast", { event: "admin_event" }, ({ payload }) => {
        if (payload.kind === "settings_update") {
          settings = payload.settings || settings;
          if (Array.isArray(payload.rooms)) rooms = payload.rooms;
          if (Array.isArray(payload.dummyMembers)) dummyMembers = payload.dummyMembers;
          emit({ type: "settings_update", settings });
          emit({ type: "rooms_update", rooms: getRoomCounts() });
        } else if (payload.kind === "announce") {
          emit({ type: "system_announce", text: payload.text });
        } else if (payload.kind === "clear_history") {
          if (payload.roomId === "all") roomHistory.clear();
          else roomHistory.delete(payload.roomId);
          emit({ type: "room_cleared", roomId: payload.roomId });
        } else if (payload.targetId === selfUser.id) {
          if (payload.kind === "mute") { mutedUntilMs = Date.now() + 10 * 60 * 1000; emit({ type: "error_toast", text: "You were muted for 10 minutes by Admin." }); }
          else if (payload.kind === "unmute") { mutedUntilMs = 0; emit({ type: "error_toast", text: "You were unmuted by Admin." }); }
          else if (payload.kind === "kick") { emit({ type: "kicked", text: "Removed by Admin." }); }
        }
      })
      .subscribe((status) => {
        if (status === "SUBSCRIBED") {
          transport.readyState = 1;
          if (transport.onopen) transport.onopen();
        } else if (status === "CLOSED" || status === "CHANNEL_ERROR") {
          transport.readyState = 3;
          if (transport.onclose) transport.onclose();
        }
      });

    return transport;
  }

  window.BharatChatRealtime = {
    createTransport,
    broadcastAdminEvent(payload) {
      if (activeChannel) activeChannel.send({ type: "broadcast", event: "admin_event", payload });
    },
    getOnlineUsers() {
      return cachedOnlineUsers;
    },
  };
})();
