(() => {
  let ws = null;
  let selfUser = null;
  let settings = {};
  let rooms = [];
  let activeRoomId = "all-india";
  let joinedRooms = [];
  const unreadRooms = new Set();
  let capturedLocation = null;
  let replyTo = null;
  let sentMsgCount = 0;
  let infeedMsgCounter = 0;
  let adminPasscode = "";
  let adminRoomsCache = [];
  let adminDummyCache = [];
  let adminAdsCache = [];
  let adminOnlineUsersCache = [];
  let adminRegUsersCache = [];
  let activeDmTarget = null;
  let activeWhisperTarget = null;
  let unreadDm = 0;
  let dmHistory = [];
  let friendsListData = [];
  let pendingRequestsData = [];
  let rtcPeer = null;
  let localStream = null;
  let camTargetId = null;

  const SAVED_EMAIL_KEY = "bharatchat_verified_email";
  const SESSION_KEY = "bharatchat_active_session";
  let intentionalLogout = false;
  let kickedByAdmin = false;
  let reconnectTimer = null;
  let activeSessionPayload = null;
  let bootstrapStatus = null;
  let lastOtpToken = "";

  const WORDS = ["Chai", "Metro", "Mango", "Samosa", "Rain", "Biryani"];
  let currentVoiceChallenge = { word: "Chai", num: 42 };

  const joinScreen = document.getElementById("joinScreen");
  const chatApp = document.getElementById("chatApp");
  const messagesStream = document.getElementById("messagesStream");
  const toastBar = document.getElementById("toastBar");
  const roomsList = document.getElementById("roomsList");
  const usersList = document.getElementById("usersList");

  function genderIcon(g) {
    if (g === "Female") return "👩";
    if (g === "Other") return "🧑";
    return "👨";
  }

  function genderClass(g) {
    if (g === "Female") return "gender-female";
    if (g === "Other") return "gender-other";
    return "gender-male";
  }

  function showToast(text) {
    toastBar.textContent = text;
    toastBar.classList.remove("hidden");
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => toastBar.classList.add("hidden"), 3500);
  }

  function calcAge(dobStr) {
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

  function captureLocationOnPermission() {
    if (capturedLocation?.status === "granted" || !navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        capturedLocation = {
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracy: pos.coords.accuracy,
          status: "granted",
          label: `${pos.coords.latitude.toFixed(4)}, ${pos.coords.longitude.toFixed(4)}`,
        };
        if (ws && ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: "update_location", location: capturedLocation }));
        }
      },
      () => {
        if (!capturedLocation) capturedLocation = { status: "denied", label: "City fallback" };
      },
      { enableHighAccuracy: false, timeout: 4000, maximumAge: 60000 }
    );
  }

  // Auth Tabs: Quick Guest / Sign Up / Login
  function switchAuthTab(mode) {
    const tabs = [
      ["guest", "tabGuestJoin", "guestJoinPane"],
      ["signup", "tabSignup", "signupPane"],
      ["login", "tabDirectLogin", "directLoginPane"],
    ];
    tabs.forEach(([key, btnId, paneId]) => {
      const btn = document.getElementById(btnId);
      const pane = document.getElementById(paneId);
      if (key === mode) {
        pane.classList.remove("hidden");
        btn.className = "primary-btn";
      } else {
        pane.classList.add("hidden");
        btn.className = "dm-trigger";
      }
    });
  }
  document.getElementById("tabGuestJoin").onclick = () => switchAuthTab("guest");
  document.getElementById("tabSignup").onclick = () => switchAuthTab("signup");
  document.getElementById("tabDirectLogin").onclick = () => switchAuthTab("login");

  // Verified Sign Up (Unique Username + Password + Email OTP)
  document.getElementById("btnSignupSendOtp").onclick = async () => {
    const email = document.getElementById("signupEmailInput").value.trim();
    const res = await fetch("/api/auth/request-otp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email }),
    }).then((r) => r.json());
    if (!res.ok) return (document.getElementById("signupHint").textContent = res.error);
    if (res.otpToken) lastOtpToken = res.otpToken;
    document.getElementById("signupHint").textContent = res.devOtp
      ? `OTP sent! (Local dev OTP: ${res.devOtp})`
      : "OTP sent to your email!";
  };

  document.getElementById("btnSignupSubmit").onclick = async () => {
    const username = document.getElementById("signupUsernameInput").value.trim();
    const password = document.getElementById("signupPasswordInput").value;
    const city = document.getElementById("signupCityInput").value.trim();
    const gender = document.getElementById("signupGenderInput").value;
    const dob = document.getElementById("signupDobInput").value;
    const termsAccepted = document.getElementById("signupTermsCheck").checked;
    const email = document.getElementById("signupEmailInput").value.trim();
    const code = document.getElementById("signupOtpInput").value.trim();

    if (!termsAccepted) {
      return (document.getElementById("signupHint").textContent = "Please agree to the Terms of Service, Privacy Policy & 18+ Rules.");
    }
    if (calcAge(dob) < 18) {
      return (document.getElementById("signupHint").textContent = "🔞 You must be 18+ years old to register.");
    }

    const res = await fetch("/api/auth/signup", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, code, otpToken: lastOtpToken, username, password, city, gender, dob, termsAccepted, location: capturedLocation }),
    }).then((r) => r.json());
    if (!res.ok) return (document.getElementById("signupHint").textContent = res.error);

    localStorage.setItem(SAVED_EMAIL_KEY, res.profile.email);
    document.getElementById("joinName").value = res.profile.username || res.profile.name || "VerifiedUser";
    document.getElementById("joinCity").value = res.profile.city || "India";
    document.getElementById("joinGender").value = res.profile.gender || "Male";
    connectAndJoin({ skipGuestGate: true });
  };

  // Password Login (Username OR Email + Password)
  document.getElementById("btnPasswordLogin").onclick = async () => {
    const identifier = document.getElementById("loginIdentifierInput").value.trim();
    const password = document.getElementById("loginPasswordInput").value;
    const res = await fetch("/api/auth/login-password", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ identifier, password }),
    }).then((r) => r.json());
    if (!res.ok) return (document.getElementById("directLoginHint").textContent = res.error);

    localStorage.setItem(SAVED_EMAIL_KEY, res.profile.email);
    document.getElementById("joinName").value = res.profile.username || res.profile.name || "VerifiedUser";
    document.getElementById("joinCity").value = res.profile.city || "India";
    document.getElementById("joinGender").value = res.profile.gender || "Male";
    connectAndJoin({ skipGuestGate: true });
  };

  document.getElementById("btnLogout").onclick = () => {
    intentionalLogout = true;
    clearTimeout(reconnectTimer);
    localStorage.removeItem(SAVED_EMAIL_KEY);
    localStorage.removeItem(SESSION_KEY);
    if (ws) try { ws.close(); } catch {}
    location.reload();
  };

  document.getElementById("btnDirectSendOtp").onclick = async () => {
    const email = document.getElementById("directEmailInput").value.trim();
    const res = await fetch("/api/auth/request-otp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email }),
    }).then((r) => r.json());
    if (!res.ok) return (document.getElementById("directLoginHint").textContent = res.error);
    if (res.otpToken) lastOtpToken = res.otpToken;
    document.getElementById("directOtpRow").classList.remove("hidden");
    document.getElementById("directLoginHint").textContent = res.devOtp
      ? `OTP sent! (Local dev OTP: ${res.devOtp})`
      : "OTP sent to your email!";
  };

  document.getElementById("btnDirectVerifyLogin").onclick = async () => {
    const email = document.getElementById("directEmailInput").value.trim();
    const code = document.getElementById("directOtpInput").value.trim();
    const res = await fetch("/api/auth/direct-login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, code, otpToken: lastOtpToken }),
    }).then((r) => r.json());
    if (!res.ok) return (document.getElementById("directLoginHint").textContent = res.error);

    localStorage.setItem(SAVED_EMAIL_KEY, res.profile.email);
    document.getElementById("joinName").value = res.profile.name || "VerifiedUser";
    document.getElementById("joinCity").value = res.profile.city || "India";
    document.getElementById("joinGender").value = res.profile.gender || "Male";
    connectAndJoin({ skipGuestGate: true });
  };

  function applyMaintenanceUI(enabled, msg) {
    const ov = document.getElementById("maintenanceOverlay");
    const txt = document.getElementById("maintenanceMsgText");
    if (!ov) return;
    if (txt && msg) txt.textContent = msg;
    if (enabled) {
      ov.classList.remove("hidden");
    } else {
      ov.classList.add("hidden");
    }
  }

  async function connectAndJoin(options = {}) {
    const hint = document.getElementById("guestJoinHint");
    if (hint) hint.textContent = "";

    const restored = options.restoreSession || null;
    const isVerifiedFlow = Boolean(options.skipGuestGate);
    const name = restored?.name || document.getElementById("joinName").value.trim() || "DesiGuest";
    const city = restored?.city || document.getElementById("joinCity").value.trim() || "India";
    const gender = restored?.gender || document.getElementById("joinGender").value;
    const roomId = restored?.roomId || document.getElementById("joinRoom").value;
    const dob = restored?.dob || document.getElementById("joinDob").value;
    const termsAccepted = isVerifiedFlow ? true : document.getElementById("rulesCheck").checked;

    if (!isVerifiedFlow) {
      if (!termsAccepted) {
        if (hint) hint.textContent = "Please confirm you are 18+ and agree to the Terms of Service & Privacy Policy.";
        return;
      }
      if (calcAge(dob) < 18) {
        if (hint) hint.textContent = "🔞 You must be 18+ years old to enter BharatChat.";
        return;
      }
      // Clear any stale verified email so Guest Join is strictly Guest!
      localStorage.removeItem(SAVED_EMAIL_KEY);
    }

    const savedEmail = isVerifiedFlow ? (restored?.savedEmail || localStorage.getItem(SAVED_EMAIL_KEY) || "") : "";
    activeSessionPayload = {
      mode: savedEmail ? "verified" : "guest",
      name,
      city,
      gender,
      roomId,
      dob,
      savedEmail,
      termsAccepted: true,
    };
    localStorage.setItem(SESSION_KEY, JSON.stringify(activeSessionPayload));

    if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
      try { ws.close(); } catch {}
    }

    if (bootstrapStatus?.mode === "vercel-supabase" && bootstrapStatus.supabaseUrl && bootstrapStatus.supabasePublishableKey && window.BharatChatRealtime) {
      ws = window.BharatChatRealtime.createTransport({
        supabaseUrl: bootstrapStatus.supabaseUrl,
        supabaseKey: bootstrapStatus.supabasePublishableKey,
        bootstrap: bootstrapStatus,
      });
    } else {
      const proto = location.protocol === "https:" ? "wss" : "ws";
      ws = new WebSocket(`${proto}://${location.host}`);
    }

    ws.onopen = () => {
      clearTimeout(reconnectTimer);
      ws.send(JSON.stringify({
        type: "join",
        name: activeSessionPayload.name,
        city: activeSessionPayload.city,
        gender: activeSessionPayload.gender,
        roomId: activeRoomId || activeSessionPayload.roomId,
        savedEmail: activeSessionPayload.savedEmail,
        dob: activeSessionPayload.dob,
        termsAccepted: true,
        location: capturedLocation,
      }));
    };
    ws.onmessage = (evt) => handleServerEvent(JSON.parse(evt.data));
    ws.onclose = () => {
      if (intentionalLogout || kickedByAdmin || !activeSessionPayload) return;
      showToast("🔄 Connection paused — reconnecting...");
      clearTimeout(reconnectTimer);
      reconnectTimer = setTimeout(() => {
        if (!intentionalLogout && !kickedByAdmin && activeSessionPayload) {
          connectAndJoin({ skipGuestGate: true, restoreSession: activeSessionPayload });
        }
      }, 1500);
    };
  }

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && activeSessionPayload && !intentionalLogout && !kickedByAdmin) {
      if (!ws || ws.readyState === WebSocket.CLOSED || ws.readyState === WebSocket.CLOSING) {
        connectAndJoin({ skipGuestGate: true, restoreSession: activeSessionPayload });
      }
    }
  });

  function handleServerEvent(data) {
    switch (data.type) {
      case "init_state": {
        selfUser = data.user;
        settings = data.settings;
        rooms = data.rooms;
        activeRoomId = selfUser.roomId;
        joinedRooms = data.joinedRooms || [activeRoomId];
        friendsListData = data.friends || [];
        pendingRequestsData = data.pendingIn || [];
        applyMaintenanceUI(Boolean(settings.maintenanceMode), settings.maintenanceMessage);
        joinScreen.classList.add("hidden");
        chatApp.classList.remove("hidden");
        updateSelfUI();
        renderAdPlacements();
        renderRooms();
        renderHistory(data.history);
        renderUsers(data.users);
        renderFriendsModal();
        break;
      }
      case "friends_sync": {
        friendsListData = data.friends || [];
        pendingRequestsData = data.pendingIn || [];
        renderFriendsModal();
        break;
      }
      case "friend_online": {
        showToast(`🟢 Your friend ${data.friend.name} is now online!`);
        break;
      }
      case "cam_request_in": {
        camTargetId = data.fromId;
        document.getElementById("camIncomingText").textContent = `📹 ${data.fromName} wants to join your Live Cam & Voice!`;
        document.getElementById("camIncomingBox").classList.remove("hidden");
        document.getElementById("camModal").classList.remove("hidden");
        break;
      }
      case "cam_response_in": {
        if (!data.accepted) {
          showToast(`${data.fromName} declined your Cam request.`);
          endCamCall();
          return;
        }
        startWebRtcCall(true);
        break;
      }
      case "rtc_signal": {
        handleRtcSignal(data.fromId, data.signal);
        break;
      }
      case "rooms_update": {
        rooms = data.rooms;
        renderRooms();
        break;
      }
      case "room_joined": {
        activeRoomId = data.roomId;
        if (Array.isArray(data.joinedRooms)) joinedRooms = data.joinedRooms;
        unreadRooms.delete(activeRoomId);
        renderRooms();
        renderHistory(data.history);
        renderUsers(data.users);
        document.getElementById("sidebarLeft").classList.remove("open");
        break;
      }
      case "joined_rooms_update": {
        joinedRooms = data.joinedRooms || joinedRooms;
        renderRooms();
        break;
      }
      case "room_unread": {
        if (data.roomId && data.roomId !== activeRoomId) {
          unreadRooms.add(data.roomId);
          renderRooms();
        }
        break;
      }
      case "room_users": {
        renderUsers(data.users);
        break;
      }
      case "self_update": {
        selfUser = data.user;
        updateSelfUI();
        break;
      }
      case "settings_update": {
        settings = data.settings;
        applyMaintenanceUI(Boolean(settings.maintenanceMode), settings.maintenanceMessage);
        updateSelfUI();
        renderAdPlacements();
        renderRooms();
        showToast("⚙️ Admin updated room settings live!");
        break;
      }
      case "maintenance_state": {
        applyMaintenanceUI(Boolean(data.maintenanceMode), data.maintenanceMessage);
        break;
      }
      case "room_cleared": {
        if (data.roomId === "all" || data.roomId === activeRoomId) {
          renderHistory([]);
          showToast("🧹 Room chat history was cleared by Admin.");
        }
        break;
      }
      case "new_message": {
        appendMessage(data.message);
        break;
      }
      case "media_expired": {
        const wrap = document.querySelector(`[data-snap-id="${data.msgId}"]`);
        if (wrap) {
          wrap.outerHTML = `<div class="snap-card expired">💨 Photo disappeared</div>`;
        }
        break;
      }
      case "whisper_msg": {
        appendWhisper(data.whisper);
        break;
      }
      case "reaction_update": {
        const el = document.querySelector(`[data-react-id="${data.msgId}"]`);
        if (el) el.textContent = formatReactions(data.reactions);
        break;
      }
      case "dm_received": {
        dmHistory.push(data.dm);
        if (document.getElementById("dmPageView").classList.contains("hidden")) {
          unreadDm += 1;
          const b = document.getElementById("dmBadge");
          b.textContent = unreadDm;
          b.classList.remove("hidden");
          const mb = document.getElementById("mobDmBadge");
          if (mb) {
            mb.textContent = unreadDm;
            mb.classList.remove("hidden");
          }
          showToast(`💬 New DM from ${data.dm.fromName}`);
        } else {
          renderDms();
        }
        break;
      }
      case "system_announce": {
        appendSystemBanner(`📢 ADMIN: ${data.text}`);
        break;
      }
      case "error_toast": {
        showToast(data.text);
        break;
      }
      case "kicked": {
        kickedByAdmin = true;
        localStorage.removeItem(SAVED_EMAIL_KEY);
        localStorage.removeItem(SESSION_KEY);
        alert(data.text);
        location.reload();
        break;
      }
    }
  }

  function updateSelfUI() {
    if (!selfUser) return;
    document.getElementById("selfAvatar").textContent = genderIcon(selfUser.gender);
    const nameEl = document.getElementById("selfName");
    nameEl.textContent = selfUser.name;
    nameEl.className = genderClass(selfUser.gender);

    const badge = document.getElementById("selfBadge");
    if (selfUser.verified) {
      badge.textContent = "✓ Verified (Friends, DMs, Cam Unlocked)";
      badge.className = "self-status verified";
      document.getElementById("btnOpenVerify").textContent = "✓ Verified Account";
    } else {
      badge.textContent = "Guest (Normal Chat & Whispers)";
      badge.className = "self-status";
    }
    document.getElementById("dmPrefSelect").value = selfUser.dmPreference || "everyone";
    const liveBtn = document.getElementById("btnGoLive");
    liveBtn.textContent = selfUser.isLive ? "🔴 Live ON" : "📹 Go Live";
    liveBtn.style.background = selfUser.isLive ? "#dc2626" : "#f97316";

    const imgAllowed = settings.allowImagesInRooms === "all" || (settings.allowImagesInRooms === "verified" && selfUser.verified);
    const voiceAllowed = settings.allowVoiceNotesInRooms === "all" || (settings.allowVoiceNotesInRooms === "verified" && selfUser.verified);
    document.getElementById("btnImageWrap").classList.toggle("locked", !imgAllowed);
    document.getElementById("btnVoiceMsg").classList.toggle("locked", !voiceAllowed);
  }

  function mountAdSlot(el, ad, fallbackRenderer) {
    if (!el) return;
    if (!ad) {
      el.classList.add("hidden");
      return;
    }
    el.classList.remove("hidden");
    if (ad.html && ad.html.trim()) {
      el.innerHTML = "";
      const iframe = document.createElement("iframe");
      iframe.sandbox = "allow-scripts allow-popups allow-top-navigation-by-user-activation allow-same-origin";
      iframe.scrolling = "no";
      iframe.style.cssText = "border:none;width:320px;height:50px;max-width:100%;overflow:hidden;display:block;background:transparent";
      iframe.srcdoc = `<!doctype html><html><body style="margin:0;padding:0;display:flex;justify-content:center;align-items:center;overflow:hidden;">${ad.html}</body></html>`;
      el.appendChild(iframe);
      return;
    }
    fallbackRenderer(el, ad);
  }

  let socialBarInjected = false;
  function renderAdPlacements() {
    if (settings.adSocialBarEnabled && settings.adSocialBarSrc && !socialBarInjected) {
      socialBarInjected = true;
      const sc = document.createElement("script");
      sc.setAttribute("data-cfasync", "false");
      sc.src = settings.adSocialBarSrc;
      document.body.appendChild(sc);
    }

    const ads = Array.isArray(settings.adPlacements) ? settings.adPlacements : [];
    const bySlot = (slot) => ads.find((a) => a.slot === slot && a.enabled);

    mountAdSlot(document.getElementById("topAdBanner"), bySlot("top"), (el, ad) => {
      el.innerHTML = `<span class="ad-tag">${escapeHtml(ad.label || "SPONSORED")}</span><span class="ad-copy">${escapeHtml(ad.copy || ad.title || "Featured Partner")}</span>${ad.link ? `<a href="${escapeHtml(ad.link)}" target="_blank" rel="noopener noreferrer" style="font-size:11px;font-weight:700;color:#0284c7">Visit ↗</a>` : ""}`;
    });

    mountAdSlot(document.getElementById("sidebarAdSlot"), bySlot("sidebar"), (el, ad) => {
      el.innerHTML = `<div><span class="ad-tag">${escapeHtml(ad.label || "PARTNER")}</span> <strong>${escapeHtml(ad.title || "")}</strong></div><div>${escapeHtml(ad.copy || "")}</div>${ad.link ? `<a href="${escapeHtml(ad.link)}" target="_blank" rel="noopener noreferrer" style="color:#0284c7;font-weight:700">Learn more ↗</a>` : ""}`;
    });

    mountAdSlot(document.getElementById("bottomAdBanner"), bySlot("bottom"), (el, ad) => {
      el.innerHTML = `<span class="ad-tag">${escapeHtml(ad.label || "AD")}</span><span>${escapeHtml(ad.copy || ad.title || "")}</span>${ad.link ? `<a href="${escapeHtml(ad.link)}" target="_blank" rel="noopener noreferrer" style="color:#0284c7;font-weight:700">Open ↗</a>` : ""}`;
    });
  }

  function renderRooms() {
    const joinedListEl = document.getElementById("joinedRoomsList");
    const joinedCountEl = document.getElementById("joinedRoomsCount");
    const stripEl = document.getElementById("activeRoomsStrip");
    if (joinedListEl) joinedListEl.innerHTML = "";
    if (stripEl) stripEl.innerHTML = "";

    const activeJoined = joinedRooms.filter((id) => rooms.some((r) => r.id === id && (!r.verifiedOnly || settings.enableVerifiedLounge)));
    if (joinedCountEl) joinedCountEl.textContent = activeJoined.length;
    const mobRoomsBadge = document.getElementById("mobRoomsBadge");
    if (mobRoomsBadge) mobRoomsBadge.textContent = activeJoined.length;

    activeJoined.forEach((rid) => {
      const r = rooms.find((rm) => rm.id === rid);
      if (!r) return;
      const hasUnread = unreadRooms.has(r.id) && r.id !== activeRoomId;

      if (joinedListEl) {
        const row = document.createElement("div");
        row.className = "joined-room-row";
        const btn = document.createElement("button");
        btn.className = `room-item ${r.id === activeRoomId ? "active" : ""}`;
        btn.innerHTML = `<span>${escapeHtml(r.name)}${hasUnread ? " 🟠" : ""}</span><span class="room-online">${r.online}</span>`;
        btn.onclick = () => {
          if (r.id === activeRoomId) return;
          ws.send(JSON.stringify({ type: "switch_room", roomId: r.id }));
        };
        row.appendChild(btn);
        if (activeJoined.length > 1) {
          const leaveBtn = document.createElement("button");
          leaveBtn.className = "leave-room-btn";
          leaveBtn.title = "Leave room";
          leaveBtn.textContent = "✕";
          leaveBtn.onclick = () => ws.send(JSON.stringify({ type: "leave_room", roomId: r.id }));
          row.appendChild(leaveBtn);
        }
        joinedListEl.appendChild(row);
      }

      if (stripEl) {
        const chip = document.createElement("button");
        chip.className = `active-room-chip ${r.id === activeRoomId ? "active" : ""}`;
        chip.innerHTML = `${hasUnread ? '<span class="unread-dot"></span>' : ""}<span>${escapeHtml(r.name)}</span>`;
        chip.onclick = () => {
          if (r.id === activeRoomId) return;
          ws.send(JSON.stringify({ type: "switch_room", roomId: r.id }));
        };
        if (activeJoined.length > 1) {
          const x = document.createElement("span");
          x.textContent = "✕";
          x.title = "Leave room";
          x.style.cssText = "margin-left:2px;font-size:10px;opacity:0.7;padding:0 2px";
          x.onclick = (ev) => {
            ev.stopPropagation();
            ws.send(JSON.stringify({ type: "leave_room", roomId: r.id }));
          };
          chip.appendChild(x);
        }
        stripEl.appendChild(chip);
      }
    });

    roomsList.innerHTML = "";
    rooms.forEach((r) => {
      if (r.verifiedOnly && !settings.enableVerifiedLounge) return;
      const isJoined = joinedRooms.includes(r.id);
      const btn = document.createElement("button");
      btn.className = `room-item ${r.id === activeRoomId ? "active" : ""}`;
      const lockIcon = r.verifiedOnly && !selfUser?.verified ? " 🔒" : "";
      const stateTag = r.id === activeRoomId ? "Active" : isJoined ? "Joined" : "+ Join";
      btn.innerHTML = `<span>${escapeHtml(r.name)}${lockIcon}</span><span class="room-online">${stateTag} · ${r.online}</span>`;
      btn.onclick = () => {
        if (r.id === activeRoomId) return;
        ws.send(JSON.stringify({ type: "switch_room", roomId: r.id }));
      };
      roomsList.appendChild(btn);

      if (r.id === activeRoomId) {
        document.getElementById("activeRoomName").textContent = r.name;
        document.getElementById("activeRoomDesc").textContent = r.desc;
      }
    });
  }

  function renderUsers(users) {
    document.getElementById("onlineCount").textContent = users.length;
    const mobOnline = document.getElementById("mobOnlineCount");
    if (mobOnline) mobOnline.textContent = users.length;
    usersList.innerHTML = "";
    users.forEach((u) => {
      const row = document.createElement("div");
      row.className = "user-row";
      const tag = u.verified ? `<span class="badge-ver">✓</span>` : `<span class="badge-guest">Guest</span>`;
      const liveTag = u.isLive ? ` <span class="live-pill">LIVE</span>` : "";
      row.innerHTML = `
        <div>
          ${genderIcon(u.gender)} <strong class="${genderClass(u.gender)}">${escapeHtml(u.name)}</strong> ${tag}${liveTag}
          <br><small style="color:#64748b">${escapeHtml(u.city)}</small>
        </div>
      `;
      if (selfUser && u.id !== selfUser.id) {
        const acts = document.createElement("div");
        acts.className = "user-actions";

        const wBtn = document.createElement("button");
        wBtn.className = "whisper-trigger";
        wBtn.textContent = "🤫";
        wBtn.title = "Send Highlighted Whisper";
        wBtn.onclick = () => openWhisperWith(u);

        const dmBtn = document.createElement("button");
        dmBtn.className = "dm-trigger";
        dmBtn.textContent = "💬";
        dmBtn.title = "Direct Message";
        dmBtn.onclick = () => openDmWith(u);

        acts.appendChild(wBtn);
        acts.appendChild(dmBtn);

        if (u.verified) {
          const fBtn = document.createElement("button");
          fBtn.className = "dm-trigger";
          fBtn.textContent = "➕";
          fBtn.title = "Add Friend";
          fBtn.onclick = () => ws.send(JSON.stringify({ type: "friend_request", toUserId: u.id }));
          acts.appendChild(fBtn);
        }

        if (u.isLive) {
          const cBtn = document.createElement("button");
          cBtn.className = "whisper-trigger";
          cBtn.textContent = "📹";
          cBtn.title = "Request Live Cam Call";
          cBtn.onclick = () => {
            camTargetId = u.id;
            ws.send(JSON.stringify({ type: "cam_request", toUserId: u.id }));
          };
          acts.appendChild(cBtn);
        }

        row.appendChild(acts);
      }
      usersList.appendChild(row);
    });
  }

  function closeDrawers() {
    document.getElementById("sidebarLeft").classList.remove("open");
    document.getElementById("sidebarRight").classList.remove("open");
    const dmOpen = !document.getElementById("dmPageView")?.classList.contains("hidden");
    setMobileNavActive(dmOpen ? "dms" : "chat");
  }

  function isMediaAllowed(kind) {
    const rule = kind === "image" ? settings.allowImagesInRooms : settings.allowVoiceNotesInRooms;
    return rule === "all" || (rule === "verified" && selfUser?.verified);
  }

  function renderHistory(list) {
    messagesStream.innerHTML = "";
    if (!list.length) {
      const rm = rooms.find((r) => r.id === activeRoomId);
      const empty = document.createElement("div");
      empty.className = "empty-room-card";
      empty.id = "emptyRoomCard";
      empty.innerHTML = `<strong>Welcome to ${escapeHtml(rm?.name || "this room")}!</strong><span>Say hi below or tap 👥 to whisper a member.</span>`;
      messagesStream.appendChild(empty);
      return;
    }
    list.forEach((m, idx) => {
      appendMessage(m, false);
      if ((idx + 1) % 15 === 0) appendSponsoredCard();
    });
    messagesStream.scrollTop = messagesStream.scrollHeight;
  }

  function appendSystemBanner(text) {
    const div = document.createElement("div");
    div.className = "system-msg";
    div.textContent = text;
    messagesStream.appendChild(div);
    messagesStream.scrollTop = messagesStream.scrollHeight;
  }

  function appendSponsoredCard() {
    const card = document.createElement("div");
    card.className = "sponsored-card";
    card.innerHTML = `<span><span class="ad-tag">SPONSORED</span> Native In-Feed Ad Slot (Clean Placement)</span><small>Learn more ↗</small>`;
    messagesStream.appendChild(card);
  }

  function appendWhisper(w) {
    const card = document.createElement("div");
    card.className = "whisper-card";
    const isSender = selfUser && w.fromId === selfUser.id;
    const title = isSender ? `🤫 You whispered to ${w.toName}` : `🤫 WHISPER from ${w.fromName}`;
    card.innerHTML = `
      <div class="whisper-head">
        <span>${escapeHtml(title)}</span>
        <span>Private Highlight</span>
      </div>
      <div class="whisper-text">${escapeHtml(w.text)}</div>
    `;
    messagesStream.appendChild(card);
    messagesStream.scrollTop = messagesStream.scrollHeight;
  }

  function formatReactions(r) {
    return Object.entries(r || {}).map(([k, v]) => `${k} ${v}`).join(" ");
  }

  function appendMessage(m, scroll = true) {
    if (m.kind === "system") return appendSystemBanner(m.text);
    const empty = document.getElementById("emptyRoomCard");
    if (empty) empty.remove();

    const row = document.createElement("div");
    const isMine = selfUser && m.userId === selfUser.id;
    row.className = `msg-row ${isMine ? "mine" : ""}`;

    const badge = m.verified ? `<span class="badge-ver">✓ Verified</span>` : `<span class="badge-guest">Guest</span>`;
    let mediaHtml = "";
    if (m.kind === "image") {
      if (m.expired) {
        mediaHtml = `<div class="snap-card expired" data-snap-id="${m.id}">💨 Photo disappeared</div>`;
      } else if (m.disappearSec > 0 && m.mediaUrl) {
        // Public rooms & Lounge: preview is OPEN by default with a live countdown badge!
        mediaHtml = `
          <div class="room-snap-wrap" data-snap-id="${m.id}">
            <img src="${m.mediaUrl}" alt="disappearing" class="msg-img" />
            <span class="room-snap-timer" data-room-timer="${m.id}">⏱️ ${m.disappearSec}s</span>
          </div>`;
      } else if (m.mediaUrl) {
        mediaHtml = `<img src="${m.mediaUrl}" alt="shared" class="msg-img" />`;
      }
    } else if (m.kind === "gif" && m.mediaUrl) {
      mediaHtml = `<img src="${m.mediaUrl}" alt="gif" class="msg-img" />`;
    } else if (m.kind === "voice" && m.mediaUrl) {
      mediaHtml = `<audio controls src="${m.mediaUrl}" class="msg-audio"></audio>`;
    }

    const replyHtml = m.replyTo
      ? `<div style="font-size:11px;color:#0284c7;border-left:2px solid #0284c7;padding-left:6px;margin-bottom:2px">↩ ${escapeHtml(m.replyTo)}</div>`
      : "";

    row.innerHTML = `
      <span class="msg-avatar">${genderIcon(m.gender)}</span>
      <div class="msg-bubble">
        <div class="msg-meta">
          <strong class="${genderClass(m.gender)}">${escapeHtml(m.name)}</strong>
          ${badge}
          <span style="color:#64748b">${escapeHtml(m.city)}</span>
        </div>
        ${replyHtml}
        ${m.text ? `<div class="msg-text">${escapeHtml(m.text)}</div>` : ""}
        ${mediaHtml}
        <div class="msg-actions">
          <button class="msg-act-btn" data-react="❤️">❤️</button>
          <button class="msg-act-btn" data-react="😂">😂</button>
          <button class="msg-act-btn" data-reply="1">Reply</button>
          ${!isMine ? `<button class="msg-act-btn" data-report="1">🚩</button>` : ""}
          <span data-react-id="${m.id}" style="color:#d97706;font-size:11px">${formatReactions(m.reactions)}</span>
        </div>
      </div>
    `;

    row.querySelectorAll("[data-react]").forEach((b) => {
      b.onclick = () => ws.send(JSON.stringify({ type: "react", msgId: m.id, emoji: b.dataset.react }));
    });
    const rBtn = row.querySelector("[data-reply]");
    if (rBtn) {
      rBtn.onclick = () => {
        replyTo = `${m.name}: ${(m.text || "[media]").slice(0, 35)}`;
        document.getElementById("replyText").textContent = `Replying to ${replyTo}`;
        document.getElementById("replyBar").classList.remove("hidden");
      };
    }
    const repBtn = row.querySelector("[data-report]");
    if (repBtn) {
      repBtn.onclick = () => {
        ws.send(JSON.stringify({ type: "report", targetId: m.userId, targetName: m.name, text: m.text }));
      };
    }
    if (m.kind === "image" && m.disappearSec > 0 && !m.expired) {
      let rem = m.disappearSec;
      const tEl = row.querySelector(`[data-room-timer="${m.id}"]`);
      const iv = setInterval(() => {
        rem -= 1;
        if (rem <= 0 || !tEl || !document.body.contains(tEl)) {
          clearInterval(iv);
        } else {
          tEl.textContent = `⏱️ ${rem}s`;
        }
      }, 1000);
    }

    messagesStream.appendChild(row);

    infeedMsgCounter += 1;
    const infeedAd = (settings.adPlacements || []).find((a) => a.slot === "infeed" && a.enabled);
    const freq = Math.max(4, Number(settings.adPopupEveryNMessages || 12));
    if (infeedAd && infeedMsgCounter % freq === 0) {
      const adEl = document.createElement("div");
      adEl.className = "infeed-ad-card";
      adEl.innerHTML = `<span class="ad-tag">${escapeHtml(infeedAd.label || "SPONSORED")}</span><span style="flex:1">${escapeHtml(infeedAd.copy || infeedAd.title || "")}</span>${infeedAd.link ? `<a href="${escapeHtml(infeedAd.link)}" target="_blank" rel="noopener noreferrer" style="color:#0284c7;font-weight:700">Open ↗</a>` : ""}`;
      messagesStream.appendChild(adEl);
    }

    if (scroll) messagesStream.scrollTop = messagesStream.scrollHeight;
  }

  function maybeTriggerAdPopup() {
    sentMsgCount += 1;
    if (sentMsgCount % 15 === 0) appendSponsoredCard();

    const n = Number(settings.adPopupEveryNMessages || 12);
    if (!settings.adPopupEnabled || sentMsgCount % n !== 0) return;

    document.getElementById("adFreqDisplay").textContent = n;
    const modal = document.getElementById("adPopupModal");
    const closeBtn = document.getElementById("btnCloseAdPopup");
    let left = 3;
    closeBtn.disabled = true;
    closeBtn.textContent = `Close Ad (${left}s)`;
    modal.classList.remove("hidden");

    const iv = setInterval(() => {
      left -= 1;
      if (left <= 0) {
        clearInterval(iv);
        closeBtn.disabled = false;
        closeBtn.textContent = "Close Ad ✖";
      } else {
        closeBtn.textContent = `Close Ad (${left}s)`;
      }
    }, 1000);
  }

  // Send Text Message
  document.getElementById("composerForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const inp = document.getElementById("msgInput");
    const text = inp.value.trim();
    if (!text || !ws) return;

    ws.send(JSON.stringify({ type: "chat_message", kind: "text", text, replyTo }));
    inp.value = "";
    replyTo = null;
    document.getElementById("replyBar").classList.add("hidden");
    maybeTriggerAdPopup();
  });

  document.getElementById("btnCancelReply").onclick = () => {
    replyTo = null;
    document.getElementById("replyBar").classList.add("hidden");
  };

  // Image Upload (intercept if locked before opening OS file picker)
  document.getElementById("btnImageWrap").addEventListener("click", (e) => {
    if (!isMediaAllowed("image")) {
      e.preventDefault();
      showToast("🔒 Verify your Email in 15s to send Photos in rooms!");
      return;
    }
    captureLocationOnPermission();
  });

  document.getElementById("imageInput").addEventListener("change", (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const disappearSec = Number(document.getElementById("photoTimerSelect").value || 0);
    const reader = new FileReader();
    reader.onload = () => ws.send(JSON.stringify({ type: "chat_message", kind: "image", mediaUrl: reader.result, disappearSec }));
    reader.readAsDataURL(file);
    e.target.value = "";
  });

  // Voice Note (intercept if locked)
  let roomRecorder = null;
  document.getElementById("btnVoiceMsg").addEventListener("click", async () => {
    if (!isMediaAllowed("voice")) {
      showToast("🔒 Verify your Email in 15s to send Voice Notes!");
      return;
    }
    captureLocationOnPermission();
    const btn = document.getElementById("btnVoiceMsg");
    if (roomRecorder && roomRecorder.state === "recording") {
      roomRecorder.stop();
      btn.classList.remove("recording");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const chunks = [];
      roomRecorder = new MediaRecorder(stream);
      roomRecorder.ondataavailable = (ev) => chunks.push(ev.data);
      roomRecorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunks, { type: "audio/webm" });
        const reader = new FileReader();
        reader.onload = () => ws.send(JSON.stringify({ type: "chat_message", kind: "voice", mediaUrl: reader.result }));
        reader.readAsDataURL(blob);
      };
      roomRecorder.start();
      btn.classList.add("recording");
      setTimeout(() => {
        if (roomRecorder && roomRecorder.state === "recording") {
          roomRecorder.stop();
          btn.classList.remove("recording");
        }
      }, 6000);
    } catch {
      showToast("Microphone permission needed for voice notes.");
    }
  });

  // Whisper
  function openWhisperWith(u) {
    activeWhisperTarget = u;
    document.getElementById("whisperTitle").textContent = `🤫 Whisper to ${u.name}`;
    document.getElementById("whisperModal").classList.remove("hidden");
    document.getElementById("whisperInput").focus();
  }
  document.getElementById("btnCloseWhisper").onclick = () => document.getElementById("whisperModal").classList.add("hidden");
  document.getElementById("whisperForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const inp = document.getElementById("whisperInput");
    const text = inp.value.trim();
    if (!text || !activeWhisperTarget) return;
    ws.send(JSON.stringify({ type: "whisper", toUserId: activeWhisperTarget.id, toName: activeWhisperTarget.name, text }));
    inp.value = "";
    document.getElementById("whisperModal").classList.add("hidden");
  });

  // Personal 1-on-1 DMs (Full Dedicated Page View)
  function showDmPage() {
    closeDrawers();
    unreadDm = 0;
    document.getElementById("dmBadge").classList.add("hidden");
    const mb = document.getElementById("mobDmBadge");
    if (mb) mb.classList.add("hidden");
    document.getElementById("roomChatView").classList.add("hidden");
    document.getElementById("dmPageView").classList.remove("hidden");
    setMobileNavActive("dms");
    renderDms();
  }

  function closeDmPage() {
    document.getElementById("dmPageView").classList.add("hidden");
    document.getElementById("roomChatView").classList.remove("hidden");
    setMobileNavActive("chat");
  }

  function openDmWith(u) {
    if (settings.requireVerifiedForDM && !selfUser?.verified) {
      showToast("🔒 Only Verified users (Email + Voice) can send Personal DMs!");
      return;
    }
    activeDmTarget = u;
    document.getElementById("dmTitle").textContent = `💬 ${u.name}`;
    document.getElementById("dmSubtitle").textContent = "Private 1-on-1 Chat";
    const camBtn = document.getElementById("btnDmCam");
    if (camBtn) {
      camBtn.classList.remove("hidden");
      camBtn.onclick = () => {
        captureLocationOnPermission();
        camTargetId = u.id;
        ws.send(JSON.stringify({ type: "cam_request", toUserId: u.id }));
      };
    }
    showDmPage();
  }

  function renderDmThreadsBar() {
    const bar = document.getElementById("dmThreadsBar");
    if (!bar) return;
    bar.innerHTML = "";
    const peers = new Map();
    if (activeDmTarget) peers.set(activeDmTarget.id, activeDmTarget.name);
    dmHistory.forEach((d) => {
      const peerId = selfUser && d.fromId === selfUser.id ? d.toId : d.fromId;
      const peerName = selfUser && d.fromId === selfUser.id ? d.toName : d.fromName;
      if (peerId && peerName && (!selfUser || peerId !== selfUser.id)) peers.set(peerId, peerName);
    });
    if (peers.size === 0) {
      bar.innerHTML = `<small style="color:#64748b;font-size:11px">Select any member from 👥 Members to start a 1-on-1 chat</small>`;
      return;
    }
    peers.forEach((name, id) => {
      const chip = document.createElement("button");
      chip.type = "button";
      chip.className = `active-room-chip ${activeDmTarget?.id === id ? "active" : ""}`;
      chip.textContent = `💬 ${name}`;
      chip.onclick = () => openDmWith({ id, name });
      bar.appendChild(chip);
    });
  }

  function renderDms() {
    renderDmThreadsBar();
    const box = document.getElementById("dmMessages");
    box.innerHTML = "";
    const filtered = dmHistory.filter((d) => !activeDmTarget || d.fromId === activeDmTarget.id || d.toId === activeDmTarget.id);
    if (filtered.length === 0) {
      box.innerHTML = `<div class="empty-room-card"><strong>💬 Start a 1-on-1 Chat</strong><span>Send a text, GIF, or Snapchat-style disappearing photo!</span></div>`;
      return;
    }
    filtered.forEach((d) => {
      const div = document.createElement("div");
      const isMine = selfUser && d.fromId === selfUser.id;
      div.className = `msg-row ${isMine ? "mine" : ""}`;
      const bubble = document.createElement("div");
      bubble.className = "msg-bubble";
      if (d.kind === "alert") {
        div.style.cssText = "background:#fef3c7;border:1px solid #f59e0b;color:#b45309;padding:6px 10px;border-radius:10px;font-weight:800;font-size:12px";
        div.textContent = d.text;
      } else if (d.kind === "image") {
        bubble.innerHTML = `<div class="msg-meta"><strong class="${genderClass(d.fromGender)}">${escapeHtml(d.fromName)}</strong></div>`;
        if (d.expired) {
          const sp = document.createElement("span");
          sp.className = "snap-card expired";
          sp.textContent = "💨 Photo disappeared";
          bubble.appendChild(sp);
        } else if (d.disappearSec > 0 && d.mediaUrl) {
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = "snap-card";
          btn.textContent = `🔥 View Photo (⏱️ ${d.disappearSec}s)`;
          btn.onclick = () => openSnapViewer(d, true);
          bubble.appendChild(btn);
        } else if (d.mediaUrl) {
          const img = document.createElement("img");
          img.src = d.mediaUrl;
          img.className = "msg-img";
          bubble.appendChild(img);
        }
        div.appendChild(bubble);
      } else if (d.kind === "gif" && d.mediaUrl) {
        bubble.innerHTML = `<div class="msg-meta"><strong class="${genderClass(d.fromGender)}">${escapeHtml(d.fromName)}</strong></div>`;
        const img = document.createElement("img");
        img.src = d.mediaUrl;
        img.className = "msg-img";
        bubble.appendChild(img);
        div.appendChild(bubble);
      } else {
        bubble.innerHTML = `<div class="msg-meta"><strong class="${genderClass(d.fromGender)}">${escapeHtml(d.fromName)}</strong></div><div class="msg-text">${escapeHtml(d.text)}</div>`;
        div.appendChild(bubble);
      }
      box.appendChild(div);
    });
    box.scrollTop = box.scrollHeight;
  }

  document.getElementById("dmImageInput").addEventListener("change", (e) => {
    const file = e.target.files?.[0];
    if (!file || !activeDmTarget) return;
    captureLocationOnPermission();
    const disappearSec = Number(document.getElementById("dmTimerSelect").value || 15);
    const reader = new FileReader();
    reader.onload = () => {
      ws.send(JSON.stringify({ type: "dm_message", toUserId: activeDmTarget.id, kind: "image", mediaUrl: reader.result, disappearSec }));
    };
    reader.readAsDataURL(file);
    e.target.value = "";
  });

  // Disappearing Photo Privacy Viewer + Screenshot Deterrence
  let snapInterval = null;
  let activeSnap = null;

  function openSnapViewer(item, isDm) {
    activeSnap = { item, isDm };
    const modal = document.getElementById("snapViewerModal");
    const img = document.getElementById("snapViewerImg");
    const wm = document.getElementById("snapWatermark");
    const cd = document.getElementById("snapCountdown");
    const shield = document.getElementById("snapBlurShield");

    img.src = item.mediaUrl;
    wm.textContent = `${selfUser?.name || "Viewer"} • PROTECTED • ${new Date().toLocaleTimeString()}`;
    shield.classList.add("hidden");
    const snapToast = document.getElementById("snapAlertToast");
    if (snapToast) snapToast.classList.add("hidden");

    let left = item.disappearSec || 15;
    cd.textContent = `${left}s`;
    modal.classList.remove("hidden");

    clearInterval(snapInterval);
    snapInterval = setInterval(() => {
      left -= 1;
      if (left <= 0) {
        closeSnapViewer(true);
      } else {
        cd.textContent = `${left}s`;
      }
    }, 1000);
  }

  function closeSnapViewer(expired) {
    clearInterval(snapInterval);
    document.getElementById("snapViewerModal").classList.add("hidden");
    document.getElementById("snapViewerImg").src = "";
    if (activeSnap && expired) {
      const { item, isDm } = activeSnap;
      item.mediaUrl = "";
      item.expired = true;
      if (isDm) {
        renderDms();
      } else {
        ws.send(JSON.stringify({ type: "expire_media", msgId: item.id }));
      }
    }
    activeSnap = null;
  }

  document.getElementById("btnCloseSnap").onclick = () => closeSnapViewer(true);
  document.getElementById("snapViewerBox").addEventListener("contextmenu", (e) => e.preventDefault());
  document.getElementById("snapViewerImg").addEventListener("dragstart", (e) => e.preventDefault());

  window.addEventListener("blur", () => {
    if (activeSnap) document.getElementById("snapBlurShield").classList.remove("hidden");
  });
  window.addEventListener("focus", () => {
    if (activeSnap) document.getElementById("snapBlurShield").classList.add("hidden");
  });
  function triggerScreenshotAlert() {
    if (!activeSnap) return;
    document.getElementById("snapBlurShield").classList.remove("hidden");
    const ownerId = activeSnap.isDm ? activeSnap.item.fromId : activeSnap.item.userId;
    if (ws && ownerId) ws.send(JSON.stringify({ type: "screenshot_alert", ownerId, isDm: activeSnap.isDm }));
    const snapToast = document.getElementById("snapAlertToast");
    if (snapToast) {
      snapToast.textContent = "⚠️ Screenshot attempt blocked & sender notified in chat!";
      snapToast.classList.remove("hidden");
    }
    showToast("⚠️ Screenshot attempt blocked & sender notified in chat!");
  }

  document.getElementById("btnSimScreenshot").onclick = triggerScreenshotAlert;

  window.addEventListener("keydown", (e) => {
    if (!activeSnap) return;
    if (e.key === "PrintScreen" || ((e.metaKey || e.ctrlKey) && (e.key.toLowerCase() === "s" || e.key === "3" || e.key === "4"))) {
      triggerScreenshotAlert();
    }
  });

  document.getElementById("btnOpenDms").onclick = () => showDmPage();
  document.getElementById("btnBackFromDm").onclick = () => closeDmPage();

  // Curated Animated Reaction GIFs (works offline & online with zero broken URLs)
  const GIF_CATALOG = [
    { tag: "hi hello wave namaste", label: "Namaste / Hi 👋", bg: "#059669", emoji: "👋", text: "NAMASTE!" },
    { tag: "lol haha laugh funny", label: "LOL 😂", bg: "#f59e0b", emoji: "😂", text: "HAHAHA!" },
    { tag: "love heart dil", label: "Dil ❤️", bg: "#e11d48", emoji: "❤️", text: "SO SWEET!" },
    { tag: "chai tea break", label: "Chai ☕", bg: "#b45309", emoji: "☕", text: "CHAI TIME!" },
    { tag: "dance party vibe", label: "Vibe 🕺", bg: "#7c3aed", emoji: "🕺", text: "FULL VIBE!" },
    { tag: "bro swag cool", label: "Swag 😎", bg: "#0284c7", emoji: "😎", text: "BHAI OP!" },
    { tag: "fire lit amazing", label: "Fire 🔥", bg: "#ea580c", emoji: "🔥", text: "LIT HAI!" },
    { tag: "sorry sad please", label: "Sorry 🥺", bg: "#475569", emoji: "🥺", text: "MAF KARO!" },
    { tag: "bye goodnight gn", label: "Good Night 🌙", bg: "#1e293b", emoji: "🌙", text: "SHUBH RATRI!" },
  ];
  function makeAnimatedGifSvg(g) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="220" height="120" viewBox="0 0 220 120"><rect width="220" height="120" rx="14" fill="${g.bg}"/><text x="110" y="56" font-size="38" text-anchor="middle"><animate attributeName="y" values="56;46;56" dur="0.9s" repeatCount="indefinite"/>${g.emoji}</text><text x="110" y="96" font-family="sans-serif" font-size="18" font-weight="900" fill="#ffffff" text-anchor="middle">${g.text}</text></svg>`;
    return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
  }
  let gifTargetMode = "room";
  function renderGifGrid(filter = "") {
    const grid = document.getElementById("gifGrid");
    if (!grid) return;
    const q = filter.trim().toLowerCase();
    const list = GIF_CATALOG.filter((g) => !q || g.tag.includes(q) || g.label.toLowerCase().includes(q));
    grid.innerHTML = "";
    list.forEach((g) => {
      const url = makeAnimatedGifSvg(g);
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "gif-item";
      btn.innerHTML = `<img src="${url}" alt="${escapeHtml(g.label)}" /><span>${escapeHtml(g.label)}</span>`;
      btn.onclick = () => {
        document.getElementById("gifPickerModal").classList.add("hidden");
        if (gifTargetMode === "dm") {
          if (!activeDmTarget) return showToast("Select a member first to send a DM GIF.");
          ws.send(JSON.stringify({ type: "dm_message", toUserId: activeDmTarget.id, kind: "gif", mediaUrl: url }));
        } else {
          ws.send(JSON.stringify({ type: "chat_message", kind: "gif", mediaUrl: url }));
        }
      };
      grid.appendChild(btn);
    });
  }
  document.getElementById("btnRoomGif").onclick = () => {
    gifTargetMode = "room";
    renderGifGrid("");
    document.getElementById("gifSearchInput").value = "";
    document.getElementById("gifPickerModal").classList.remove("hidden");
  };
  document.getElementById("btnDmGif").onclick = () => {
    gifTargetMode = "dm";
    renderGifGrid("");
    document.getElementById("gifSearchInput").value = "";
    document.getElementById("gifPickerModal").classList.remove("hidden");
  };
  document.getElementById("btnCloseGif").onclick = () => document.getElementById("gifPickerModal").classList.add("hidden");
  document.getElementById("gifSearchInput").addEventListener("input", (e) => renderGifGrid(e.target.value));
  document.getElementById("dmForm").addEventListener("submit", (e) => {
    e.preventDefault();
    if (!activeDmTarget) return showToast("Select a member from the right list to DM.");
    const inp = document.getElementById("dmInput");
    const text = inp.value.trim();
    if (!text) return;
    ws.send(JSON.stringify({ type: "dm_message", toUserId: activeDmTarget.id, text }));
    inp.value = "";
  });

  // Verification Modal
  document.getElementById("btnOpenVerify").onclick = () => {
    closeDrawers();
    currentVoiceChallenge = {
      word: WORDS[Math.floor(Math.random() * WORDS.length)],
      num: Math.floor(10 + Math.random() * 89),
    };
    document.getElementById("voicePhraseText").textContent = `"Hey I am ${selfUser?.name || "User"}, ${currentVoiceChallenge.word} ${currentVoiceChallenge.num}"`;
    document.getElementById("verifyModal").classList.remove("hidden");
  };
  document.getElementById("btnCloseVerify").onclick = () => document.getElementById("verifyModal").classList.add("hidden");

  document.getElementById("btnSendOtp").onclick = async () => {
    const email = document.getElementById("verifyEmailInput").value.trim();
    const res = await fetch("/api/auth/request-otp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email }),
    }).then((r) => r.json());
    if (!res.ok) return (document.getElementById("otpHint").textContent = res.error);
    if (res.otpToken) lastOtpToken = res.otpToken;
    document.getElementById("otpRow").classList.remove("hidden");
    document.getElementById("otpHint").textContent = `OTP sent! (Local dev OTP: ${res.devOtp})`;
  };

  document.getElementById("btnCheckOtp").onclick = async () => {
    const email = document.getElementById("verifyEmailInput").value.trim();
    const code = document.getElementById("verifyOtpInput").value.trim();
    const res = await fetch("/api/auth/verify-otp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, code, otpToken: lastOtpToken, userId: selfUser.id, name: selfUser.name, gender: selfUser.gender, city: selfUser.city }),
    }).then((r) => r.json());
    if (!res.ok) return (document.getElementById("otpHint").textContent = res.error);
    localStorage.setItem(SAVED_EMAIL_KEY, email.toLowerCase());
    const tag = document.getElementById("emailStatusTag");
    tag.textContent = "Verified ✓";
    tag.className = "pill-done";
    document.getElementById("otpHint").textContent = "Email verified! Friends, DMs & Live Cam unlocked.";
  };

  // DM Privacy Preference & Go Live
  document.getElementById("dmPrefSelect").addEventListener("change", (e) => {
    if (!ws) return;
    ws.send(JSON.stringify({ type: "set_dm_pref", dmPreference: e.target.value }));
  });

  document.getElementById("btnGoLive").onclick = () => {
    if (!ws || !selfUser) return;
    ws.send(JSON.stringify({ type: "toggle_live", isLive: !selfUser.isLive }));
  };

  // Friends & Requests Modal
  function renderFriendsModal() {
    const reqBadge = document.getElementById("friendReqBadge");
    if (pendingRequestsData.length > 0) {
      reqBadge.textContent = pendingRequestsData.length;
      reqBadge.classList.remove("hidden");
    } else {
      reqBadge.classList.add("hidden");
    }

    document.getElementById("reqCount").textContent = pendingRequestsData.length;
    const reqList = document.getElementById("friendRequestsList");
    reqList.innerHTML = pendingRequestsData.length ? "" : "<small style='color:#64748b'>No pending requests.</small>";
    pendingRequestsData.forEach((req) => {
      const div = document.createElement("div");
      div.className = "report-item";
      div.innerHTML = `<div>${genderIcon(req.fromGender)} <strong class="${genderClass(req.fromGender)}">${escapeHtml(req.fromName)}</strong> wants to add you as a Friend</div>`;
      const row = document.createElement("div");
      row.className = "inline-row";
      const acc = document.createElement("button");
      acc.className = "small-btn";
      acc.textContent = "Accept ✓";
      acc.onclick = () => ws.send(JSON.stringify({ type: "friend_respond", fromEmail: req.fromEmail, accept: true }));
      const dec = document.createElement("button");
      dec.className = "small-btn";
      dec.style.background = "#dc2626";
      dec.textContent = "Decline";
      dec.onclick = () => ws.send(JSON.stringify({ type: "friend_respond", fromEmail: req.fromEmail, accept: false }));
      row.appendChild(acc);
      row.appendChild(dec);
      div.appendChild(row);
      reqList.appendChild(div);
    });

    document.getElementById("friendsCount").textContent = friendsListData.length;
    const fList = document.getElementById("friendsList");
    fList.innerHTML = friendsListData.length ? "" : "<small style='color:#64748b'>No friends added yet. Verify email & click ➕ on any verified user!</small>";
    friendsListData.forEach((f) => {
      const div = document.createElement("div");
      div.className = "inline-row";
      const statusDot = f.online ? "🟢 Online" : "⚫ Offline";
      div.innerHTML = `<span style="flex:1;font-size:12px">${genderIcon(f.gender)} <strong class="${genderClass(f.gender)}">${escapeHtml(f.name)}</strong> <small>(${statusDot})</small></span>`;
      if (f.online && f.userId) {
        const dmBtn = document.createElement("button");
        dmBtn.className = "small-btn";
        dmBtn.textContent = "💬 DM";
        dmBtn.onclick = () => {
          document.getElementById("friendsModal").classList.add("hidden");
          openDmWith({ id: f.userId, name: f.name });
        };
        div.appendChild(dmBtn);
      }
      fList.appendChild(div);
    });
  }

  document.getElementById("btnOpenFriends").onclick = () => {
    closeDrawers();
    renderFriendsModal();
    document.getElementById("friendsModal").classList.remove("hidden");
  };
  document.getElementById("btnCloseFriends").onclick = () => document.getElementById("friendsModal").classList.add("hidden");

  // WebRTC 1-on-1 Live Cam & Voice Call
  async function startWebRtcCall(isCaller) {
    document.getElementById("camIncomingBox").classList.add("hidden");
    document.getElementById("camModal").classList.remove("hidden");
    try {
      localStream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
      document.getElementById("localVideo").srcObject = localStream;

      rtcPeer = new RTCPeerConnection({ iceServers: [{ urls: "stun:stun.l.google.com:19302" }] });
      localStream.getTracks().forEach((t) => rtcPeer.addTrack(t, localStream));

      rtcPeer.ontrack = (ev) => {
        document.getElementById("remoteVideo").srcObject = ev.streams[0];
      };
      rtcPeer.onicecandidate = (ev) => {
        if (ev.candidate && camTargetId) {
          ws.send(JSON.stringify({ type: "rtc_signal", toUserId: camTargetId, signal: { candidate: ev.candidate } }));
        }
      };

      if (isCaller) {
        const offer = await rtcPeer.createOffer();
        await rtcPeer.setLocalDescription(offer);
        ws.send(JSON.stringify({ type: "rtc_signal", toUserId: camTargetId, signal: { sdp: offer } }));
      }
    } catch {
      showToast("Camera/Microphone permission needed for Live Cam calls.");
      endCamCall();
    }
  }

  async function handleRtcSignal(fromId, signal) {
    camTargetId = fromId;
    if (!rtcPeer) await startWebRtcCall(false);
    if (signal.sdp) {
      await rtcPeer.setRemoteDescription(new RTCSessionDescription(signal.sdp));
      if (signal.sdp.type === "offer") {
        const answer = await rtcPeer.createAnswer();
        await rtcPeer.setLocalDescription(answer);
        ws.send(JSON.stringify({ type: "rtc_signal", toUserId: camTargetId, signal: { sdp: answer } }));
      }
    } else if (signal.candidate) {
      await rtcPeer.addIceCandidate(new RTCIceCandidate(signal.candidate));
    }
  }

  function endCamCall() {
    if (rtcPeer) {
      rtcPeer.close();
      rtcPeer = null;
    }
    if (localStream) {
      localStream.getTracks().forEach((t) => t.stop());
      localStream = null;
    }
    document.getElementById("localVideo").srcObject = null;
    document.getElementById("remoteVideo").srcObject = null;
    document.getElementById("camModal").classList.add("hidden");
  }

  document.getElementById("btnAcceptCam").onclick = () => {
    ws.send(JSON.stringify({ type: "cam_response", toUserId: camTargetId, accepted: true }));
    startWebRtcCall(false);
  };
  document.getElementById("btnDeclineCam").onclick = () => {
    ws.send(JSON.stringify({ type: "cam_response", toUserId: camTargetId, accepted: false }));
    document.getElementById("camModal").classList.add("hidden");
  };
  document.getElementById("btnEndCam").onclick = endCamCall;

  document.getElementById("btnRecordVoice").onclick = async () => {
    const hint = document.getElementById("voiceHint");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const actx = new (window.AudioContext || window.webkitAudioContext)();
      const src = actx.createMediaStreamSource(stream);
      const analyser = actx.createAnalyser();
      analyser.fftSize = 2048;
      src.connect(analyser);

      const samples = [];
      let speechText = "";
      const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
      let rec = null;
      if (SpeechRec) {
        rec = new SpeechRec();
        rec.lang = "en-IN";
        rec.onresult = (ev) => (speechText = ev.results[0]?.[0]?.transcript || "");
        try { rec.start(); } catch {}
      }

      hint.textContent = "🎙️ Recording for 3.5 seconds... Speak clearly!";
      const buf = new Float32Array(analyser.fftSize);
      const iv = setInterval(() => {
        analyser.getFloatTimeDomainData(buf);
        const f0 = estimatePitch(buf, actx.sampleRate);
        if (f0 > 70 && f0 < 320) samples.push(f0);
      }, 100);

      setTimeout(async () => {
        clearInterval(iv);
        if (rec) try { rec.stop(); } catch {}
        stream.getTracks().forEach((t) => t.stop());
        actx.close().catch(() => {});

        const avgPitch = samples.length ? samples.reduce((a, b) => a + b, 0) / samples.length : 0;
        const phraseMatched =
          !SpeechRec ||
          speechText.toLowerCase().includes((selfUser?.name || "").toLowerCase()) ||
          speechText.toLowerCase().includes(currentVoiceChallenge.word.toLowerCase());

        const res = await fetch("/api/auth/verify-voice", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            userId: selfUser.id,
            claimedGender: selfUser.gender,
            avgPitchHz: avgPitch,
            phraseMatched,
            durationMs: 3500,
          }),
        }).then((r) => r.json());

        if (!res.ok) return (hint.textContent = res.error);
        const tag = document.getElementById("voiceStatusTag");
        tag.textContent = "Verified ✓";
        tag.className = "pill-done";
        hint.textContent = `Voice verified (avg pitch ~${Math.round(avgPitch)} Hz)!`;
      }, 3500);
    } catch {
      hint.textContent = "Microphone access denied or unavailable.";
    }
  };

  function estimatePitch(buf, sampleRate) {
    let rms = 0;
    for (let i = 0; i < buf.length; i++) rms += buf[i] * buf[i];
    if (Math.sqrt(rms / buf.length) < 0.015) return 0;
    let bestOffset = -1;
    let bestCorr = 0;
    const minLag = Math.floor(sampleRate / 320);
    const maxLag = Math.floor(sampleRate / 75);
    for (let lag = minLag; lag <= maxLag; lag++) {
      let corr = 0;
      for (let i = 0; i < buf.length - lag; i++) corr += buf[i] * buf[i + lag];
      if (corr > bestCorr) {
        bestCorr = corr;
        bestOffset = lag;
      }
    }
    return bestOffset > 0 ? sampleRate / bestOffset : 0;
  }

  // Admin Panel now lives at standalone /admin page
  if (document.getElementById("adminModal")) {
  document.getElementById("btnOpenAdmin").onclick = () => {
    closeDrawers();
    document.getElementById("adminModal").classList.remove("hidden");
  };
  document.getElementById("btnMaintenanceAdmin").onclick = () => {
    document.getElementById("adminModal").classList.remove("hidden");
  };
  document.getElementById("btnCloseAdmin").onclick = () => document.getElementById("adminModal").classList.add("hidden");

  document.querySelectorAll("[data-admin-tab]").forEach((btn) => {
    btn.onclick = () => {
      const target = btn.dataset.adminTab;
      document.querySelectorAll("[data-admin-tab]").forEach((b) => {
        b.className = b === btn ? "primary-btn admin-tab-btn" : "dm-trigger admin-tab-btn";
      });
      document.querySelectorAll("[data-admin-pane]").forEach((p) => {
        p.classList.toggle("hidden", p.dataset.adminPane !== target);
      });
    };
  });

  document.getElementById("btnAdminLogin").onclick = async () => {
    const pass = document.getElementById("adminPassInput").value;
    const res = await fetch("/api/admin/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ passcode: pass }),
    }).then((r) => r.json());
    if (!res.ok) return showToast(res.error);

    adminPasscode = pass;
    adminRoomsCache = res.rooms || [];
    adminDummyCache = res.dummyMembers || [];
    adminAdsCache = Array.isArray(res.settings?.adPlacements) ? res.settings.adPlacements.map((a) => ({ ...a })) : [];
    adminOnlineUsersCache = (res.onlineUsers && res.onlineUsers.length)
      ? res.onlineUsers
      : (window.BharatChatRealtime ? window.BharatChatRealtime.getOnlineUsers() : []);
    adminRegUsersCache = res.registeredUsers || [];
    document.getElementById("adminLoginBox").classList.add("hidden");
    document.getElementById("adminControlsBox").classList.remove("hidden");
    populateAdminPanel(res.settings, res.reports, res.bannedEmails);
  };

  function renderAdminUsers() {
    const filter = document.getElementById("adminUsersFilter")?.value || "all";
    const listEl = document.getElementById("adminUsersList");
    if (!listEl) return;

    let rows = [];
    if (filter === "registered") {
      rows = adminRegUsersCache.map((u) => ({ ...u, isReg: true }));
    } else {
      rows = adminOnlineUsersCache.filter((u) => {
        if (filter === "verified") return u.verified;
        if (filter === "guests") return !u.verified;
        return true;
      });
    }

    listEl.innerHTML = rows.length ? "" : "<small style='color:#64748b'>No matching users.</small>";
    rows.forEach((u) => {
      const div = document.createElement("div");
      div.className = "report-item";
      const badge = u.verified || u.isReg ? `<span class="badge-ver">✓ Verified</span>` : `<span class="badge-guest">Guest</span>`;
      const muteTag = u.muted ? ` <span class="live-pill" style="background:#f59e0b">MUTED</span>` : "";
      const banTag = u.banned ? ` <span class="live-pill">BANNED</span>` : "";
      const ageStr = typeof u.age === "number" && u.age >= 0 ? `Age ${u.age} (${u.dob || ""})` : (u.dob || "Age N/A");
      const locStr = u.location?.label ? `📍 ${escapeHtml(u.location.label)} (${escapeHtml(u.location.status || "")})` : "📍 Not shared";
      const roomsStr = Array.isArray(u.joinedRooms) ? ` • Rooms: ${escapeHtml(u.joinedRooms.join(", "))}` : "";
      div.innerHTML = `
        <div style="font-size:12px">
          ${genderIcon(u.gender)} <strong class="${genderClass(u.gender)}">${escapeHtml(u.username || u.name)}</strong> ${badge}${muteTag}${banTag}
          ${u.email ? `<small>(${escapeHtml(u.email)})</small>` : ""}
          <br><small style="color:#475569">${escapeHtml(u.city || "India")} • ${escapeHtml(ageStr)} • ${locStr}${roomsStr}</small>
        </div>
      `;
      if (!u.isReg && u.id) {
        const actRow = document.createElement("div");
        actRow.className = "inline-row";
        const muteAct = u.muted ? ["unmute", "Unmute ✓"] : ["mute", "Mute 10m"];
        [muteAct, ["kick", "Kick"], ...(u.email ? [["ban_email", "Ban Email 🚫"]] : [])].forEach(([act, lbl]) => {
          const b = document.createElement("button");
          b.className = "small-btn";
          b.textContent = lbl;
          b.onclick = () => adminAction(act, u.id);
          actRow.appendChild(b);
        });
        div.appendChild(actRow);
      } else if (u.isReg && u.email) {
        const actRow = document.createElement("div");
        actRow.className = "inline-row";
        const b = document.createElement("button");
        b.className = "small-btn";
        b.style.background = u.banned ? "#059669" : "#dc2626";
        b.textContent = u.banned ? "Unban Email ✓" : "Ban Email 🚫";
        b.onclick = () => adminAction(u.banned ? "unban_email" : "ban_email", null, null, u.email);
        actRow.appendChild(b);
        div.appendChild(actRow);
      }
      listEl.appendChild(div);
    });
  }

  function renderAdminAdsEditor() {
    const ed = document.getElementById("adminAdsEditor");
    if (!ed) return;
    ed.innerHTML = "";
    adminAdsCache.forEach((ad, idx) => {
      const card = document.createElement("div");
      card.className = "report-item";
      card.innerHTML = `
        <div class="inline-row" style="justify-content:space-between">
          <label style="font-size:12px;font-weight:700;display:flex;align-items:center;gap:6px">
            <input type="checkbox" data-ad-enabled="${idx}" ${ad.enabled ? "checked" : ""} />
            <span>Enabled</span>
          </label>
          <select data-ad-slot="${idx}" style="font-size:11px;padding:4px">
            <option value="top" ${ad.slot === "top" ? "selected" : ""}>Top Banner</option>
            <option value="sidebar" ${ad.slot === "sidebar" ? "selected" : ""}>Sidebar Card</option>
            <option value="infeed" ${ad.slot === "infeed" ? "selected" : ""}>In-Chat Feed</option>
            <option value="bottom" ${ad.slot === "bottom" ? "selected" : ""}>Bottom Strip</option>
          </select>
          <input type="text" data-ad-label="${idx}" value="${escapeHtml(ad.label || "SPONSORED")}" placeholder="Tag" style="width:90px;font-size:11px;padding:4px" />
          <button type="button" class="leave-room-btn" data-ad-del="${idx}" title="Remove slot">✕</button>
        </div>
        <div class="inline-row" style="margin-top:4px">
          <input type="text" data-ad-copy="${idx}" value="${escapeHtml(ad.copy || "")}" placeholder="Ad copy / headline..." style="flex:1;font-size:11px;padding:5px" />
          <input type="url" data-ad-link="${idx}" value="${escapeHtml(ad.link || "")}" placeholder="https://target-link..." style="flex:1;font-size:11px;padding:5px" />
        </div>
      `;
      ed.appendChild(card);
    });
    ed.querySelectorAll("[data-ad-del]").forEach((btn) => {
      btn.onclick = () => {
        adminAdsCache.splice(Number(btn.dataset.adDel), 1);
        renderAdminAdsEditor();
      };
    });
  }

  document.getElementById("adminUsersFilter").onchange = renderAdminUsers;
  document.getElementById("btnRefreshAdminUsers").onclick = async () => {
    if (!adminPasscode) return;
    const res = await fetch("/api/admin/users", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ passcode: adminPasscode }),
    }).then((r) => r.json());
    if (res.ok) {
      adminOnlineUsersCache = (res.onlineUsers && res.onlineUsers.length)
        ? res.onlineUsers
        : (window.BharatChatRealtime ? window.BharatChatRealtime.getOnlineUsers() : []);
      adminRegUsersCache = res.registeredUsers || [];
      renderAdminUsers();
      showToast("↻ Users list refreshed!");
    }
  };

  document.getElementById("btnAddAdSlot").onclick = () => {
    adminAdsCache.push({
      id: `custom-${Date.now()}`,
      slot: "infeed",
      label: "SPONSORED",
      title: "Custom Ad",
      copy: "Your custom ad copy here",
      link: "",
      enabled: true,
    });
    renderAdminAdsEditor();
  };

  function renderAdminRoomsEditor() {
    const rEd = document.getElementById("adminRoomsEditor");
    if (!rEd) return;
    rEd.innerHTML = "";
    adminRoomsCache.forEach((rm, idx) => {
      const card = document.createElement("div");
      card.className = "report-item";
      card.innerHTML = `
        <div class="inline-row">
          <input type="text" data-room-idx="${idx}" value="${escapeHtml(rm.name)}" placeholder="Room name" />
          <label style="font-size:11px;display:flex;align-items:center;gap:4px;white-space:nowrap">
            <input type="checkbox" data-room-ver="${idx}" ${rm.verifiedOnly ? "checked" : ""} />
            <span>Verified</span>
          </label>
          <button type="button" class="leave-room-btn" data-room-clear="${idx}" title="Clear chat">🧹</button>
          ${adminRoomsCache.length > 1 ? `<button type="button" class="leave-room-btn" data-room-del="${idx}" title="Delete room">✕</button>` : ""}
        </div>
        <input type="text" data-room-desc="${idx}" value="${escapeHtml(rm.desc || "")}" placeholder="Short room description..." style="font-size:11px;padding:5px 8px" />
      `;
      rEd.appendChild(card);
    });
    rEd.querySelectorAll("[data-room-del]").forEach((b) => {
      b.onclick = () => {
        adminRoomsCache.splice(Number(b.dataset.roomDel), 1);
        renderAdminRoomsEditor();
      };
    });
    rEd.querySelectorAll("[data-room-clear]").forEach((b) => {
      b.onclick = () => {
        const rm = adminRoomsCache[Number(b.dataset.roomClear)];
        if (rm) adminAction("clear_history", rm.id);
      };
    });
  }

  function renderAdminDummyEditor() {
    const dEd = document.getElementById("adminDummyEditor");
    if (!dEd) return;
    dEd.innerHTML = "";
    adminDummyCache.forEach((dm, idx) => {
      const row = document.createElement("div");
      row.className = "inline-row";
      row.innerHTML = `
        <input type="text" data-dummy-name="${idx}" value="${escapeHtml(dm.name)}" placeholder="Name" />
        <select data-dummy-gender="${idx}">
          <option value="Male" ${dm.gender === "Male" ? "selected" : ""}>Male</option>
          <option value="Female" ${dm.gender === "Female" ? "selected" : ""}>Female</option>
          <option value="Other" ${dm.gender === "Other" ? "selected" : ""}>Other</option>
        </select>
        <button type="button" class="leave-room-btn" data-dummy-del="${idx}" title="Remove">✕</button>
      `;
      dEd.appendChild(row);
    });
    dEd.querySelectorAll("[data-dummy-del]").forEach((b) => {
      b.onclick = () => {
        adminDummyCache.splice(Number(b.dataset.dummyDel), 1);
        renderAdminDummyEditor();
      };
    });
  }

  document.getElementById("btnAddRoom").onclick = () => {
    const num = adminRoomsCache.length + 1;
    adminRoomsCache.push({
      id: `room-${Date.now().toString().slice(-4)}`,
      name: `✨ New Room ${num}`,
      desc: "Custom community room",
      verifiedOnly: false,
    });
    renderAdminRoomsEditor();
  };

  document.getElementById("btnAddDummy").onclick = () => {
    adminDummyCache.push({
      id: `bot-${Date.now().toString().slice(-4)}`,
      name: "New_Member",
      gender: "Female",
      city: "Delhi",
      roomId: "all-india",
      verified: true,
      isLive: false,
    });
    renderAdminDummyEditor();
  };

  document.getElementById("btnClearAllHistory").onclick = () => adminAction("clear_history", "all");

  function populateAdminPanel(s, reps, banned) {
    document.getElementById("togMaintenanceMode").checked = Boolean(s.maintenanceMode);
    document.getElementById("adminMaintenanceMsg").value = s.maintenanceMessage || "";
    document.getElementById("numSlowModeSec").value = s.slowModeSec || 1;
    document.getElementById("togVerifiedDM").checked = s.requireVerifiedForDM;
    document.getElementById("togGuests").checked = s.enableGuestAccounts;
    document.getElementById("togLounge").checked = s.enableVerifiedLounge;
    document.getElementById("togLiveCam").checked = s.enableLiveCam !== false;
    document.getElementById("togDummy").checked = s.enableDummyMembers;
    document.getElementById("togPhoneBlock").checked = s.blockPhoneNumbers;
    document.getElementById("togSocialBlock").checked = s.blockSocialIds !== false;
    document.getElementById("togProfanity").checked = s.profanityFilter;
    document.getElementById("adminBlockedWords").value = (s.blockedWords || []).join(", ");
    document.getElementById("selImages").value = s.allowImagesInRooms;
    document.getElementById("selVoice").value = s.allowVoiceNotesInRooms;
    document.getElementById("togAdPopup").checked = s.adPopupEnabled;
    document.getElementById("numAdFreq").value = s.adPopupEveryNMessages;

    renderAdminRoomsEditor();
    renderAdminDummyEditor();

    // Reports
    document.getElementById("reportsCount").textContent = reps.length;
    const list = document.getElementById("reportsList");
    list.innerHTML = reps.length ? "" : "<small style='color:#64748b'>No reports yet.</small>";
    reps.forEach((r) => {
      const div = document.createElement("div");
      div.className = "report-item";
      div.innerHTML = `<div><strong>${escapeHtml(r.targetName)}</strong> reported by ${escapeHtml(r.reporter)}: "${escapeHtml(r.text)}"</div>`;
      const row = document.createElement("div");
      row.className = "inline-row";
      [["mute", "Mute 10m"], ["kick", "Kick"], ["ban_email", "Ban Email 🚫"]].forEach(([act, lbl]) => {
        const b = document.createElement("button");
        b.className = "small-btn";
        b.textContent = lbl;
        b.onclick = () => adminAction(act, r.targetId);
        row.appendChild(b);
      });
      div.appendChild(row);
      list.appendChild(div);
    });

    // Banned Emails
    renderBannedEmails(banned || []);
    renderAdminUsers();
    renderAdminAdsEditor();
  }

  function renderBannedEmails(banned) {
    document.getElementById("bannedCount").textContent = banned.length;
    const bList = document.getElementById("bannedList");
    bList.innerHTML = banned.length ? "" : "<small style='color:#64748b'>No banned emails.</small>";
    banned.forEach((em) => {
      const div = document.createElement("div");
      div.className = "inline-row";
      div.innerHTML = `<span style="font-size:12px;flex:1">${escapeHtml(em)}</span>`;
      const b = document.createElement("button");
      b.className = "small-btn";
      b.textContent = "Unban";
      b.onclick = async () => {
        const res = await fetch("/api/admin/action", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ passcode: adminPasscode, action: "unban_email", email: em }),
        }).then((r) => r.json());
        if (res.ok) renderBannedEmails(res.bannedEmails);
      };
      div.appendChild(b);
      bList.appendChild(div);
    });
  }

  document.getElementById("btnSaveAdminAll").onclick = async () => {
    const nextSettings = {
      maintenanceMode: document.getElementById("togMaintenanceMode").checked,
      maintenanceMessage: document.getElementById("adminMaintenanceMsg").value.trim() || "BharatChat is currently under scheduled maintenance.",
      slowModeSec: Math.max(1, Number(document.getElementById("numSlowModeSec").value || 1)),
      requireVerifiedForDM: document.getElementById("togVerifiedDM").checked,
      enableGuestAccounts: document.getElementById("togGuests").checked,
      enableVerifiedLounge: document.getElementById("togLounge").checked,
      enableLiveCam: document.getElementById("togLiveCam").checked,
      enableDummyMembers: document.getElementById("togDummy").checked,
      blockPhoneNumbers: document.getElementById("togPhoneBlock").checked,
      blockSocialIds: document.getElementById("togSocialBlock").checked,
      profanityFilter: document.getElementById("togProfanity").checked,
      blockedWords: document.getElementById("adminBlockedWords").value
        .split(",")
        .map((w) => w.trim())
        .filter(Boolean),
      allowImagesInRooms: document.getElementById("selImages").value,
      allowVoiceNotesInRooms: document.getElementById("selVoice").value,
      adPopupEnabled: document.getElementById("togAdPopup").checked,
      adPopupEveryNMessages: Math.max(5, Number(document.getElementById("numAdFreq").value || 12)),
      adPlacements: adminAdsCache.map((ad, idx) => ({
        ...ad,
        enabled: document.querySelector(`[data-ad-enabled="${idx}"]`)?.checked ?? ad.enabled,
        slot: document.querySelector(`[data-ad-slot="${idx}"]`)?.value || ad.slot,
        label: document.querySelector(`[data-ad-label="${idx}"]`)?.value.trim() || "SPONSORED",
        copy: document.querySelector(`[data-ad-copy="${idx}"]`)?.value.trim() || "",
        link: document.querySelector(`[data-ad-link="${idx}"]`)?.value.trim() || "",
      })),
    };

    document.querySelectorAll("[data-room-idx]").forEach((inp) => {
      const idx = Number(inp.dataset.roomIdx);
      if (adminRoomsCache[idx]) adminRoomsCache[idx].name = inp.value.trim() || adminRoomsCache[idx].name;
    });
    document.querySelectorAll("[data-room-desc]").forEach((inp) => {
      const idx = Number(inp.dataset.roomDesc);
      if (adminRoomsCache[idx]) adminRoomsCache[idx].desc = inp.value.trim();
    });
    document.querySelectorAll("[data-room-ver]").forEach((chk) => {
      const idx = Number(chk.dataset.roomVer);
      if (adminRoomsCache[idx]) adminRoomsCache[idx].verifiedOnly = chk.checked;
    });

    document.querySelectorAll("[data-dummy-name]").forEach((inp) => {
      const idx = Number(inp.dataset.dummyName);
      if (adminDummyCache[idx]) adminDummyCache[idx].name = inp.value.trim() || adminDummyCache[idx].name;
    });
    document.querySelectorAll("[data-dummy-gender]").forEach((sel) => {
      const idx = Number(sel.dataset.dummyGender);
      if (adminDummyCache[idx]) adminDummyCache[idx].gender = sel.value;
    });

    const res = await fetch("/api/admin/update", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        passcode: adminPasscode,
        settings: nextSettings,
        rooms: adminRoomsCache,
        dummyMembers: adminDummyCache,
      }),
    }).then((r) => r.json());
    if (res.ok) {
      if (bootstrapStatus?.mode === "vercel-supabase" && window.BharatChatRealtime) {
        window.BharatChatRealtime.broadcastAdminEvent({
          kind: "settings_update",
          settings: nextSettings,
          rooms: adminRoomsCache,
          dummyMembers: adminDummyCache,
        });
      }
      applyMaintenanceUI(nextSettings.maintenanceMode, nextSettings.maintenanceMessage);
      showToast("✅ Rooms, Dummy Names & Settings updated live!");
    }
  };

  async function adminAction(action, targetId, message, email) {
    const res = await fetch("/api/admin/action", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ passcode: adminPasscode, action, targetId, message, email }),
    }).then((r) => r.json());
    if (bootstrapStatus?.mode === "vercel-supabase" && window.BharatChatRealtime) {
      if (action === "announce" && message) window.BharatChatRealtime.broadcastAdminEvent({ kind: "announce", text: message });
      else if (action === "clear_history") window.BharatChatRealtime.broadcastAdminEvent({ kind: "clear_history", roomId: targetId || "all" });
      else if (["mute", "unmute", "kick"].includes(action) && targetId) window.BharatChatRealtime.broadcastAdminEvent({ kind: action, targetId });
    }
    if (res.bannedEmails) renderBannedEmails(res.bannedEmails);
    if (res.onlineUsers) {
      adminOnlineUsersCache = res.onlineUsers;
      adminRegUsersCache = res.registeredUsers || adminRegUsersCache;
      renderAdminUsers();
    }
    showToast(`Admin action '${action}' executed.`);
  }

  document.getElementById("btnAdminAnnounce").onclick = () => {
    const inp = document.getElementById("adminAnnounceInput");
    if (!inp.value.trim()) return;
    adminAction("announce", null, inp.value.trim());
    inp.value = "";
  };
  }

  document.getElementById("btnCloseAdPopup").onclick = () => document.getElementById("adPopupModal").classList.add("hidden");
  document.getElementById("btnJoinChat").onclick = connectAndJoin;
  if (new URLSearchParams(location.search).get("demo") === "1") {
    document.getElementById("quickTestRow").classList.remove("hidden");
  }
  document.getElementById("btnQuickFemale").onclick = () => {
    document.getElementById("joinName").value = "Nikita";
    document.getElementById("joinCity").value = "Delhi";
    document.getElementById("joinGender").value = "Female";
    document.getElementById("joinRoom").value = "delhi";
    document.getElementById("joinDob").value = "2000-05-15";
    document.getElementById("rulesCheck").checked = true;
    connectAndJoin();
  };
  document.getElementById("btnQuickMale").onclick = () => {
    document.getElementById("joinName").value = "Ajay";
    document.getElementById("joinCity").value = "Jaipur";
    document.getElementById("joinGender").value = "Male";
    document.getElementById("joinRoom").value = "rajasthan";
    document.getElementById("joinDob").value = "1998-08-20";
    document.getElementById("rulesCheck").checked = true;
    connectAndJoin();
  };
  function setMobileNavActive(key) {
    [["chat", "mobNavChat"], ["rooms", "mobNavRooms"], ["members", "mobNavMembers"], ["dms", "mobNavDms"]].forEach(([k, id]) => {
      const el = document.getElementById(id);
      if (el) el.classList.toggle("active", k === key);
    });
  }

  document.getElementById("btnOpenLeft").onclick = () => {
    document.getElementById("sidebarRight").classList.remove("open");
    document.getElementById("sidebarLeft").classList.add("open");
    setMobileNavActive("rooms");
  };
  document.getElementById("btnCloseLeft").onclick = () => {
    document.getElementById("sidebarLeft").classList.remove("open");
    setMobileNavActive("chat");
  };
  document.getElementById("btnOpenRight").onclick = () => {
    document.getElementById("sidebarLeft").classList.remove("open");
    document.getElementById("sidebarRight").classList.add("open");
    setMobileNavActive("members");
  };
  document.getElementById("btnCloseRight").onclick = () => {
    document.getElementById("sidebarRight").classList.remove("open");
    setMobileNavActive("chat");
  };

  document.getElementById("mobNavChat").onclick = () => {
    closeDrawers();
    closeDmPage();
  };
  document.getElementById("mobNavRooms").onclick = () => {
    closeDmPage();
    const left = document.getElementById("sidebarLeft");
    const willOpen = !left.classList.contains("open");
    closeDrawers();
    if (willOpen) {
      left.classList.add("open");
      setMobileNavActive("rooms");
    } else {
      setMobileNavActive("chat");
    }
  };
  document.getElementById("mobNavMembers").onclick = () => {
    closeDmPage();
    const right = document.getElementById("sidebarRight");
    const willOpen = !right.classList.contains("open");
    closeDrawers();
    if (willOpen) {
      right.classList.add("open");
      setMobileNavActive("members");
    } else {
      setMobileNavActive("chat");
    }
  };
  document.getElementById("mobNavDms").onclick = () => showDmPage();

  function escapeHtml(s) {
    return String(s || "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }

  // Startup: Check maintenance mode, populate full room list, and auto-restore active session
  (async function bootstrapSession() {
    try {
      const st = await fetch("/api/public/status").then((r) => r.json());
      if (st.ok) {
        bootstrapStatus = st;
        if (Array.isArray(st.rooms) && st.rooms.length) {
          const sel = document.getElementById("joinRoom");
          if (sel) {
            sel.innerHTML = st.rooms.map((r) => `<option value="${escapeHtml(r.id)}">${escapeHtml(r.name)}</option>`).join("");
          }
        }
        if (st.maintenanceMode) {
          applyMaintenanceUI(true, st.maintenanceMessage);
          return;
        }
      }
    } catch {}

    try {
      const raw = localStorage.getItem(SESSION_KEY);
      if (raw) {
        const saved = JSON.parse(raw);
        if (saved && saved.name) {
          connectAndJoin({ skipGuestGate: true, restoreSession: saved });
        }
      }
    } catch {}
  })();
})();
