async function parseJsonSafe(res) {
  try {
    return await res.json();
  } catch (_) {
    return null;
  }
}

async function apiGet(url) {
  const res = await fetch(url, { headers: { "Accept": "application/json" } });
  const data = await parseJsonSafe(res);
  if (!res.ok) {
    const err = new Error((data && data.error) ? String(data.error) : "GET failed");
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

async function apiPost(url, payload) {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", "Accept": "application/json" },
    body: JSON.stringify(payload)
  });
  const data = await parseJsonSafe(res);
  if (!res.ok) {
    const err = new Error((data && data.error) ? String(data.error) : "POST failed");
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

let cachedMembers = [];
let mentionRegex = null;
let meDisplayName = null;
let mentionsMeCount = 0;

function escapeRegex(s) {
  return (s || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function buildMentionRegexFromMembers(members) {
  const names = (members || []).map((m) => m.display_name).filter(Boolean);
  names.sort((a, b) => b.length - a.length);
  if (!names.length) return null;
  return new RegExp(`@(${names.map(escapeRegex).join("|")})`, "g");
}

function renderMessageContent(bubbleEl, content) {
  bubbleEl.innerHTML = "";
  const text = String(content || "");

  if (!mentionRegex) {
    bubbleEl.textContent = text;
    return;
  }

  let lastIndex = 0;
  for (const match of text.matchAll(mentionRegex)) {
    const start = match.index;
    const end = start + match[0].length;
    if (start > lastIndex) {
      bubbleEl.appendChild(document.createTextNode(text.slice(lastIndex, start)));
    }

    const span = document.createElement("span");
    span.className = "mention";
    span.textContent = match[0];
    bubbleEl.appendChild(span);

    if (meDisplayName && match[1] === meDisplayName) {
      mentionsMeCount += 1;
    }

    lastIndex = end;
  }
  if (lastIndex < text.length) {
    bubbleEl.appendChild(document.createTextNode(text.slice(lastIndex)));
  }
}

function updateMentionsCounter() {
  const el = document.getElementById("mentionsMe");
  if (el) el.textContent = `Mentions : ${mentionsMeCount}`;
}

async function apiDelete(url) {
  const res = await fetch(url, { method: "DELETE", headers: { "Accept": "application/json" } });
  const data = await parseJsonSafe(res);
  if (!res.ok) {
    const err = new Error((data && data.error) ? String(data.error) : "DELETE failed");
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

function scrollChatToBottom() {
  const box = document.getElementById("chatBox");
  box.scrollTop = box.scrollHeight;
}

function lastMessageId() {
  const nodes = document.querySelectorAll(".msg[data-id]");
  if (!nodes.length) return 0;
  return parseInt(nodes[nodes.length - 1].getAttribute("data-id"), 10);
}

function appendMessage(m) {
  const box = document.getElementById("chatBox");
  const wrap = document.createElement("div");
  const isAi = String(m.content || "").startsWith("[IA]");
  wrap.className = "msg msg--new" + (m.is_me ? " msg--me" : "") + (isAi ? " msg--ai" : "");
  wrap.setAttribute("data-id", String(m.id));
  if (m.created_at) {
    wrap.setAttribute("data-created-at", String(m.created_at));
  }

  const dn = isAi ? "IA" : (m.user_display_name || "Utilisateur");

  const profile = document.createElement("div");
  profile.className = "msg__profile";
  profile.setAttribute("aria-label", "Profil");

  const avatar = document.createElement("div");
  avatar.className = "msg__avatar";
  avatar.setAttribute("aria-hidden", "true");
  avatar.textContent = isAi ? "IA" : (String(dn || "?").trim().slice(0, 1).toUpperCase() || "?");

  const pname = document.createElement("div");
  pname.className = "msg__pname";
  pname.textContent = dn;

  profile.appendChild(avatar);
  profile.appendChild(pname);

  const contentWrap = document.createElement("div");
  contentWrap.className = "msg__content";

  const bubble = document.createElement("div");
  bubble.className = "msg__bubble";
  renderMessageContent(bubble, m.content);

  contentWrap.appendChild(bubble);
  wrap.appendChild(profile);
  wrap.appendChild(contentWrap);
  box.appendChild(wrap);

  window.setTimeout(() => wrap.classList.remove("msg--new"), 250);
  updateMentionsCounter();
}

function formatMessageDateTime(isoZ) {
  if (!isoZ) return "";
  const d = new Date(String(isoZ));
  if (Number.isNaN(d.getTime())) return "";
  try {
    const date = d.toLocaleDateString(undefined, { year: "numeric", month: "2-digit", day: "2-digit" });
    const time = d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
    return `${date} · ${time}`;
  } catch (_) {
    const pad2 = (n) => String(n).padStart(2, "0");
    const date = `${pad2(d.getDate())}/${pad2(d.getMonth() + 1)}/${d.getFullYear()}`;
    const time = `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
    return `${date} · ${time}`;
  }
}

function bindMessageMetaToggle() {
  const box = document.getElementById("chatBox");
  if (!box) return;

  box.addEventListener("click", (e) => {
    const msg = e.target.closest && e.target.closest(".msg[data-id]");
    if (!msg || !box.contains(msg)) return;

    const content = msg.querySelector(".msg__content");
    const bubble = msg.querySelector(".msg__bubble");
    if (!content || !bubble) return;

    // Toggle
    const existing = msg.querySelector(".msg__meta");
    if (existing) {
      existing.remove();
      return;
    }

    const iso = msg.getAttribute("data-created-at") || "";
    const text = formatMessageDateTime(iso);
    if (!text) return;

    const meta = document.createElement("div");
    meta.className = "msg__meta";
    meta.textContent = text;
    content.appendChild(meta);
  });
}

async function refreshMessages() {
  const after = lastMessageId();
  const data = await apiGet(`/api/rooms/${window.ROOM_ID}/messages?after=${after}`);
  if (data.messages && data.messages.length) {
    const nearBottom = (document.getElementById("chatBox").scrollHeight - document.getElementById("chatBox").scrollTop) < 800;
    data.messages.forEach(appendMessage);
    if (nearBottom) scrollChatToBottom();
  }
}

function hydrateExistingMessages() {
  const nodes = document.querySelectorAll(".msg .msg__bubble");
  nodes.forEach((bubble) => {
    const raw = bubble.textContent;
    renderMessageContent(bubble, raw);
  });
  updateMentionsCounter();

  document.querySelectorAll(".msg[data-id]").forEach((msg) => {
    const bubble = msg.querySelector(".msg__bubble");
    if (!bubble) return;
    const raw = bubble.textContent || "";
    msg.classList.toggle("msg--ai", raw.startsWith("[IA]"));
  });
}

async function sendMessage() {
  const input = document.getElementById("chatInput");
  const sendBtn = document.getElementById("chatSend");
  const content = (input.value || "").trim();
  if (!content) return;

  input.value = "";
  sendBtn.disabled = true;
  sendBtn.classList.add("is-sending");
  try {
    await apiPost(`/api/rooms/${window.ROOM_ID}/messages`, { content });
    await refreshMessages();
  } finally {
    sendBtn.classList.remove("is-sending");
    sendBtn.disabled = false;
    input.focus();
  }
}

function bindChat() {
  document.getElementById("chatSend").addEventListener("click", () => sendMessage().catch(() => {}));
  document.getElementById("chatInput").addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      sendMessage().catch(() => {});
    }
  });

  hydrateExistingMessages();
  scrollChatToBottom();
  setInterval(() => refreshMessages().catch(() => {}), 1500);
}

function renderChecklistItem(item) {
  const row = document.createElement("div");
  row.className = "check";
  row.setAttribute("data-id", String(item.id));

  const toggle = document.createElement("button");
  toggle.type = "button";
  toggle.className = "check__toggle" + (item.done ? " is-done" : "");
  toggle.textContent = "✓";

  const title = document.createElement("div");
  title.className = "check__title" + (item.done ? " is-done" : "");
  title.textContent = item.title;

  const del = document.createElement("button");
  del.type = "button";
  del.className = "check__del";
  del.textContent = "Supprimer";

  toggle.addEventListener("click", async () => {
    const data = await apiPost(`/api/rooms/${window.ROOM_ID}/checklist/${item.id}/toggle`, {});
    toggle.classList.toggle("is-done", data.done);
    title.classList.toggle("is-done", data.done);
  });

  del.addEventListener("click", async () => {
    await apiDelete(`/api/rooms/${window.ROOM_ID}/checklist/${item.id}`);
    row.remove();
  });

  row.appendChild(toggle);
  row.appendChild(title);
  row.appendChild(del);

  return row;
}

async function reloadChecklist() {
  const data = await apiGet(`/api/rooms/${window.ROOM_ID}/checklist`);
  const box = document.getElementById("checklistBox");
  box.innerHTML = "";
  (data.items || []).forEach((it) => box.appendChild(renderChecklistItem(it)));
}

async function addChecklist() {
  const input = document.getElementById("checklistInput");
  const title = (input.value || "").trim();
  if (!title) return;
  input.value = "";
  await apiPost(`/api/rooms/${window.ROOM_ID}/checklist`, { title });
  await reloadChecklist();
}

function bindChecklist() {
  document.getElementById("checklistAdd").addEventListener("click", () => addChecklist().catch(() => {}));
  document.getElementById("checklistInput").addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      addChecklist().catch(() => {});
    }
  });
}

function formatLastSeen(isoZ) {
  if (!isoZ) return "Hors ligne";
  const d = new Date(isoZ);
  if (Number.isNaN(d.getTime())) return "Hors ligne";
  const deltaSec = Math.floor((Date.now() - d.getTime()) / 1000);
  if (deltaSec < 45) return "En ligne";
  const min = Math.floor(deltaSec / 60);
  if (min < 60) return `Vu il y a ${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `Vu il y a ${h} h`;
  const days = Math.floor(h / 24);
  return `Vu il y a ${days} j`;
}

function slotLabel(role, slot) {
  if (role === "president" || slot === 0) return "Président";
  if (slot) return `Membre ${slot}`;
  return "Membre";
}

function updateMembersUI(members) {
  const bySlot = new Map();
  (members || []).forEach((m) => {
    const slot = (m.slot === null || typeof m.slot === "undefined") ? "" : String(m.slot);
    bySlot.set(slot, m);
  });

  let onlineCount = 0;
  document.querySelectorAll(".memberlist .member").forEach((row) => {
    const slot = row.getAttribute("data-slot") || "";
    const m = bySlot.get(slot);

    const avatar = row.querySelector(".avatar");
    const nameEl = row.querySelector(".member__name");
    const roleEl = row.querySelector(".pill--role");
    const metaEl = row.querySelector(".member__meta");

    if (!m) {
      row.classList.remove("is-online");
      if (avatar) avatar.textContent = "?";
      if (nameEl) nameEl.textContent = slot === "0" ? "Président (non assigné)" : `Slot ${slot} (libre)`;
      if (roleEl) roleEl.textContent = slot === "0" ? "Président" : `Membre ${slot}`;
      if (metaEl) metaEl.textContent = "En attente";
      return;
    }

    row.classList.toggle("is-online", !!m.is_online);
    if (m.is_online) onlineCount += 1;
    if (avatar) avatar.textContent = (m.initial || "?").toUpperCase();
    if (nameEl) nameEl.textContent = m.display_name;
    if (roleEl) roleEl.textContent = slotLabel(m.role, m.slot);
    if (metaEl) metaEl.textContent = formatLastSeen(m.last_seen_at);
  });

  const onlineEl = document.getElementById("onlineCount");
  if (onlineEl) onlineEl.textContent = `En ligne : ${onlineCount}`;
}

async function refreshMembers() {
  const data = await apiGet(`/api/rooms/${window.ROOM_ID}/members`);
  cachedMembers = data.members || [];
  mentionRegex = buildMentionRegexFromMembers(cachedMembers);

  const me = cachedMembers.find((m) => m.is_me);
  meDisplayName = me ? me.display_name : null;

  mentionsMeCount = 0;
  hydrateExistingMessages();

  updateMembersUI(cachedMembers);
}

async function heartbeat() {
  await apiPost(`/api/rooms/${window.ROOM_ID}/presence/heartbeat`, {});
}

function bindPresence() {
  refreshMembers().catch(() => {});
  setInterval(() => refreshMembers().catch(() => {}), 5000);
  setInterval(() => heartbeat().catch(() => {}), 12000);
}

function currentMentionQuery(inputEl) {
  const value = inputEl.value || "";
  const pos = inputEl.selectionStart ?? value.length;
  const left = value.slice(0, pos);
  const at = left.lastIndexOf("@");
  if (at === -1) return null;
  const after = left.slice(at + 1);
  if (after.includes("\n")) return null;
  if (after.includes(" ")) return null;
  return { atIndex: at, query: after };
}

function openMentionPicker(items) {
  const picker = document.getElementById("mentionPicker");
  if (!picker) return;
  picker.innerHTML = "";
  items.forEach((m) => {
    const row = document.createElement("div");
    row.className = "mention-item";
    row.setAttribute("data-name", m.display_name);

    const av = document.createElement("div");
    av.className = "avatar";
    av.textContent = (m.initial || "?").toUpperCase();

    const main = document.createElement("div");
    const handle = document.createElement("div");
    handle.className = "mention-handle";
    handle.textContent = `@${m.display_name}`;
    const sub = document.createElement("div");
    sub.className = "mention-sub";
    sub.textContent = slotLabel(m.role, m.slot);
    main.appendChild(handle);
    main.appendChild(sub);

    row.appendChild(av);
    row.appendChild(main);

    picker.appendChild(row);
  });

  picker.hidden = items.length === 0;
}

function closeMentionPicker() {
  const picker = document.getElementById("mentionPicker");
  if (picker) picker.hidden = true;
}

function bindMentions() {
  const input = document.getElementById("chatInput");
  const picker = document.getElementById("mentionPicker");
  if (!input || !picker) return;

  function refreshPicker() {
    const q = currentMentionQuery(input);
    if (!q || !cachedMembers.length) {
      closeMentionPicker();
      return;
    }
    const needle = (q.query || "").toLowerCase();
    const filtered = cachedMembers
      .filter((m) => (m.display_name || "").toLowerCase().includes(needle))
      .slice(0, 5);
    openMentionPicker(filtered);
  }

  input.addEventListener("input", refreshPicker);
  input.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeMentionPicker();
  });
  document.addEventListener("click", (e) => {
    if (!picker.contains(e.target) && e.target !== input) closeMentionPicker();
  });

  picker.addEventListener("click", (e) => {
    const row = e.target.closest(".mention-item");
    if (!row) return;
    const name = row.getAttribute("data-name");
    if (!name) return;
    const q = currentMentionQuery(input);
    if (!q) return;
    const value = input.value || "";
    const before = value.slice(0, q.atIndex);
    const after = value.slice((input.selectionStart ?? value.length));
    input.value = `${before}@${name} ${after}`;
    closeMentionPicker();
    input.focus();
  });
}

function bindDocsViewer() {
  const viewer = document.getElementById("docViewer");
  const frame = document.getElementById("docViewerFrame");
  const title = document.getElementById("docViewerTitle");
  const close = document.getElementById("docViewerClose");
  if (!viewer || !frame || !title || !close) return;

  close.addEventListener("click", () => {
    frame.src = "";
    viewer.hidden = true;
  });

  document.querySelectorAll(".doclist__item").forEach((row) => {
    const btn = row.querySelector("button[data-action='view']");
    if (!btn) return;
    btn.addEventListener("click", () => {
      const docId = row.getAttribute("data-doc-id");
      const mime = (row.getAttribute("data-mime") || "").toLowerCase();
      const filename = row.getAttribute("data-filename") || "Document";

      title.textContent = filename;
      viewer.hidden = false;
      if (mime.includes("pdf")) {
        frame.src = `/docs/${docId}?inline=1`;
      } else {
        frame.src = `/docs/${docId}?inline=1`;
      }
    });
  });
}

function openAiPanel() {
  closeAllToolPanels();
  const panel = document.getElementById("aiPanel");
  if (!panel) return;
  panel.hidden = false;
  window.setTimeout(() => panel.classList.add("is-open"), 10);
  const ta = document.getElementById("aiPrompt");
  if (ta) ta.focus();
}

function closeAiPanel() {
  const panel = document.getElementById("aiPanel");
  if (!panel) return;
  panel.classList.remove("is-open");
  window.setTimeout(() => (panel.hidden = true), 200);
}

async function askAi() {
  const ta = document.getElementById("aiPrompt");
  const btn = document.getElementById("aiSend");
  const hint = document.getElementById("aiHint");
  if (!ta || !btn) return;

  const prompt = (ta.value || "").trim();
  if (!prompt) return;

  btn.disabled = true;
  if (hint) hint.textContent = "Analyse en cours…";

  try {
    const data = await apiPost(`/api/rooms/${window.ROOM_ID}/ai/ask`, { prompt });

    if (data && data.error) {
      throw Object.assign(new Error(String(data.error)), { data });
    }

    const answer = (data && data.answer) ? String(data.answer) : "(Réponse vide)";
    const userName = window.CURRENT_USER_DISPLAY_NAME || "Utilisateur";
    const content = `[IA] ${userName} : ${prompt}\n\n${answer}`;
    await apiPost(`/api/rooms/${window.ROOM_ID}/messages`, { content });
    await refreshMessages();
    ta.value = "";
    closeAiPanel();
  } catch (e) {
    const code = (e && e.data && e.data.error) ? String(e.data.error) : (e && e.message ? String(e.message) : "");
    let msg = "[IA] Erreur : impossible de contacter l’API IA pour le moment.";
    if (code === "missing_api_key") {
      msg = "[IA] Configuration manquante : définissez GROQ_API_KEY dans vos variables d’environnement (ou fichier .env).";
    } else if (code === "groq_failed") {
      const detail = (e && e.data && e.data.detail) ? String(e.data.detail) : "";
      msg = "[IA] Erreur Groq : vérifiez GROQ_API_KEY / GROQ_MODEL et votre connexion Internet.";
      if (detail) {
        msg += `\nDétail: ${detail.slice(0, 220)}`;
      }
    }
    await apiPost(`/api/rooms/${window.ROOM_ID}/messages`, { content: msg });
    await refreshMessages();
  } finally {
    btn.disabled = false;
    if (hint) hint.textContent = "L’IA utilise le contexte du chat.";
  }
}

function bindAi() {
  const teaser = document.getElementById("aiFab");
  const close = document.getElementById("aiClose");
  const send = document.getElementById("aiSend");
  const ta = document.getElementById("aiPrompt");
  if (teaser) teaser.addEventListener("click", openAiPanel);
  if (close) close.addEventListener("click", closeAiPanel);
  if (send) send.addEventListener("click", () => askAi().catch(() => {}));
  if (ta) {
    ta.addEventListener("keydown", (e) => {
      if (e.key === "Escape") closeAiPanel();
      if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        askAi().catch(() => {});
      }
    });
  }
}

async function clearChat() {
  const btn = document.getElementById("clearChatFab");
  if (!btn) return;

  const ok = window.confirm("Voulez-vous vraiment nettoyer le chat ? Cette action est irréversible.");
  if (!ok) return;

  btn.disabled = true;
  try {
    await apiPost(`/api/rooms/${window.ROOM_ID}/messages/clear`, {});
    const box = document.getElementById("chatBox");
    if (box) box.innerHTML = "";
    mentionsMeCount = 0;
    updateMentionsCounter();
    scrollChatToBottom();
  } catch (e) {
    const status = e && typeof e.status === "number" ? e.status : 0;
    if (status === 403) {
      alert("Action réservée au président.");
    } else {
      alert("Erreur : impossible de nettoyer le chat.");
    }
  } finally {
    btn.disabled = false;
  }
}

function bindClearChat() {
  const btn = document.getElementById("clearChatFab");
  if (!btn) return;
  btn.addEventListener("click", () => clearChat().catch(() => {}));
}

function setUnderlayBlurred(isBlurred) {
  const underlay = document.getElementById("roomUnderlay");
  if (underlay) underlay.classList.toggle("is-blurred", !!isBlurred);
}

function closeAllToolPanels() {
  document.querySelectorAll(".tool-panel").forEach((p) => {
    p.classList.remove("is-open");
    p.hidden = true;
  });
  const backdrop = document.getElementById("panelBackdrop");
  if (backdrop) backdrop.hidden = true;
  setUnderlayBlurred(false);
}

function openToolPanel(kind) {
  closeAiPanel();
  closeAllToolPanels();

  const map = {
    notes: "panelNotes",
    checklist: "panelChecklist",
    docs: "panelDocs",
  };
  const id = map[kind];
  if (!id) return;
  const panel = document.getElementById(id);
  const backdrop = document.getElementById("panelBackdrop");
  if (!panel || !backdrop) return;

  panel.hidden = false;
  backdrop.hidden = false;
  setUnderlayBlurred(true);
  window.setTimeout(() => {
    panel.classList.add("is-open");
    if (kind === "notes") {
      const ta = panel.querySelector('textarea[name="notes_md"]');
      if (ta) ta.focus();
    }
    if (kind === "checklist") {
      const inp = document.getElementById("checklistInput");
      if (inp) inp.focus();
    }
  }, 10);
}

function bindToolPanels() {
  document.querySelectorAll("[data-open-panel]").forEach((el) => {
    el.addEventListener("click", (e) => {
      e.preventDefault();
      const kind = el.getAttribute("data-open-panel");
      if (kind) openToolPanel(kind);
    });
  });

  document.querySelectorAll("[data-close-panel]").forEach((el) => {
    el.addEventListener("click", () => closeAllToolPanels());
  });

  const backdrop = document.getElementById("panelBackdrop");
  if (backdrop) backdrop.addEventListener("click", () => closeAllToolPanels());

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeAllToolPanels();
  });
}

function animateLeftFabs() {
  const buttons = Array.from(document.querySelectorAll(".left-fab"));
  if (!buttons.length) return;
  const start = performance.now();
  function tick(now) {
    const t = (now - start) / 1000;
    buttons.forEach((btn, idx) => {
      const y = Math.sin(t * 1.2 + idx * 0.7) * 3.2;
      btn.style.transform = `translateY(${y.toFixed(2)}px)`;
    });
    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
}

(function init() {
  const composer = document.getElementById("composer");
  const input = document.getElementById("chatInput");
  if (composer) {
    window.setTimeout(() => composer.classList.add("is-ready"), 80);
  }
  if (composer && input) {
    input.addEventListener("focus", () => composer.classList.add("is-focused"));
    input.addEventListener("blur", () => composer.classList.remove("is-focused"));
  }
  bindChat();
  bindMessageMetaToggle();
  bindChecklist();
  bindPresence();
  bindMentions();
  bindDocsViewer();
  bindAi();
  bindClearChat();
  bindToolPanels();
  animateLeftFabs();
})();
