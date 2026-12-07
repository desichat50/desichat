(() => {
  let adminPasscode = "";
  let adminRoomsCache = [];
  let adminDummyCache = [];
  let adminAdsCache = [];
  let adminOnlineUsersCache = [];
  let adminRegUsersCache = [];
  let bootstrapStatus = null;
  let adminRealtimeChannel = null;

  function escapeHtml(s) {
    return String(s || "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }
  function genderIcon(g) { return g === "Female" ? "👩" : g === "Other" ? "🧑" : "👨"; }
  function genderClass(g) { return g === "Female" ? "gender-female" : g === "Other" ? "gender-other" : "gender-male"; }

  function showToast(text) {
    const bar = document.getElementById("adminToastBar");
    bar.textContent = text;
    bar.classList.remove("hidden");
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => bar.classList.add("hidden"), 3500);
  }

  // Connect passively to Supabase Realtime channel so Admin can see live Presence & broadcast live events
  (async function initRealtimeObserver() {
    try {
      const st = await fetch("/api/public/status").then((r) => r.json());
      if (st.ok) {
        bootstrapStatus = st;
        if (st.mode === "vercel-supabase" && st.supabaseUrl && st.supabasePublishableKey && window.supabase) {
          const client = window.supabase.createClient(st.supabaseUrl, st.supabasePublishableKey);
          adminRealtimeChannel = client.channel("bharatchat:global", { config: { broadcast: { self: false } } });
          adminRealtimeChannel
            .on("presence", { event: "sync" }, () => {
              const state = adminRealtimeChannel.presenceState();
              const list = [];
              Object.values(state).forEach((entries) => {
                if (Array.isArray(entries) && entries[0]) list.push(entries[0]);
              });
              adminOnlineUsersCache = list;
              if (adminPasscode) renderAdminUsers();
            })
            .subscribe();
        }
      }
    } catch {}
  })();

  function broadcastAdminLive(payload) {
    if (adminRealtimeChannel) {
      adminRealtimeChannel.send({ type: "broadcast", event: "admin_event", payload });
    }
  }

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

  document.getElementById("adminLoginForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const errEl = document.getElementById("adminLoginErr");
    errEl.textContent = "";
    const pass = document.getElementById("adminPassInput").value;
    const res = await fetch("/api/admin/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ passcode: pass }),
    }).then((r) => r.json());
    if (!res.ok) return (errEl.textContent = res.error || "Invalid passcode");

    adminPasscode = pass;
    adminRoomsCache = res.rooms || [];
    adminDummyCache = res.dummyMembers || [];
    adminAdsCache = Array.isArray(res.settings?.adPlacements) ? res.settings.adPlacements.map((a) => ({ ...a })) : [];
    if (res.onlineUsers && res.onlineUsers.length) adminOnlineUsersCache = res.onlineUsers;
    adminRegUsersCache = res.registeredUsers || [];
    document.getElementById("adminLoginBox").classList.add("hidden");
    document.getElementById("adminControlsBox").classList.remove("hidden");
    populateAdminPanel(res.settings, res.reports, res.bannedEmails);
  });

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
          b.onclick = () => adminAction(act, u.id, null, u.email || null);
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
        <textarea data-ad-html="${idx}" rows="2" placeholder="Optional: Paste Adsterra/ExoClick <script>...</script> tag" style="width:100%;margin-top:4px;padding:5px;border-radius:8px;border:1px solid #cbd5e1;font-size:11px">${escapeHtml(ad.html || "")}</textarea>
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
      b.onclick = () => adminAction("unban_email", null, null, em);
      div.appendChild(b);
      bList.appendChild(div);
    });
  }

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
    document.getElementById("togSocialBarAd").checked = s.adSocialBarEnabled !== false;
    document.getElementById("adminSocialBarSrc").value = s.adSocialBarSrc || "";

    renderAdminRoomsEditor();
    renderAdminDummyEditor();
    renderAdminUsers();
    renderAdminAdsEditor();
    renderBannedEmails(banned || []);

    document.getElementById("reportsCount").textContent = (reps || []).length;
    const list = document.getElementById("reportsList");
    list.innerHTML = reps && reps.length ? "" : "<small style='color:#64748b'>No reports yet.</small>";
    (reps || []).forEach((r) => {
      const div = document.createElement("div");
      div.className = "report-item";
      div.innerHTML = `<div><strong>${escapeHtml(r.targetName)}</strong> reported by ${escapeHtml(r.reporter)}: "${escapeHtml(r.text)}"</div>`;
      list.appendChild(div);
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
      if (res.onlineUsers && res.onlineUsers.length) adminOnlineUsersCache = res.onlineUsers;
      adminRegUsersCache = res.registeredUsers || [];
      renderAdminUsers();
      showToast("↻ Users list refreshed!");
    }
  };

  document.getElementById("btnAddRoom").onclick = () => {
    const num = adminRoomsCache.length + 1;
    adminRoomsCache.push({ id: `room-${Date.now().toString().slice(-4)}`, name: `✨ New Room ${num}`, desc: "Custom community room", verifiedOnly: false });
    renderAdminRoomsEditor();
  };
  document.getElementById("btnAddDummy").onclick = () => {
    adminDummyCache.push({ id: `bot-${Date.now().toString().slice(-4)}`, name: "New_Member", gender: "Female", city: "Delhi", roomId: "all-india", verified: true, isLive: false });
    renderAdminDummyEditor();
  };
  document.getElementById("btnAddAdSlot").onclick = () => {
    adminAdsCache.push({ id: `custom-${Date.now()}`, slot: "infeed", label: "SPONSORED", title: "Custom Ad", copy: "Your custom ad copy here", link: "", enabled: true });
    renderAdminAdsEditor();
  };
  document.getElementById("btnClearAllHistory").onclick = () => adminAction("clear_history", "all");

  document.getElementById("btnChangeAdminPass").onclick = async () => {
    const p1 = document.getElementById("newAdminPassInput").value.trim();
    const p2 = document.getElementById("confirmAdminPassInput").value.trim();
    const hint = document.getElementById("adminPassHint");
    hint.textContent = "";
    if (p1.length < 6) return (hint.textContent = "Password must be at least 6 characters.");
    if (p1 !== p2) return (hint.textContent = "Passwords do not match.");
    const res = await fetch("/api/admin/change-password", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ passcode: adminPasscode, newPasscode: p1 }),
    }).then((r) => r.json());
    if (!res.ok) return (hint.textContent = res.error || "Failed to update password.");
    adminPasscode = p1;
    document.getElementById("newAdminPassInput").value = "";
    document.getElementById("confirmAdminPassInput").value = "";
    hint.textContent = "✅ Admin password updated! Use your new password next time you log in.";
    showToast("🔐 Admin password updated!");
  };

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
      blockedWords: document.getElementById("adminBlockedWords").value.split(",").map((w) => w.trim()).filter(Boolean),
      allowImagesInRooms: document.getElementById("selImages").value,
      allowVoiceNotesInRooms: document.getElementById("selVoice").value,
      adPopupEnabled: document.getElementById("togAdPopup").checked,
      adPopupEveryNMessages: Math.max(5, Number(document.getElementById("numAdFreq").value || 12)),
      adSocialBarEnabled: document.getElementById("togSocialBarAd").checked,
      adSocialBarSrc: document.getElementById("adminSocialBarSrc").value.trim(),
      adPlacements: adminAdsCache.map((ad, idx) => ({
        ...ad,
        enabled: document.querySelector(`[data-ad-enabled="${idx}"]`)?.checked ?? ad.enabled,
        slot: document.querySelector(`[data-ad-slot="${idx}"]`)?.value || ad.slot,
        label: document.querySelector(`[data-ad-label="${idx}"]`)?.value.trim() || "SPONSORED",
        copy: document.querySelector(`[data-ad-copy="${idx}"]`)?.value.trim() || "",
        link: document.querySelector(`[data-ad-link="${idx}"]`)?.value.trim() || "",
        html: document.querySelector(`[data-ad-html="${idx}"]`)?.value.trim() || "",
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
      body: JSON.stringify({ passcode: adminPasscode, settings: nextSettings, rooms: adminRoomsCache, dummyMembers: adminDummyCache }),
    }).then((r) => r.json());
    if (res.ok) {
      broadcastAdminLive({ kind: "settings_update", settings: nextSettings, rooms: adminRoomsCache, dummyMembers: adminDummyCache });
      showToast("✅ Rooms, Dummy Names & Settings updated live!");
    }
  };

  async function adminAction(action, targetId, message, email) {
    const res = await fetch("/api/admin/action", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ passcode: adminPasscode, action, targetId, message, email }),
    }).then((r) => r.json());
    if (action === "announce" && message) broadcastAdminLive({ kind: "announce", text: message });
    else if (action === "clear_history") broadcastAdminLive({ kind: "clear_history", roomId: targetId || "all" });
    else if (["mute", "unmute", "kick"].includes(action) && targetId) broadcastAdminLive({ kind: action, targetId });
    if (res.bannedEmails) renderBannedEmails(res.bannedEmails);
    if (res.onlineUsers && res.onlineUsers.length) adminOnlineUsersCache = res.onlineUsers;
    if (res.registeredUsers) adminRegUsersCache = res.registeredUsers;
    renderAdminUsers();
    showToast(`Admin action '${action}' executed.`);
  }

  document.getElementById("btnAdminAnnounce").onclick = () => {
    const inp = document.getElementById("adminAnnounceInput");
    if (!inp.value.trim()) return;
    adminAction("announce", null, inp.value.trim());
    inp.value = "";
  };
})();
