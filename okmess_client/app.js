(() => {
  'use strict';

  const LS = {
    API: 'okmess_api_base',
    TOKEN: 'okmess_token',
    THEME: 'okmess_theme',
    PUB: 'okmess_public_key_spki',
    PRIV: 'okmess_private_key_pkcs8',
  };

  const EMOJIS = ['😀', '😃', '😂', '🤣', '😊', '😍', '😘', '🤔', '😋', '😭', '😡', '👍', '🙏', '🎉', '🔥', '❤️'];
  const STICKERS = ['🙂', '🔥', '🎉', '💼', '🛠', '❤️', '👍', '😂'];

  const state = {
    apiBase: '',
    token: localStorage.getItem(LS.TOKEN) || '',
    me: null,
    users: [],
    groups: [],
    activeUserId: null,
    activeGroupId: null,
    messages: new Map(),
    groupMessages: new Map(),
    groupCall: {
      active: false,
      groupId: null,
      isVideo: false,
      peers: new Map(),
      localStream: null,
      muted: false,
      videoEnabled: false,
      remoteVideoByUser: new Map(),
    },
    ws: null,
    reconnectTimer: null,
    typingTimer: null,
    keyPair: null,
    mediaRecorder: null,
    recordChunks: [],
    recordStartAt: 0,
    recordTicker: null,
    localStream: null,
    peer: null,
    callTimer: null,
    callSeconds: 0,
    confirmCb: null,
    callPeerId: null,
    outgoingCall: false,
    callVideoEnabled: false,
    micEnabled: true,
    incomingCallUI: null,
    usersSyncTimer: null,
    pendingIce: [],
    inCall: false,
    callConnectedNotified: false,
    callQuality: 'auto',
    autoQualityMonitor: null,
    callMinimized: false,
    remoteStream: null,
    remoteVideoEnabled: null,
    screenShare: {
      active: false,
      stream: null,
      track: null,
      previousTrack: null,
      switching: false,
    },
  };

  const $ = (id) => document.getElementById(id);
  const el = {
    loginScreen: $('loginScreen'),
    nickInput: $('nickInput'),
    loginBtn: $('loginBtn'),
    loginError: $('loginError'),
    appContainer: $('appContainer'),
    sidebar: $('sidebar'),
    searchInput: $('searchInput'),
    userList: $('userList'),
    myAvatar: $('myAvatar'),
    myName: $('myName'),
    myProfile: $('myProfile'),
    chatArea: $('chatArea'),
    chatPlaceholder: $('chatPlaceholder'),
    chatHeader: $('chatHeader'),
    chatAvatar: $('chatAvatar'),
    chatName: $('chatName'),
    chatStatus: $('chatStatus'),
    messagesArea: $('messagesArea'),
    chatInputArea: $('chatInputArea'),
    chatInputRow: $('chatInputRow'),
    msgInput: $('msgInput'),
    sendBtn: $('sendBtn'),
    settingsOverlay: $('settingsOverlay'),
    settingsBtn: $('settingsBtn'),
    createGroupTopBtn: $('createGroupTopBtn'),
    groupSettingsBtn: null,
    settingsClose: $('settingsClose'),
    settNick: $('settNick'),
    settBio: $('settBio'),
    settStatus: $('settStatus'),
    saveSettings: $('saveSettings'),
    themeDark: $('themeDark'),
    themeLight: $('themeLight'),
    callOverlay: $('callOverlay'),
    callAvatar: $('callAvatar'),
    callName: $('callName'),
    callStatusText: $('callStatusText'),
    callTimer: $('callTimer'),
    callMute: $('callMute'),
    callVideo: $('callVideo'),
    callEnd: $('callEnd'),
    callQuality: null,
    callMinimize: null,
    callMiniPanel: null,
    callMiniText: null,
    callMiniTimer: null,
    callMiniExpand: null,
    callMiniMute: null,
    callMiniVideo: null,
    callMiniShare: null,
    callMiniEnd: null,
    callShare: null,
    callShareBadge: null,
    callMiniShareBadge: null,
    voiceCallBtn: $('voiceCallBtn'),
    videoCallBtn: $('videoCallBtn'),
    backBtn: $('backBtn'),
    attachBtn: $('attachBtn'),
    voiceBtn: $('voiceBtn'),
    voiceRecording: $('voiceRecording'),
    recTimer: $('recTimer'),
    recCancel: $('recCancel'),
    recSend: $('recSend'),
    confirmOverlay: $('confirmOverlay'),
    confirmText: $('confirmText'),
    confirmCancel: $('confirmCancel'),
    confirmOk: $('confirmOk'),
    toast: $('toast'),
  };

  const avatarInput = document.createElement('input');
  avatarInput.type = 'file';
  avatarInput.accept = 'image/*';
  avatarInput.style.display = 'none';
  document.body.appendChild(avatarInput);
  const groupAvatarInput = document.createElement('input');
  groupAvatarInput.type = 'file';
  groupAvatarInput.accept = 'image/*';
  groupAvatarInput.style.display = 'none';
  document.body.appendChild(groupAvatarInput);

  const attachInput = document.createElement('input');
  attachInput.type = 'file';
  attachInput.style.display = 'none';
  document.body.appendChild(attachInput);
  let loginPasswordInput = null;

  function esc(v) {
    const d = document.createElement('div');
    d.textContent = String(v ?? '');
    return d.innerHTML;
  }

  function initials(v) {
    return (v || '?').trim().slice(0, 2).toUpperCase();
  }

  function hashColor(seed) {
    let h = 0;
    for (let i = 0; i < seed.length; i += 1) h = ((h << 5) - h) + seed.charCodeAt(i);
    return `hsl(${Math.abs(h) % 360},65%,55%)`;
  }

  function toast(text, ms = 2500) {
    el.toast.textContent = text;
    el.toast.classList.add('show');
    setTimeout(() => el.toast.classList.remove('show'), ms);
  }

  function showConfirm(text, onOk, okText = 'Удалить', cancelText = 'Отмена') {
    el.confirmText.textContent = text;
    if (el.confirmOk) el.confirmOk.textContent = okText;
    if (el.confirmCancel) el.confirmCancel.textContent = cancelText;
    state.confirmCb = onOk;
    el.confirmOverlay.classList.add('active');
  }

  function setTheme(theme) {
    if (theme === 'light') {
      document.documentElement.classList.add('light');
      el.themeLight.classList.add('active');
      el.themeDark.classList.remove('active');
    } else {
      document.documentElement.classList.remove('light');
      el.themeDark.classList.add('active');
      el.themeLight.classList.remove('active');
    }
    localStorage.setItem(LS.THEME, theme);
    syncThemeColorMeta(theme);
  }

  function syncThemeColorMeta(theme) {
    let meta = document.querySelector('meta[name="theme-color"]');
    if (!meta) {
      meta = document.createElement('meta');
      meta.setAttribute('name', 'theme-color');
      document.head.appendChild(meta);
    }
    meta.setAttribute('content', theme === 'light' ? '#e8eef5' : '#0f141b');
  }

  async function toggleFullscreen() {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else {
        await document.documentElement.requestFullscreen();
      }
    } catch {}
  }

  async function askApiBase() {
    const normalize = (v) => String(v || '').trim().replace(/\/+$/, '');
    const saved = normalize(localStorage.getItem(LS.API));
    const origin = normalize(location.origin);

    if (origin && !origin.startsWith('file://') && /^https?:\/\//i.test(origin)) {
      localStorage.setItem(LS.API, origin);
      return origin;
    }

    let candidate = saved;
    while (true) {
      if (/^https?:\/\//i.test(candidate)) {
        localStorage.setItem(LS.API, candidate);
        return candidate;
      }
      const entered = window.prompt(
        'Введите адрес сервера (http:// или https://)',
        candidate || saved || 'http://127.0.0.1:5000'
      );
      if (!entered) throw new Error('Не задан адрес сервера');
      candidate = normalize(entered);
      if (!/^https?:\/\//i.test(candidate)) {
        window.alert('Адрес должен начинаться с http:// или https://');
      }
    }
  }

  async function api(path, opts = {}) {
    const headers = { ...(opts.headers || {}) };
    if (state.token) headers.Authorization = `Bearer ${state.token}`;
    if (!(opts.body instanceof FormData) && opts.body && !headers['Content-Type']) {
      headers['Content-Type'] = 'application/json';
    }

    const res = await fetch(`${state.apiBase}${path}`, { ...opts, headers });
    const text = await res.text();
    const payload = text ? JSON.parse(text) : {};
    if (!res.ok) throw new Error(payload.error || `HTTP ${res.status}`);
    return payload;
  }

  async function ensureKeys() {
    let pub = localStorage.getItem(LS.PUB);
    let priv = localStorage.getItem(LS.PRIV);
    if (!pub || !priv) {
      const kp = await crypto.subtle.generateKey(
        { name: 'RSA-OAEP', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
        true,
        ['encrypt', 'decrypt']
      );
      const spki = await crypto.subtle.exportKey('spki', kp.publicKey);
      const pkcs8 = await crypto.subtle.exportKey('pkcs8', kp.privateKey);
      pub = btoa(String.fromCharCode(...new Uint8Array(spki)));
      priv = btoa(String.fromCharCode(...new Uint8Array(pkcs8)));
      localStorage.setItem(LS.PUB, pub);
      localStorage.setItem(LS.PRIV, priv);
    }
    const privBytes = Uint8Array.from(atob(priv), (c) => c.charCodeAt(0));
    const imported = await crypto.subtle.importKey('pkcs8', privBytes.buffer, { name: 'RSA-OAEP', hash: 'SHA-256' }, false, ['decrypt']);
    state.keyPair = { publicKeySpki: pub, privateKey: imported };
  }

  async function rsaEncrypt(spkiB64, bytes) {
    const spki = Uint8Array.from(atob(spkiB64), (c) => c.charCodeAt(0));
    const pubKey = await crypto.subtle.importKey('spki', spki.buffer, { name: 'RSA-OAEP', hash: 'SHA-256' }, false, ['encrypt']);
    const encrypted = await crypto.subtle.encrypt({ name: 'RSA-OAEP' }, pubKey, bytes);
    return btoa(String.fromCharCode(...new Uint8Array(encrypted)));
  }

  async function encryptText(text, peerPublicKey) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const aes = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
    const aesRaw = await crypto.subtle.exportKey('raw', aes);
    const cipher = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, aes, new TextEncoder().encode(text));
    return {
      scheme: 'e2ee-rsa-aes256gcm',
      iv: btoa(String.fromCharCode(...iv)),
      ciphertext: btoa(String.fromCharCode(...new Uint8Array(cipher))),
      encryptedKey: await rsaEncrypt(peerPublicKey, aesRaw),
      encryptedKeySelf: await rsaEncrypt(state.keyPair.publicKeySpki, aesRaw),
    };
  }

  async function decryptText(payload, senderId) {
    if (!payload || payload.scheme !== 'e2ee-rsa-aes256gcm') return payload?.text || '';
    try {
      const keyB64 = senderId === state.me.id ? payload.encryptedKeySelf : payload.encryptedKey;
      const encryptedKey = Uint8Array.from(atob(keyB64), (c) => c.charCodeAt(0));
      const aesRaw = await crypto.subtle.decrypt({ name: 'RSA-OAEP' }, state.keyPair.privateKey, encryptedKey);
      const aes = await crypto.subtle.importKey('raw', aesRaw, { name: 'AES-GCM' }, false, ['decrypt']);
      const iv = Uint8Array.from(atob(payload.iv), (c) => c.charCodeAt(0));
      const cipher = Uint8Array.from(atob(payload.ciphertext), (c) => c.charCodeAt(0));
      const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, aes, cipher);
      return new TextDecoder().decode(plain);
    } catch {
      return '[Encrypted message]';
    }
  }

  function wsUrl() {
    return `${state.apiBase.replace(/^http/, 'ws')}/ws?token=${encodeURIComponent(state.token)}`;
  }

  function wsSend(msg) {
    if (state.ws && state.ws.readyState === WebSocket.OPEN) state.ws.send(JSON.stringify(msg));
  }

  function peerId(msg) {
    return msg.senderId === state.me.id ? msg.recipientId : msg.senderId;
  }

  function putMessage(msg) {
    const pid = peerId(msg);
    const arr = state.messages.get(pid) || [];
    if (!arr.find((x) => x.id === msg.id)) {
      arr.push(msg);
      state.messages.set(pid, arr);
    }
  }

  function mutateMessage(id, mutator) {
    for (const [pid, arr] of state.messages.entries()) {
      const idx = arr.findIndex((x) => x.id === id);
      if (idx >= 0) {
        arr[idx] = mutator(arr[idx]);
        state.messages.set(pid, arr);
        return;
      }
    }
  }

  function putGroupMessage(msg) {
    const arr = state.groupMessages.get(msg.groupId) || [];
    if (!arr.find((x) => x.id === msg.id)) {
      arr.push(msg);
      state.groupMessages.set(msg.groupId, arr);
    }
  }

  function mutateGroupMessage(groupId, id, mutator) {
    const arr = state.groupMessages.get(groupId) || [];
    const idx = arr.findIndex((x) => x.id === id);
    if (idx >= 0) {
      arr[idx] = mutator(arr[idx]);
      state.groupMessages.set(groupId, arr);
    }
  }

  function connectWs() {
    if (!state.token) return;
    if (state.ws) state.ws.close();
    state.ws = new WebSocket(wsUrl());

    state.ws.onmessage = async (event) => {
      const data = JSON.parse(event.data);
      if (data.type === 'chat.new') {
        putMessage(data.message);
        if (state.activeUserId === peerId(data.message)) await renderMessages();
        renderUsers();
      } else if (data.type === 'group.chat.new') {
        putGroupMessage(data.message);
        if (state.activeGroupId === data.message.groupId) await renderMessages();
        renderUsers(el.searchInput.value);
      } else if (data.type === 'chat.edited') {
        mutateMessage(data.messageId, (m) => ({ ...m, payload: data.payload, editedAt: data.editedAt }));
        await renderMessages();
      } else if (data.type === 'group.chat.edited') {
        mutateGroupMessage(data.groupId, data.messageId, (m) => ({ ...m, payload: data.payload, editedAt: data.editedAt }));
        if (state.activeGroupId === data.groupId) await renderMessages();
      } else if (data.type === 'chat.deleted') {
        mutateMessage(data.messageId, (m) => ({ ...m, deletedAt: data.deletedAt }));
        await renderMessages();
      } else if (data.type === 'group.chat.deleted') {
        mutateGroupMessage(data.groupId, data.messageId, (m) => ({ ...m, deletedAt: data.deletedAt }));
        if (state.activeGroupId === data.groupId) await renderMessages();
      } else if (data.type === 'presence.update') {
        const user = state.users.find((u) => u.id === data.userId);
        if (user) {
          user.online = data.online;
          user.presence = data.presence;
          if (state.activeUserId === user.id) updateChatStatus(user);
          renderUsers(el.searchInput.value);
        }
      } else if (data.type === 'presence.user-updated') {
        const idx = state.users.findIndex((u) => u.id === data.user.id);
        if (idx >= 0) state.users[idx] = data.user;
        renderUsers(el.searchInput.value);
      } else if (data.type === 'users.changed') {
        await loadUsers();
      } else if (data.type === 'groups.changed') {
        await loadGroups();
      } else if (data.type === 'call.status') {
        if (state.groupCall.active) return;
        const samePeer = !state.callPeerId || state.callPeerId === data.fromUserId;
        const hasActiveCall = Boolean(state.callPeerId);
        if (data.status === 'idle' && hasActiveCall && samePeer) {
          endCall(true);
        } else if (samePeer && data.status === 'in_call') {
          setCallStatusText(callModeLabel(state.callVideoEnabled));
        }
      } else if (data.type === 'call.end') {
        if (state.groupCall.active) return;
        const samePeer = !state.callPeerId || state.callPeerId === data.fromUserId;
        if (state.callPeerId && samePeer) {
          endCall(true);
        }
      } else if (data.type === 'call.video') {
        if (state.callPeerId === data.fromUserId) {
          state.remoteVideoEnabled = Boolean(data.enabled);
          refreshRemoteMedia();
        }
      } else if (data.type === 'group.call.participants') {
        await handleGroupCallParticipants(data);
      } else if (data.type === 'group.call.user-joined') {
        await handleGroupCallUserJoined(data);
      } else if (data.type === 'group.call.user-left') {
        handleGroupCallUserLeft(data);
      } else if (data.type === 'group.call.video') {
        handleGroupCallVideo(data);
      } else if (['group.signal.offer', 'group.signal.answer', 'group.signal.ice'].includes(data.type)) {
        await handleGroupSignal(data);
      } else if (['signal.offer', 'signal.answer', 'signal.ice'].includes(data.type)) {
        await handleSignal(data);
      }
    };

    state.ws.onclose = () => {
      clearTimeout(state.reconnectTimer);
      state.reconnectTimer = setTimeout(connectWs, 2500);
    };
  }

  async function loadUsers() {
    const payload = await api('/api/users');
    const prevActive = state.activeUserId;
    const prevMessages = state.messages;
    state.users = payload.users;
    state.messages = prevMessages;
    if (prevActive && !state.users.find((u) => u.id === prevActive)) {
      state.activeUserId = null;
      el.chatPlaceholder.style.display = 'flex';
      el.chatHeader.style.display = 'none';
      el.messagesArea.style.display = 'none';
      el.chatInputArea.style.display = 'none';
    }
    renderUsers();
  }

  async function loadGroups() {
    const payload = await api('/api/groups');
    state.groups = payload.groups || [];
    if (state.activeGroupId && !state.groups.find((g) => g.id === state.activeGroupId)) {
      state.activeGroupId = null;
      el.chatPlaceholder.style.display = 'flex';
      el.chatHeader.style.display = 'none';
      el.messagesArea.style.display = 'none';
      el.chatInputArea.style.display = 'none';
    }
    renderUsers(el.searchInput.value);
  }

  function renderUsers(filter = '') {
    const q = filter.trim().toLowerCase();
    const groups = state.groups
      .filter((g) => g.name.toLowerCase().includes(q))
      .sort((a, b) => a.name.localeCompare(b.name));
    const users = state.users
      .filter((u) => u.username.toLowerCase().includes(q))
      .sort((a, b) => Number(b.online) - Number(a.online) || a.username.localeCompare(b.username));

    el.userList.innerHTML = '';
    groups.forEach((g) => {
      const arr = state.groupMessages.get(g.id) || [];
      const last = arr[arr.length - 1];
      const preview = last ? (last.msgType === 'file' ? '📎 Файл' : last.msgType === 'voice' ? '🎤 Голосовое' : last.msgType === 'sticker' ? '🎉 Стикер' : 'Сообщение') : 'Группа';
      const gAvatarStyle = g.avatarUrl
        ? `background:center/cover no-repeat url('${state.apiBase}${g.avatarUrl}')`
        : 'background:linear-gradient(135deg,#4f7a9b,#3f5f7a)';
      const gAvatarText = g.avatarUrl ? '' : '👥';
      const item = document.createElement('div');
      item.className = `user-item${state.activeGroupId === g.id ? ' active' : ''}`;
      item.innerHTML = `<div class="user-avatar" style="${gAvatarStyle}">${gAvatarText}</div>
        <div class="user-info"><div class="user-name">${esc(g.name)}</div><div class="user-preview">${esc(preview)}</div></div>`;
      item.onclick = () => openGroup(g.id);
      el.userList.appendChild(item);
    });

    users.forEach((u) => {
      const arr = state.messages.get(u.id) || [];
      const last = arr[arr.length - 1];
      const preview = last ? (last.msgType === 'file' ? '📎 Файл' : last.msgType === 'voice' ? '🎤 Голосовое' : last.msgType === 'sticker' ? '🎉 Стикер' : 'Сообщение') : 'Нет сообщений';
      const avatarText = u.avatarUrl ? '' : initials(u.username);
      const avatarStyle = u.avatarUrl
        ? `background:center/cover no-repeat url('${state.apiBase}${u.avatarUrl}')`
        : `background:linear-gradient(135deg,${hashColor(u.username)},${hashColor(u.username + 'z')})`;

      const item = document.createElement('div');
      item.className = `user-item${state.activeUserId === u.id && !state.activeGroupId ? ' active' : ''}`;
      item.innerHTML = `<div class="user-avatar" style="${avatarStyle}">${avatarText}<div class="status-dot ${u.online ? 'online' : 'offline'}"></div></div>
        <div class="user-info"><div class="user-name">${esc(u.username)}</div><div class="user-preview">${esc(preview)}</div></div>`;
      item.onclick = () => openChat(u.id);
      el.userList.appendChild(item);
    });
  }

  async function openChat(userId) {
    state.activeGroupId = null;
    state.activeUserId = userId;
    const user = state.users.find((u) => u.id === userId);
    if (!user) return;
    renderUsers(el.searchInput.value);

    el.chatPlaceholder.style.display = 'none';
    el.chatHeader.style.display = 'flex';
    el.messagesArea.style.display = 'flex';
    el.chatInputArea.style.display = 'block';
    el.messagesArea.style.opacity = '0.5';
    el.messagesArea.innerHTML = '<div style="text-align:center;color:var(--text-dim);padding:24px;font-size:13px;">Загрузка...</div>';
    el.chatName.textContent = user.username;
    el.chatAvatar.textContent = initials(user.username);
    el.chatAvatar.style.background = `linear-gradient(135deg,${hashColor(user.username)},${hashColor(user.username + 'z')})`;
    if (user.avatarUrl) {
      el.chatAvatar.textContent = '';
      el.chatAvatar.style.background = `center/cover no-repeat url('${state.apiBase}${user.avatarUrl}')`;
    }
    updateChatStatus(user);
    if (el.groupSettingsBtn) el.groupSettingsBtn.style.display = 'none';

    if (!state.messages.has(userId)) {
      const history = await api(`/api/messages/${userId}?limit=120`);
      state.messages.set(userId, history.messages);
    }

    await renderMessages();
    el.messagesArea.style.transition = 'opacity .18s ease';
    el.messagesArea.style.opacity = '1';
    renderUsers(el.searchInput.value);
    el.sidebar.classList.add('chat-open');
    el.chatArea.classList.add('active-chat');
  }

  async function openGroup(groupId) {
    state.activeUserId = null;
    state.activeGroupId = groupId;
    const group = state.groups.find((g) => g.id === groupId);
    if (!group) return;
    renderUsers(el.searchInput.value);

    el.chatPlaceholder.style.display = 'none';
    el.chatHeader.style.display = 'flex';
    el.messagesArea.style.display = 'flex';
    el.chatInputArea.style.display = 'block';
    el.messagesArea.style.opacity = '0.5';
    el.messagesArea.innerHTML = '<div style="text-align:center;color:var(--text-dim);padding:24px;font-size:13px;">Загрузка...</div>';
    el.chatName.textContent = group.name;
    if (group.avatarUrl) {
      el.chatAvatar.textContent = '';
      el.chatAvatar.style.background = `center/cover no-repeat url('${state.apiBase}${group.avatarUrl}')`;
    } else {
      el.chatAvatar.textContent = '👥';
      el.chatAvatar.style.background = 'linear-gradient(135deg,#4f7a9b,#3f5f7a)';
    }
    el.chatStatus.textContent = `${group.members?.length || 0} участников`;
    ensureGroupHeaderControls();
    if (el.groupSettingsBtn) el.groupSettingsBtn.style.display = 'inline-flex';

    if (!state.groupMessages.has(groupId)) {
      const history = await api(`/api/group-messages/${groupId}?limit=120`);
      state.groupMessages.set(groupId, history.messages || []);
    }

    await renderMessages();
    el.messagesArea.style.transition = 'opacity .18s ease';
    el.messagesArea.style.opacity = '1';
    renderUsers(el.searchInput.value);
    el.sidebar.classList.add('chat-open');
    el.chatArea.classList.add('active-chat');
  }

  function updateChatStatus(user) {
    const p = user.presence || {};
    if (p.callStatus === 'in_call') return void (el.chatStatus.textContent = 'В звонке');
    if (p.recordingTo === state.me.id) return void (el.chatStatus.textContent = 'Записывает голосовое');
    if (p.typingTo === state.me.id) {
      el.chatStatus.innerHTML = 'Печатает <div class="typing-indicator"><span></span><span></span><span></span></div>';
      return;
    }
    el.chatStatus.textContent = user.online ? 'Online' : 'Offline';
  }

  async function renderMessages() {
    const isGroup = Boolean(state.activeGroupId);
    const pid = isGroup ? state.activeGroupId : state.activeUserId;
    if (!pid) return;
    const msgs = isGroup ? (state.groupMessages.get(pid) || []) : (state.messages.get(pid) || []);
    el.messagesArea.innerHTML = '';
    if (!msgs.length) {
      el.messagesArea.innerHTML = '<div style="text-align:center;color:var(--text-dim);padding:40px;font-size:14px;">Начните общение прямо сейчас</div>';
      return;
    }

    for (const m of msgs) {
      const own = m.senderId === state.me.id;
      const group = document.createElement('div');
      group.className = `msg-group ${own ? 'own' : 'other'}`;
      const bubble = document.createElement('div');
      bubble.className = 'msg-bubble';

      let body = '';
      if (!own) {
        const sender = state.users.find((u) => u.id === m.senderId);
        if (isGroup) body += `<div class="msg-sender">${esc(sender?.username || 'Участник')}</div>`;
      }

      if (m.deletedAt) body += '<div class="msg-text"><i>Сообщение удалено</i></div>';
      else if (m.msgType === 'text') body += `<div class="msg-text">${esc(await decryptText(m.payload, m.senderId))}</div>`;
      else if (m.msgType === 'sticker') body += `<div class="msg-text" style="font-size:30px;line-height:1;">${esc(m.payload?.sticker || '🙂')}</div>`;
      else if (m.msgType === 'file') body += `<a class="file-attach" href="${state.apiBase}${m.payload?.url || '#'}" target="_blank" rel="noopener"><div class="file-icon"><i class="fas fa-file"></i></div><div class="file-info"><div class="file-name">${esc(m.payload?.name || 'file')}</div><div class="file-size">${esc(String(m.payload?.size || ''))}</div></div></a>`;
      else if (m.msgType === 'voice') body += `<audio controls preload="none" src="${state.apiBase}${m.payload?.url || '#'}" style="max-width:260px;"></audio>`;

      body += `<div class="msg-footer"><span class="msg-time">${new Date(m.createdAt).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}</span>${m.editedAt ? '<span class="msg-edited">ред.</span>' : ''}</div>`;
      if (own && !m.deletedAt) {
        body += `<div class="msg-actions">${m.msgType === 'text' ? '<button class="msg-action-btn" data-action="edit"><i class="fas fa-pen"></i></button>' : ''}<button class="msg-action-btn delete" data-action="delete"><i class="fas fa-trash"></i></button></div>`;
      }
      bubble.innerHTML = body;

      if (own && !m.deletedAt) {
        bubble.querySelectorAll('[data-action]').forEach((btn) => {
          btn.addEventListener('click', async (ev) => {
            ev.stopPropagation();
            const action = btn.getAttribute('data-action');
            if (action === 'delete') {
              if (isGroup) return showConfirm('Удалить это сообщение?', () => wsSend({ type: 'group.chat.delete', messageId: m.id }));
              return showConfirm('Удалить это сообщение?', () => wsSend({ type: 'chat.delete', messageId: m.id }));
            }
            if (action === 'edit') {
              const cur = await decryptText(m.payload, m.senderId);
              const next = window.prompt('Новое сообщение:', cur);
              if (!next || !next.trim()) return;
              if (isGroup) {
                wsSend({ type: 'group.chat.edit', messageId: m.id, payload: { text: next.trim() } });
              } else {
                const peer = state.users.find((u) => u.id === state.activeUserId);
                const payload = peer?.publicKey
                  ? await encryptText(next.trim(), peer.publicKey)
                  : { text: next.trim() };
                wsSend({ type: 'chat.edit', messageId: m.id, payload });
              }
            }
          });
        });
      }

      group.appendChild(bubble);
      el.messagesArea.appendChild(group);
    }
    el.messagesArea.scrollTop = el.messagesArea.scrollHeight;
  }

  async function sendTextMessage(text) {
    if (state.activeGroupId) {
      wsSend({ type: 'group.chat.send', groupId: state.activeGroupId, msgType: 'text', payload: { text } });
      return;
    }
    if (!state.activeUserId) return;
    const peer = state.users.find((u) => u.id === state.activeUserId);
    if (!peer) return;
    const payload = peer?.publicKey
      ? await encryptText(text, peer.publicKey)
      : { text };
    wsSend({ type: 'chat.send', toUserId: peer.id, msgType: 'text', payload });
  }

  async function sendSticker(sticker) {
    if (state.activeGroupId) {
      wsSend({ type: 'group.chat.send', groupId: state.activeGroupId, msgType: 'sticker', payload: { sticker } });
      return;
    }
    if (!state.activeUserId) return;
    wsSend({ type: 'chat.send', toUserId: state.activeUserId, msgType: 'sticker', payload: { sticker } });
  }

  async function uploadFile(file, voice = false, duration = '0:00') {
    if (!state.activeUserId && !state.activeGroupId) return;
    const chunkSize = 4 * 1024 * 1024;
    const init = await api('/api/files/init', { method: 'POST', body: JSON.stringify({ fileName: file.name, mimeType: file.type || 'application/octet-stream', totalSize: file.size, chunkSize }) });
    for (let i = 0; i < init.totalChunks; i += 1) {
      const start = i * chunkSize;
      const end = Math.min(file.size, start + chunkSize);
      const chunk = await file.slice(start, end).arrayBuffer();
      await fetch(`${state.apiBase}/api/files/chunk/${init.uploadId}?index=${i}`, { method: 'PUT', headers: { Authorization: `Bearer ${state.token}`, 'Content-Type': 'application/octet-stream' }, body: chunk });
    }
    const done = await api(`/api/files/complete/${init.uploadId}`, { method: 'POST' });
    if (state.activeGroupId) {
      wsSend({ type: 'group.chat.send', groupId: state.activeGroupId, msgType: voice ? 'voice' : 'file', fileId: done.file.id, payload: { url: done.file.url, name: done.file.name, size: done.file.size, mimeType: done.file.mimeType, duration } });
    } else {
      wsSend({ type: 'chat.send', toUserId: state.activeUserId, msgType: voice ? 'voice' : 'file', fileId: done.file.id, payload: { url: done.file.url, name: done.file.name, size: done.file.size, mimeType: done.file.mimeType, duration } });
    }
    toast(voice ? 'Голосовое отправлено' : 'Файл отправлен');
  }

  function setupEmojiStickers() {
    const eBtn = document.createElement('button');
    eBtn.className = 'icon-btn';
    eBtn.title = 'Emoji';
    eBtn.innerHTML = '<i class="far fa-smile"></i>';
    const sBtn = document.createElement('button');
    sBtn.className = 'icon-btn';
    sBtn.title = 'Стикеры';
    sBtn.innerHTML = '<i class="fas fa-icons"></i>';
    el.chatInputRow.querySelector('.input-actions').prepend(sBtn);
    el.chatInputRow.querySelector('.input-actions').prepend(eBtn);

    const mkPanel = () => {
      const p = document.createElement('div');
      p.className = 'glass';
      p.style.cssText = 'display:none;position:absolute;bottom:76px;left:20px;padding:10px;border-radius:12px;z-index:30;max-width:260px;flex-wrap:wrap;gap:6px;';
      return p;
    };
    const ePanel = mkPanel();
    EMOJIS.forEach((emo) => {
      const b = document.createElement('button');
      b.className = 'icon-btn';
      b.textContent = emo;
      b.onclick = () => { el.msgInput.value += emo; el.msgInput.focus(); ePanel.style.display = 'none'; };
      ePanel.appendChild(b);
    });
    const sPanel = mkPanel();
    STICKERS.forEach((st) => {
      const b = document.createElement('button');
      b.className = 'icon-btn';
      b.style.fontSize = '24px';
      b.textContent = st;
      b.onclick = () => { sendSticker(st); sPanel.style.display = 'none'; };
      sPanel.appendChild(b);
    });
    el.chatInputArea.appendChild(ePanel);
    el.chatInputArea.appendChild(sPanel);
    eBtn.onclick = () => { sPanel.style.display = 'none'; ePanel.style.display = ePanel.style.display === 'none' ? 'flex' : 'none'; };
    sBtn.onclick = () => { ePanel.style.display = 'none'; sPanel.style.display = sPanel.style.display === 'none' ? 'flex' : 'none'; };
  }

  async function startRecord() {
    if (!state.activeUserId && !state.activeGroupId) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mime = (window.MediaRecorder && MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported('audio/webm;codecs=opus'))
        ? 'audio/webm;codecs=opus'
        : 'audio/webm';
      state.mediaRecorder = new MediaRecorder(stream, { mimeType: mime });
      state.recordChunks = [];
      state.recordStartAt = Date.now();
      el.voiceRecording.classList.add('active');
      el.chatInputRow.style.display = 'none';
      if (state.activeUserId) wsSend({ type: 'presence.recording', toUserId: state.activeUserId, isRecording: true });
      state.mediaRecorder.ondataavailable = (e) => { if (e.data.size > 0) state.recordChunks.push(e.data); };
      state.mediaRecorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        el.voiceRecording.classList.remove('active');
        el.chatInputRow.style.display = 'flex';
        if (state.activeUserId) wsSend({ type: 'presence.recording', toUserId: state.activeUserId, isRecording: false });
      };
      state.mediaRecorder.start(250);
      state.recordTicker = setInterval(() => {
        const sec = Math.floor((Date.now() - state.recordStartAt) / 1000);
        el.recTimer.textContent = `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
      }, 200);
    } catch {
      toast('Нет доступа к микрофону');
    }
  }

  async function stopRecord(send) {
    if (!state.mediaRecorder) return;
    clearInterval(state.recordTicker);
    const rec = state.mediaRecorder;
    state.mediaRecorder = null;
    rec.stop();
    if (!send) return;
    const blob = new Blob(state.recordChunks, { type: 'audio/webm' });
    const sec = Math.floor((Date.now() - state.recordStartAt) / 1000);
    const file = new File([blob], `voice_${Date.now()}.webm`, { type: 'audio/webm' });
    await uploadFile(file, true, `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`);
  }

  function popBtn(btn) {
    btn.classList.remove('ok-pop');
    void btn.offsetWidth;
    btn.classList.add('ok-pop');
  }

  function startCallTimer() {
    clearInterval(state.callTimer);
    state.callSeconds = 0;
    el.callTimer.style.display = 'block';
    el.callTimer.textContent = '0:00';
    state.callTimer = setInterval(() => {
      state.callSeconds += 1;
      const v = `${Math.floor(state.callSeconds / 60)}:${String(state.callSeconds % 60).padStart(2, '0')}`;
      el.callTimer.textContent = v;
      if (el.callMiniTimer) el.callMiniTimer.textContent = v;
    }, 1000);
  }

  function callModeLabel(isVideo) {
    return isVideo ? 'Видеозвонок' : 'Голосовой звонок';
  }

  function setCallStatusText(text) {
    el.callStatusText.textContent = text;
    if (el.callMiniText) el.callMiniText.textContent = text;
  }

  function updateMiniCallVisibility() {
    if (!el.callMiniPanel) return;
    const hasCall = Boolean(state.callPeerId) || Boolean(state.groupCall.active);
    if (hasCall && state.callMinimized) el.callMiniPanel.classList.add('active');
    else el.callMiniPanel.classList.remove('active');
  }

  function setCallMinimized(minimized) {
    state.callMinimized = Boolean(minimized);
    if (state.callMinimized) el.callOverlay.classList.remove('active');
    else if (state.callPeerId || state.groupCall.active) el.callOverlay.classList.add('active');
    updateMiniCallVisibility();
  }

  function videoProfile(mode) {
    if (mode === 'low') return { width: 640, height: 360, fps: 20, bitrate: 350_000 };
    if (mode === 'high') return { width: 1280, height: 720, fps: 30, bitrate: 1_500_000 };
    return { width: 960, height: 540, fps: 24, bitrate: 800_000 };
  }

  function ensureCallUiEnhancements() {
    const actions = el.callOverlay?.querySelector('.call-actions');
    if (actions && !document.getElementById('callQuality')) {
      const quality = document.createElement('select');
      quality.id = 'callQuality';
      quality.className = 'call-quality-select';
      quality.innerHTML = `
        <option value="auto">Качество: авто</option>
        <option value="low">Качество: низкое</option>
        <option value="medium">Качество: среднее</option>
        <option value="high">Качество: высокое</option>
      `;
      actions.prepend(quality);
      el.callQuality = quality;
    } else {
      el.callQuality = $('callQuality');
    }

    if (actions && !document.getElementById('callMinimize')) {
      const btn = document.createElement('button');
      btn.id = 'callMinimize';
      btn.className = 'call-action-btn mute';
      btn.title = 'Свернуть';
      btn.innerHTML = '<i class="fas fa-window-minimize"></i>';
      actions.prepend(btn);
      el.callMinimize = btn;
    } else {
      el.callMinimize = $('callMinimize');
    }

    if (actions && !document.getElementById('callShare')) {
      const btn = document.createElement('button');
      btn.id = 'callShare';
      btn.className = 'call-action-btn mute';
      btn.title = 'Демонстрация экрана';
      btn.innerHTML = '<i class="fas fa-display"></i>';
      actions.prepend(btn);
      el.callShare = btn;
    } else {
      el.callShare = $('callShare');
    }

    if (el.callOverlay && !document.getElementById('callShareBadge')) {
      const badge = document.createElement('div');
      badge.id = 'callShareBadge';
      badge.className = 'call-share-badge';
      badge.textContent = 'Вы демонстрируете экран';
      el.callOverlay.appendChild(badge);
      el.callShareBadge = badge;
    } else {
      el.callShareBadge = $('callShareBadge');
    }

    if (!document.getElementById('callMiniPanel')) {
      const mini = document.createElement('div');
      mini.id = 'callMiniPanel';
      mini.className = 'call-mini-panel glass';
      mini.innerHTML = `
        <div class="call-mini-main">
          <div class="call-mini-text" id="callMiniText">Звонок</div>
          <div class="call-mini-share-badge" id="callMiniShareBadge">Экран: включен</div>
          <div class="call-mini-timer" id="callMiniTimer">0:00</div>
        </div>
        <div class="call-mini-actions">
          <button class="call-action-btn mute" id="callMiniExpand" title="Открыть"><i class="fas fa-expand"></i></button>
          <button class="call-action-btn mute" id="callMiniMute" title="Микрофон"><i class="fas fa-microphone"></i></button>
          <button class="call-action-btn video-toggle" id="callMiniVideo" title="Камера"><i class="fas fa-video"></i></button>
          <button class="call-action-btn mute" id="callMiniShare" title="Экран"><i class="fas fa-display"></i></button>
          <button class="call-action-btn end-call" id="callMiniEnd" title="Завершить"><i class="fas fa-phone-slash"></i></button>
        </div>
      `;
      document.body.appendChild(mini);
    }

    el.callMiniPanel = $('callMiniPanel');
    el.callMiniText = $('callMiniText');
    el.callMiniShareBadge = $('callMiniShareBadge');
    el.callMiniTimer = $('callMiniTimer');
    el.callMiniExpand = $('callMiniExpand');
    el.callMiniMute = $('callMiniMute');
    el.callMiniVideo = $('callMiniVideo');
    el.callMiniShare = $('callMiniShare');
    el.callMiniEnd = $('callMiniEnd');

    if (el.callQuality) el.callQuality.value = state.callQuality;
  }

  function markCallConnected() {
    setCallStatusText(callModeLabel(state.callVideoEnabled));
    if (!state.inCall) startCallTimer();
    state.inCall = true;
    if (state.callPeerId && !state.callConnectedNotified) {
      wsSend({ type: 'call.status', toUserId: state.callPeerId, status: 'in_call' });
      state.callConnectedNotified = true;
    }
  }

  function applyCallButtonStates() {
    const micOn = state.groupCall.active ? !state.groupCall.muted : state.micEnabled;
    const videoOn = state.groupCall.active ? state.groupCall.videoEnabled : state.callVideoEnabled;
    const sharing = state.screenShare.active;
    el.callMute.classList.toggle('active-toggle', !micOn);
    el.callVideo.classList.toggle('active-toggle', !videoOn);
    if (el.callShare) el.callShare.classList.toggle('active-toggle', sharing);
    el.callVideo.title = videoOn ? 'Выключить камеру' : 'Включить камеру';
    el.callMute.title = micOn ? 'Выключить микрофон' : 'Включить микрофон';
    if (el.callShare) el.callShare.title = sharing ? 'Остановить демонстрацию' : 'Демонстрация экрана';
    if (el.callMiniMute) el.callMiniMute.classList.toggle('active-toggle', !micOn);
    if (el.callMiniVideo) el.callMiniVideo.classList.toggle('active-toggle', !videoOn);
    if (el.callMiniShare) el.callMiniShare.classList.toggle('active-toggle', sharing);
    if (el.callShareBadge) el.callShareBadge.classList.toggle('active', sharing);
    if (el.callMiniShareBadge) el.callMiniShareBadge.classList.toggle('active', sharing);
  }

  function streamHasActiveVideo(stream) {
    if (!stream?.getVideoTracks) return false;
    const tracks = stream.getVideoTracks();
    if (!tracks.length) return false;
    return tracks.some((t) => t.readyState === 'live' && !t.muted && t.enabled);
  }

  function refreshRemoteMedia() {
    if (!state.remoteStream) return;
    attachRemoteStream(state.remoteStream);
  }

  function attachRemoteStream(stream) {
    state.remoteStream = stream;
    const remoteTracks = stream.getVideoTracks ? stream.getVideoTracks() : [];
    remoteTracks.forEach((track) => {
      track.onmute = () => refreshRemoteMedia();
      track.onunmute = () => refreshRemoteMedia();
      track.onended = () => refreshRemoteMedia();
    });

    const useVideo = state.remoteVideoEnabled === false ? false : streamHasActiveVideo(stream);
    let media = document.getElementById('remoteMedia');
    const needReplace = media && ((useVideo && media.tagName !== 'VIDEO') || (!useVideo && media.tagName !== 'AUDIO'));
    if (needReplace) {
      if (media.tagName === 'VIDEO' && !useVideo) {
        media.classList.add('ok-slide-right');
      }
      media.remove();
      media = null;
    }
    if (!media) {
      media = document.createElement(useVideo ? 'video' : 'audio');
      media.id = 'remoteMedia';
      media.autoplay = true;
      if (!useVideo) media.style.display = 'none';
      if (useVideo) {
        media.playsInline = true;
        media.style.width = 'min(80vw, 960px)';
        media.style.maxHeight = '70vh';
        media.style.objectFit = 'cover';
        media.style.borderRadius = '12px';
        media.style.border = '1px solid rgba(255,255,255,0.12)';
      }
      el.callOverlay.appendChild(media);
    }
    media.srcObject = stream;
    const tryPlay = () => {
      const p = media.play?.();
      if (p && typeof p.catch === 'function') p.catch(() => {});
    };
    media.onloadedmetadata = tryPlay;
    tryPlay();
  }

  function attachLocalPreview() {
    const stream = state.groupCall.active ? state.groupCall.localStream : state.localStream;
    const videoEnabled = state.groupCall.active ? state.groupCall.videoEnabled : state.callVideoEnabled;
    if (!stream || !videoEnabled || !stream.getVideoTracks().length) {
      removeLocalPreview();
      return;
    }
    let local = document.getElementById('localMedia');
    if (!local) {
      local = document.createElement('video');
      local.id = 'localMedia';
      local.autoplay = true;
      local.muted = true;
      local.playsInline = true;
      local.style.cssText = 'position:absolute;right:20px;bottom:100px;width:min(32vw,360px);height:min(20vw,220px);object-fit:cover;border-radius:12px;border:1px solid rgba(255,255,255,.2);z-index:5;background:#000;';
      el.callOverlay.appendChild(local);
    }
    local.srcObject = stream;
    const p = local.play?.();
    if (p && typeof p.catch === 'function') p.catch(() => {});
  }

  function removeLocalPreview() {
    const local = document.getElementById('localMedia');
    if (local) local.remove();
  }

  function selectedVideoMode() {
    return state.callQuality === 'auto' ? 'medium' : state.callQuality;
  }

  function hasActiveCall() {
    return Boolean(state.callPeerId) || Boolean(state.groupCall.active);
  }

  function getCurrentCallStream() {
    return state.groupCall.active ? state.groupCall.localStream : state.localStream;
  }

  async function renegotiateDirectCall() {
    if (!state.peer || !state.callPeerId) return;
    try {
      const offer = await state.peer.createOffer();
      await state.peer.setLocalDescription(offer);
      wsSend({ type: 'signal.offer', toUserId: state.callPeerId, sdp: offer, video: state.callVideoEnabled });
    } catch {}
  }

  async function renegotiateGroupCall() {
    if (!state.groupCall.active) return;
    for (const [uid, pc] of state.groupCall.peers.entries()) {
      try {
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        wsSend({ type: 'group.signal.offer', groupId: state.groupCall.groupId, toUserId: uid, sdp: offer });
      } catch {}
    }
  }

  async function replaceOrAddVideoTrackForPc(pc, stream, track) {
    if (!pc || !stream || !track) return false;
    let replaced = false;
    const senders = pc.getSenders ? pc.getSenders() : [];
    for (const sender of senders) {
      if (sender?.track?.kind !== 'video') continue;
      try {
        await sender.replaceTrack(track);
        replaced = true;
      } catch {}
    }
    if (!replaced) {
      try {
        pc.addTrack(track, stream);
        return true;
      } catch {}
    }
    return false;
  }

  async function removeVideoTracksFromPc(pc) {
    if (!pc || !pc.getSenders) return false;
    let changed = false;
    const senders = pc.getSenders();
    for (const sender of senders) {
      if (sender?.track?.kind !== 'video') continue;
      try { await sender.replaceTrack(null); } catch {}
      try {
        pc.removeTrack(sender);
        changed = true;
      } catch {}
    }
    return changed;
  }

  async function startScreenShare() {
    if (!hasActiveCall()) return;
    if (!navigator.mediaDevices?.getDisplayMedia) {
      toast('Демонстрация экрана не поддерживается');
      return;
    }
    if (state.screenShare.active || state.screenShare.switching) return;
    const stream = getCurrentCallStream();
    if (!stream) return;
    state.screenShare.switching = true;
    try {
      const display = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: { ideal: 30, max: 60 } },
        audio: false,
      });
      const track = display.getVideoTracks?.()[0];
      if (!track) {
        display.getTracks().forEach((t) => t.stop());
        return;
      }
      const previousTrack = stream.getVideoTracks?.()[0] || null;
      if (previousTrack) stream.removeTrack(previousTrack);
      stream.addTrack(track);

      if (state.groupCall.active) {
        let needRenegotiate = false;
        for (const [, pc] of state.groupCall.peers.entries()) {
          const added = await replaceOrAddVideoTrackForPc(pc, stream, track);
          if (added) needRenegotiate = true;
        }
        if (needRenegotiate) await renegotiateGroupCall();
        state.groupCall.videoEnabled = true;
        wsSend({ type: 'group.call.video', groupId: state.groupCall.groupId, enabled: true });
      } else {
        const added = await replaceOrAddVideoTrackForPc(state.peer, stream, track);
        if (added) await renegotiateDirectCall();
        state.callVideoEnabled = true;
        if (state.callPeerId) wsSend({ type: 'call.video', toUserId: state.callPeerId, enabled: true });
      }

      track.onended = () => {
        stopScreenShare(false).catch(() => {});
      };
      state.screenShare.active = true;
      state.screenShare.stream = display;
      state.screenShare.track = track;
      state.screenShare.previousTrack = previousTrack;
      applyCallButtonStates();
      attachLocalPreview();
    } catch {
      toast('Не удалось начать демонстрацию экрана');
    } finally {
      state.screenShare.switching = false;
    }
  }

  async function stopScreenShare(notify = true) {
    if (!state.screenShare.active || state.screenShare.switching) return;
    state.screenShare.switching = true;
    try {
      const stream = getCurrentCallStream();
      const sharedTrack = state.screenShare.track;
      const previousTrack = state.screenShare.previousTrack;
      const isGroup = state.groupCall.active;
      const groupId = state.groupCall.groupId;
      const peerId = state.callPeerId;
      if (sharedTrack) sharedTrack.onended = null;

      if (stream && sharedTrack) {
        try { stream.removeTrack(sharedTrack); } catch {}
      }
      if (state.screenShare.stream?.getTracks) {
        state.screenShare.stream.getTracks().forEach((t) => {
          try { t.stop(); } catch {}
        });
      }

      state.screenShare.active = false;
      state.screenShare.stream = null;
      state.screenShare.track = null;
      state.screenShare.previousTrack = null;

      const hasVideo = Boolean(stream && previousTrack && previousTrack.readyState === 'live');
      if (hasVideo && stream) {
        try { stream.addTrack(previousTrack); } catch {}
      }

      if (isGroup) {
        state.groupCall.videoEnabled = hasVideo;
        if (notify && groupId) wsSend({ type: 'group.call.video', groupId, enabled: hasVideo });
      } else {
        state.callVideoEnabled = hasVideo;
        if (notify && peerId) wsSend({ type: 'call.video', toUserId: peerId, enabled: hasVideo });
      }
      applyCallButtonStates();
      if (hasVideo) attachLocalPreview();
      else removeLocalPreview();

      if (hasVideo && stream) {
        if (isGroup) {
          let needRenegotiate = false;
          for (const [, pc] of state.groupCall.peers.entries()) {
            const added = await replaceOrAddVideoTrackForPc(pc, stream, previousTrack);
            if (added) needRenegotiate = true;
          }
          if (needRenegotiate) await renegotiateGroupCall();
        } else {
          const added = await replaceOrAddVideoTrackForPc(state.peer, stream, previousTrack);
          if (added) await renegotiateDirectCall();
        }
      } else if (isGroup) {
        let needRenegotiate = false;
        for (const [, pc] of state.groupCall.peers.entries()) {
          const changed = await removeVideoTracksFromPc(pc);
          if (changed) needRenegotiate = true;
        }
        if (needRenegotiate) await renegotiateGroupCall();
      } else {
        const changed = await removeVideoTracksFromPc(state.peer);
        if (changed) await renegotiateDirectCall();
      }
    } finally {
      state.screenShare.switching = false;
    }
  }

  async function toggleScreenShare() {
    if (state.screenShare.active) await stopScreenShare(true);
    else await startScreenShare();
  }

  async function tuneSenderQuality(mode = selectedVideoMode()) {
    if (!state.peer) return;
    const profile = videoProfile(mode);
    const senders = state.peer.getSenders ? state.peer.getSenders() : [];
    for (const sender of senders) {
      if (!sender?.track || !sender.getParameters || !sender.setParameters) continue;
      const p = sender.getParameters();
      p.encodings = p.encodings && p.encodings.length ? p.encodings : [{}];
      if (sender.track.kind === 'video') {
        p.degradationPreference = 'balanced';
        p.encodings[0].maxBitrate = profile.bitrate;
        p.encodings[0].maxFramerate = profile.fps;
        p.encodings[0].scaleResolutionDownBy = 1;
      } else if (sender.track.kind === 'audio') {
        p.encodings[0].maxBitrate = 96_000;
      }
      try { await sender.setParameters(p); } catch {}
    }
  }

  async function applyVideoQuality(mode = selectedVideoMode()) {
    const track = state.localStream?.getVideoTracks?.()[0];
    const profile = videoProfile(mode);
    if (track?.applyConstraints) {
      try {
        await track.applyConstraints({
          width: { ideal: profile.width, max: profile.width },
          height: { ideal: profile.height, max: profile.height },
          frameRate: { ideal: profile.fps, max: profile.fps },
        });
      } catch {}
    }
    await tuneSenderQuality(mode);
  }

  function stopAutoQualityMonitor() {
    clearInterval(state.autoQualityMonitor);
    state.autoQualityMonitor = null;
  }

  function startAutoQualityMonitor() {
    stopAutoQualityMonitor();
    if (state.callQuality !== 'auto' || !state.peer) return;
    let lastLost = 0;
    let lastRecv = 0;
    state.autoQualityMonitor = setInterval(async () => {
      if (!state.peer || state.callQuality !== 'auto') return stopAutoQualityMonitor();
      try {
        const stats = await state.peer.getStats();
        let inbound = null;
        let pair = null;
        stats.forEach((r) => {
          if (!inbound && r.type === 'inbound-rtp' && r.kind === 'video') inbound = r;
          if (!pair && r.type === 'candidate-pair' && r.state === 'succeeded' && r.nominated) pair = r;
        });
        if (!inbound && !pair) return;
        const lostNow = inbound?.packetsLost || 0;
        const recvNow = inbound?.packetsReceived || 0;
        const lostDelta = Math.max(0, lostNow - lastLost);
        const recvDelta = Math.max(0, recvNow - lastRecv);
        lastLost = lostNow;
        lastRecv = recvNow;
        const lossRatio = (lostDelta + recvDelta) > 0 ? (lostDelta / (lostDelta + recvDelta)) : 0;
        const rtt = Number(pair?.currentRoundTripTime || 0);

        let mode = 'medium';
        if (lossRatio > 0.08 || rtt > 0.35) mode = 'low';
        else if (lossRatio < 0.02 && rtt < 0.18) mode = 'high';
        await applyVideoQuality(mode);
      } catch {}
    }, 5000);
  }

  async function createPeerConnection(peerId, isVideo) {
    if (state.peer) {
      try { state.peer.close(); } catch {}
    }
    state.peer = new RTCPeerConnection({
      iceServers: [
        { urls: 'stun:stun.l.google.com:19302' },
        { urls: 'stun:stun1.l.google.com:19302' },
        { urls: 'stun:stun2.l.google.com:19302' },
      ],
      bundlePolicy: 'max-bundle',
      rtcpMuxPolicy: 'require',
    });

    state.peer.onicecandidate = (evt) => {
      if (evt.candidate) {
        wsSend({ type: 'signal.ice', toUserId: peerId, candidate: evt.candidate });
      }
    };

    state.peer.ontrack = (evt) => {
      if (evt.streams?.[0]) attachRemoteStream(evt.streams[0]);
      setCallStatusText(callModeLabel(isVideo));
      markCallConnected();
    };
    state.peer.onconnectionstatechange = () => {
      const st = state.peer?.connectionState;
      if (st === 'connected') {
        markCallConnected();
        setCallStatusText(callModeLabel(state.callVideoEnabled));
        startAutoQualityMonitor();
        attachLocalPreview();
      }
      if (st === 'failed' || st === 'disconnected') {
        toast('Проблема соединения, пробуем восстановить...');
        try { state.peer?.restartIce?.(); } catch {}
      }
      if (st === 'closed') stopAutoQualityMonitor();
    };

    const vp = videoProfile(selectedVideoMode());
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
        channelCount: 1,
        sampleRate: 48000,
      },
      video: isVideo
        ? { width: { ideal: vp.width, max: vp.width }, height: { ideal: vp.height, max: vp.height }, frameRate: { ideal: vp.fps, max: vp.fps } }
        : false,
    });
    state.localStream = stream;
    state.callVideoEnabled = isVideo;
    state.callConnectedNotified = false;
    state.remoteVideoEnabled = isVideo;
    state.micEnabled = true;
    state.callMinimized = false;
    stream.getTracks().forEach((track) => state.peer.addTrack(track, stream));
    await tuneSenderQuality(selectedVideoMode());
    applyCallButtonStates();
    attachLocalPreview();
    updateMiniCallVisibility();
  }

  async function flushPendingIce() {
    if (!state.peer || !state.peer.remoteDescription) return;
    const queue = state.pendingIce.splice(0, state.pendingIce.length);
    for (const c of queue) {
      try {
        await state.peer.addIceCandidate(new RTCIceCandidate(c));
      } catch {}
    }
  }

  function resetCallOverlayMedia() {
    document.querySelectorAll('[data-group-remote], #remoteMedia, #localMedia').forEach((n) => n.remove());
  }

  function groupCallLocalProfile() {
    return videoProfile(selectedVideoMode());
  }

  function attachGroupRemoteStream(userId, stream) {
    let media = document.querySelector(`[data-group-remote="${userId}"]`);
    const useVideo = streamHasActiveVideo(stream) || state.groupCall.remoteVideoByUser.get(userId) === true;
    if (!media) {
      media = document.createElement(useVideo ? 'video' : 'audio');
      media.dataset.groupRemote = String(userId);
      media.autoplay = true;
      if (useVideo) {
        media.playsInline = true;
        media.style.cssText = 'width:min(42vw,420px);max-height:34vh;object-fit:cover;border-radius:12px;border:1px solid rgba(255,255,255,0.12);';
      } else {
        media.style.display = 'none';
      }
      el.callOverlay.appendChild(media);
    }
    media.srcObject = stream;
    const p = media.play?.();
    if (p && typeof p.catch === 'function') p.catch(() => {});
  }

  function closeGroupPeer(userId) {
    const pc = state.groupCall.peers.get(userId);
    if (pc) {
      try { pc.close(); } catch {}
      state.groupCall.peers.delete(userId);
    }
    const media = document.querySelector(`[data-group-remote="${userId}"]`);
    if (media) media.remove();
  }

  async function ensureGroupPeer(userId) {
    let pc = state.groupCall.peers.get(userId);
    if (pc) return pc;
    pc = new RTCPeerConnection({
      iceServers: [
        { urls: 'stun:stun.l.google.com:19302' },
        { urls: 'stun:stun1.l.google.com:19302' },
      ],
    });
    state.groupCall.peers.set(userId, pc);
    if (state.groupCall.localStream) {
      state.groupCall.localStream.getTracks().forEach((track) => pc.addTrack(track, state.groupCall.localStream));
    }
    pc.onicecandidate = (evt) => {
      if (!evt.candidate) return;
      wsSend({ type: 'group.signal.ice', groupId: state.groupCall.groupId, toUserId: userId, candidate: evt.candidate });
    };
    pc.ontrack = (evt) => {
      if (evt.streams?.[0]) attachGroupRemoteStream(userId, evt.streams[0]);
    };
    pc.onconnectionstatechange = () => {
      const st = pc.connectionState;
      if (st === 'failed' || st === 'disconnected' || st === 'closed') {
        closeGroupPeer(userId);
      }
    };
    return pc;
  }

  async function callGroupUser(userId) {
    const pc = await ensureGroupPeer(userId);
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    wsSend({ type: 'group.signal.offer', groupId: state.groupCall.groupId, toUserId: userId, sdp: offer });
  }

  async function handleGroupCallParticipants(data) {
    if (!state.groupCall.active || state.groupCall.groupId !== data.groupId) return;
    const users = Array.isArray(data.userIds) ? data.userIds.map(Number).filter((v) => v > 0) : [];
    if (data.videoByUser && typeof data.videoByUser === 'object') {
      Object.keys(data.videoByUser).forEach((uid) => state.groupCall.remoteVideoByUser.set(Number(uid), Boolean(data.videoByUser[uid])));
    }
    for (const uid of users) await callGroupUser(uid);
    setCallStatusText(`Групповой звонок • ${users.length + 1} участ.`);
  }

  async function handleGroupCallUserJoined(data) {
    if (!state.groupCall.active || state.groupCall.groupId !== data.groupId) return;
    const uid = Number(data.userId);
    if (!uid || uid === state.me?.id) return;
    state.groupCall.remoteVideoByUser.set(uid, Boolean(data.video));
    setCallStatusText('Групповой звонок');
  }

  function handleGroupCallUserLeft(data) {
    if (!state.groupCall.active || state.groupCall.groupId !== data.groupId) return;
    const uid = Number(data.userId);
    if (!uid) return;
    closeGroupPeer(uid);
    state.groupCall.remoteVideoByUser.delete(uid);
  }

  function handleGroupCallVideo(data) {
    if (!state.groupCall.active || state.groupCall.groupId !== data.groupId) return;
    const uid = Number(data.fromUserId);
    if (!uid) return;
    state.groupCall.remoteVideoByUser.set(uid, Boolean(data.enabled));
  }

  async function handleGroupSignal(data) {
    if (!state.groupCall.active || state.groupCall.groupId !== data.groupId) return;
    const fromUserId = Number(data.fromUserId);
    if (!fromUserId) return;
    const pc = await ensureGroupPeer(fromUserId);
    if (data.type === 'group.signal.offer') {
      await pc.setRemoteDescription(new RTCSessionDescription(data.sdp));
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      wsSend({ type: 'group.signal.answer', groupId: state.groupCall.groupId, toUserId: fromUserId, sdp: answer });
      return;
    }
    if (data.type === 'group.signal.answer') {
      await pc.setRemoteDescription(new RTCSessionDescription(data.sdp));
      return;
    }
    if (data.type === 'group.signal.ice') {
      try { await pc.addIceCandidate(new RTCIceCandidate(data.candidate)); } catch {}
    }
  }

  async function startGroupCall(video) {
    if (!state.activeGroupId) return;
    const group = state.groups.find((g) => g.id === state.activeGroupId);
    if (!group) return;
    if (state.callPeerId) endCall(false);
    if (state.groupCall.active) endGroupCall();
    const vp = groupCallLocalProfile();
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1, sampleRate: 48000 },
      video: video ? { width: { ideal: vp.width, max: vp.width }, height: { ideal: vp.height, max: vp.height }, frameRate: { ideal: vp.fps, max: vp.fps } } : false,
    });
    state.groupCall.active = true;
    state.groupCall.groupId = state.activeGroupId;
    state.groupCall.isVideo = Boolean(video);
    state.groupCall.localStream = stream;
    state.groupCall.videoEnabled = Boolean(video);
    state.groupCall.muted = false;
    state.groupCall.peers = new Map();
    state.groupCall.remoteVideoByUser = new Map();
    state.localStream = stream;

    resetCallOverlayMedia();
    el.callOverlay.classList.add('active');
    setCallMinimized(false);
    el.callName.textContent = group.name;
    el.callAvatar.textContent = group.avatarUrl ? '' : '👥';
    el.callAvatar.style.background = group.avatarUrl
      ? `center/cover no-repeat url('${state.apiBase}${group.avatarUrl}')`
      : 'linear-gradient(135deg,#4f7a9b,#3f5f7a)';
    setCallStatusText('Подключение к групповому звонку...');
    startCallTimer();
    applyCallButtonStates();
    if (state.groupCall.videoEnabled) attachLocalPreview();
    wsSend({ type: 'group.call.join', groupId: state.groupCall.groupId, video: state.groupCall.videoEnabled });
  }

  function endGroupCall() {
    if (!state.groupCall.active) return;
    if (state.screenShare.active) {
      try { state.screenShare.track.onended = null; } catch {}
      state.screenShare.stream?.getTracks?.().forEach((t) => t.stop());
      state.screenShare.active = false;
      state.screenShare.stream = null;
      state.screenShare.track = null;
      state.screenShare.previousTrack = null;
      state.screenShare.switching = false;
    }
    wsSend({ type: 'group.call.leave', groupId: state.groupCall.groupId });
    for (const uid of Array.from(state.groupCall.peers.keys())) closeGroupPeer(uid);
    state.groupCall.localStream?.getTracks?.().forEach((t) => t.stop());
    state.groupCall.active = false;
    state.groupCall.groupId = null;
    state.groupCall.isVideo = false;
    state.groupCall.localStream = null;
    state.groupCall.videoEnabled = false;
    state.groupCall.muted = false;
    state.groupCall.remoteVideoByUser = new Map();
    state.localStream = null;
    resetCallOverlayMedia();
    clearInterval(state.callTimer);
    state.callSeconds = 0;
    el.callOverlay.classList.remove('active');
    state.callMinimized = false;
    updateMiniCallVisibility();
  }

  function showIncomingCall(fromUser, isVideo, onAccept, onDecline) {
    if (state.incomingCallUI) state.incomingCallUI.remove();
    const box = document.createElement('div');
    box.style.cssText = 'display:flex;gap:10px;margin-top:10px;';
    const accept = document.createElement('button');
    accept.className = 'call-action-btn video-toggle';
    accept.style.width = '130px';
    accept.style.borderRadius = '14px';
    accept.textContent = 'Принять';
    const decline = document.createElement('button');
    decline.className = 'call-action-btn end-call';
    decline.style.width = '130px';
    decline.style.borderRadius = '14px';
    decline.textContent = 'Отклонить';
    box.appendChild(accept);
    box.appendChild(decline);
    el.callOverlay.appendChild(box);
    state.incomingCallUI = box;

    el.callOverlay.classList.add('active');
    setCallMinimized(false);
    el.callName.textContent = fromUser.username;
    el.callAvatar.textContent = initials(fromUser.username);
    setCallStatusText(isVideo ? 'Входящий видеозвонок' : 'Входящий голосовой звонок');
    el.callTimer.style.display = 'none';
    if (el.callMiniTimer) el.callMiniTimer.textContent = '0:00';

    accept.onclick = async () => {
      popBtn(accept);
      box.remove();
      state.incomingCallUI = null;
      await onAccept();
    };
    decline.onclick = () => {
      popBtn(decline);
      box.remove();
      state.incomingCallUI = null;
      onDecline();
    };
  }

  async function handleSignal(data) {
    if (data.type === 'signal.offer') {
      const from = state.users.find((u) => u.id === data.fromUserId);
      if (!from) return;

      // Renegotiation during active call: accept offer silently
      if (state.peer && state.callPeerId === data.fromUserId) {
        try {
          await state.peer.setRemoteDescription(new RTCSessionDescription(data.sdp));
          await flushPendingIce();
          const answer = await state.peer.createAnswer();
          await state.peer.setLocalDescription(answer);
          wsSend({ type: 'signal.answer', toUserId: data.fromUserId, sdp: answer });
          return;
        } catch {
          // fall through to full re-init flow below
        }
      }

      state.callPeerId = data.fromUserId;
      state.outgoingCall = false;
      const isVideo = Boolean(data.video);

      showIncomingCall(
        from,
        isVideo,
        async () => {
          try {
            await createPeerConnection(data.fromUserId, isVideo);
            await state.peer.setRemoteDescription(new RTCSessionDescription(data.sdp));
            await flushPendingIce();
            const answer = await state.peer.createAnswer();
            await state.peer.setLocalDescription(answer);
            wsSend({ type: 'signal.answer', toUserId: data.fromUserId, sdp: answer });
            setCallStatusText('Соединение...');
          } catch (e) {
            // Avoid noisy error popup for temporary signaling race; close gracefully.
            endCall();
          }
        },
        () => {
          wsSend({ type: 'call.end', toUserId: data.fromUserId });
          wsSend({ type: 'call.status', toUserId: data.fromUserId, status: 'idle' });
          el.callOverlay.classList.remove('active');
        }
      );
      return;
    }

    if (data.type === 'signal.answer' && state.peer) {
      await state.peer.setRemoteDescription(new RTCSessionDescription(data.sdp));
      await flushPendingIce();
      setCallStatusText('Соединение...');
      return;
    }

    if (data.type === 'signal.ice') {
      if (!state.peer || !state.peer.remoteDescription) {
        state.pendingIce.push(data.candidate);
        return;
      }
      try {
        await state.peer.addIceCandidate(new RTCIceCandidate(data.candidate));
      } catch {}
    }
  }

  function endCall(isRemote = false) {
    if (state.groupCall.active) {
      endGroupCall();
      return;
    }
    const remoteEnd = isRemote === true;
    const peerId = state.callPeerId;
    stopAutoQualityMonitor();
    clearInterval(state.callTimer);
    state.callSeconds = 0;
    if (state.incomingCallUI) {
      state.incomingCallUI.remove();
      state.incomingCallUI = null;
    }
    if (state.localStream) {
      state.localStream.getTracks().forEach((t) => t.stop());
      state.localStream = null;
    }
    if (state.screenShare.active) {
      try { state.screenShare.track.onended = null; } catch {}
      state.screenShare.stream?.getTracks?.().forEach((t) => t.stop());
      state.screenShare.active = false;
      state.screenShare.stream = null;
      state.screenShare.track = null;
      state.screenShare.previousTrack = null;
      state.screenShare.switching = false;
    }
    if (state.peer) {
      state.peer.close();
      state.peer = null;
    }
    state.pendingIce = [];
    state.remoteStream = null;
    state.remoteVideoEnabled = null;
    const remoteMedia = document.getElementById('remoteMedia');
    if (remoteMedia) remoteMedia.remove();
    removeLocalPreview();
    el.callOverlay.classList.remove('active');
    state.callMinimized = false;
    updateMiniCallVisibility();
    if (peerId) {
      wsSend({ type: 'call.status', toUserId: peerId, status: 'idle' });
    } else {
      wsSend({ type: 'call.status', status: 'idle' });
    }
    if (!remoteEnd && peerId) {
      wsSend({ type: 'call.end', toUserId: peerId });
    }
    state.callPeerId = null;
    state.outgoingCall = false;
    state.callVideoEnabled = false;
    state.micEnabled = true;
    state.inCall = false;
    state.callConnectedNotified = false;
    if (el.callMiniTimer) el.callMiniTimer.textContent = '0:00';
    applyCallButtonStates();
  }

  async function startCall(video) {
    if (state.activeGroupId) {
      await startGroupCall(video);
      return;
    }
    if (!state.activeUserId) return;
    const peer = state.users.find((u) => u.id === state.activeUserId);
    if (!peer) return;
    state.callPeerId = peer.id;
    state.outgoingCall = true;
    el.callOverlay.classList.add('active');
    setCallMinimized(false);
    el.callName.textContent = peer.username;
    el.callAvatar.textContent = initials(peer.username);
    setCallStatusText(video ? 'Звоним (видео)...' : 'Звоним (голос)...');
    el.callTimer.style.display = 'none';
    if (el.callMiniTimer) el.callMiniTimer.textContent = '0:00';

    try {
      await createPeerConnection(peer.id, video);
      const offer = await state.peer.createOffer();
      await state.peer.setLocalDescription(offer);
      wsSend({ type: 'signal.offer', toUserId: peer.id, sdp: offer, video });
    } catch {
      toast('Не удалось начать звонок');
      endCall();
    }
  }

  function applyReadableTexts() {
    const loginSub = document.querySelector('.login-sub');
    if (loginSub) loginSub.textContent = 'Безопасный мессенджер для вашего сервера';
    el.nickInput.placeholder = 'Введите ваш никнейм';
    const loginSpan = el.loginBtn.querySelector('span');
    if (loginSpan) loginSpan.textContent = 'Войти';
    el.searchInput.placeholder = 'Поиск...';
    const ph = el.chatPlaceholder.querySelector('p');
    if (ph) ph.textContent = 'Выберите чат, чтобы начать общение';
    el.msgInput.placeholder = 'Сообщение...';
    if (el.confirmCancel) el.confirmCancel.textContent = 'Отмена';
    if (el.confirmOk) el.confirmOk.textContent = 'Удалить';
    if (el.recCancel) el.recCancel.textContent = 'Отмена';
    if (el.recSend) el.recSend.textContent = 'Отправить';
    if (el.saveSettings) el.saveSettings.textContent = 'Сохранить';
    const settingsTitle = document.querySelector('.settings-title span');
    if (settingsTitle) settingsTitle.textContent = 'Настройки';
    const settingsHeaders = document.querySelectorAll('.settings-section h3');
    if (settingsHeaders[0]) settingsHeaders[0].textContent = 'Профиль';
    if (settingsHeaders[1]) settingsHeaders[1].textContent = 'Оформление';
    const labels = document.querySelectorAll('.setting-label');
    if (labels[0]) labels[0].textContent = 'Никнейм';
    if (labels[1]) labels[1].textContent = 'Описание (Bio)';
    if (labels[2]) labels[2].textContent = 'Статус';
    if (labels[3]) labels[3].textContent = 'Тема';
    if (el.settBio) el.settBio.placeholder = 'Расскажите о себе...';
    if (el.settStatus) el.settStatus.placeholder = 'Ваш статус';
    if (el.voiceCallBtn) el.voiceCallBtn.title = 'Голосовой звонок';
    if (el.videoCallBtn) el.videoCallBtn.title = 'Видеозвонок';
    if (el.createGroupTopBtn) el.createGroupTopBtn.title = 'Создать группу';
    if (el.callMute) el.callMute.title = 'Микрофон';
    if (el.callVideo) el.callVideo.title = 'Камера';
    if (el.callShare) el.callShare.title = 'Демонстрация экрана';
    if (el.callEnd) el.callEnd.title = 'Завершить';
    if (el.callStatusText && !state.callPeerId) el.callStatusText.textContent = 'Вызов...';
  }

  function injectCallStyles() {
    if (document.getElementById('okmess-call-style')) return;
    const style = document.createElement('style');
    style.id = 'okmess-call-style';
    style.textContent = `
      .ok-pop { animation: okPop .22s ease; }
      .ok-slide-right { animation: okSlideRight .22s ease both; }
      @keyframes okPop {
        0% { transform: scale(1); }
        45% { transform: scale(1.16); }
        100% { transform: scale(1); }
      }
      @keyframes okSlideRight {
        0% { transform: translateX(0); opacity: 1; }
        100% { transform: translateX(110%); opacity: 0; }
      }
      .call-quality-select {
        height: 42px;
        border-radius: 12px;
        border: 1px solid rgba(255,255,255,0.18);
        background: rgba(15,18,27,0.75);
        color: #fff;
        padding: 0 10px;
        outline: none;
      }
      .call-share-badge {
        display: none;
        position: absolute;
        top: 16px;
        left: 16px;
        padding: 8px 12px;
        border-radius: 999px;
        font-size: 12px;
        font-weight: 700;
        color: #fff;
        background: rgba(59, 130, 246, 0.35);
        border: 1px solid rgba(147, 197, 253, 0.65);
        box-shadow: 0 8px 20px rgba(0,0,0,0.25);
      }
      .call-share-badge.active { display: inline-flex; }
      .call-mini-panel {
        position: fixed;
        right: 14px;
        bottom: 84px;
        z-index: 120;
        display: none;
        align-items: center;
        gap: 10px;
        padding: 10px 12px;
        border-radius: 14px;
      }
      .call-mini-panel.active { display: flex; }
      .call-mini-main { min-width: 160px; }
      .call-mini-text { font-size: 13px; color: rgba(255,255,255,0.85); }
      .call-mini-share-badge {
        display: none;
        margin-top: 2px;
        font-size: 11px;
        color: rgba(191, 219, 254, 0.95);
      }
      .call-mini-share-badge.active { display: block; }
      .call-mini-timer { font-size: 12px; color: rgba(255,255,255,0.6); font-family: var(--font-mono); }
      .call-mini-actions { display:flex; gap:8px; }
      .call-mini-actions .call-action-btn { width: 38px; height: 38px; border-radius: 11px; font-size: 14px; }
    `;
    document.head.appendChild(style);
  }

  function ensureLoginControls() {
    const wrap = el.loginBtn.parentElement;
    if (!wrap || loginPasswordInput) return;

    loginPasswordInput = document.createElement('input');
    loginPasswordInput.type = 'password';
    loginPasswordInput.className = 'login-input';
    loginPasswordInput.style.marginTop = '10px';
    loginPasswordInput.placeholder = 'Пароль (минимум 6 символов)';

    wrap.insertBefore(loginPasswordInput, el.loginBtn);
  }

  async function doLogin() {
    const username = el.nickInput.value.trim();
    if (username.length < 2) return void (el.loginError.textContent = 'Минимум 2 символа');
    const password = (loginPasswordInput?.value || '').trim();
    if (!password || password.length < 6) return void (el.loginError.textContent = 'Пароль минимум 6 символов');
    el.loginError.textContent = '';
    try {
      let auth = null;
      try {
        auth = await api('/api/auth/login', { method: 'POST', body: JSON.stringify({ username, password }) });
      } catch (loginErr) {
        const msg = String(loginErr?.message || '');
        if (msg === 'User not found') {
          auth = await api('/api/auth/register', { method: 'POST', body: JSON.stringify({ username, password }) });
        } else if (msg === 'Invalid credentials') {
          throw new Error('Неверный пароль');
        } else {
          throw loginErr;
        }
      }
      state.token = auth.token;
      localStorage.setItem(LS.TOKEN, auth.token);
      state.me = auth.user;
      await ensureKeys();
      await api('/api/profile', { method: 'PUT', body: JSON.stringify({ publicKey: state.keyPair.publicKeySpki }) });
      await afterAuth();
      if (loginPasswordInput) loginPasswordInput.value = '';
    } catch (e) {
      el.loginError.textContent = e.message.includes('Failed to fetch')
        ? `Не удаётся подключиться к серверу: ${state.apiBase}`
        : e.message;
    }
  }

  async function afterAuth() {
    el.loginScreen.classList.add('hidden');
    el.appContainer.classList.add('active');
    el.myName.textContent = state.me.username;
    el.myAvatar.textContent = initials(state.me.username);
    el.myAvatar.style.background = `linear-gradient(135deg,${hashColor(state.me.username)},${hashColor(state.me.username + 'x')})`;
    if (state.me.avatarUrl) {
      el.myAvatar.textContent = '';
      el.myAvatar.style.background = `center/cover no-repeat url('${state.apiBase}${state.me.avatarUrl}')`;
    }
    el.settNick.value = state.me.username;
    el.settBio.value = state.me.bio || '';
    el.settStatus.value = state.me.statusText || 'Online';
    await loadUsers();
    await loadGroups();
    connectWs();
    clearInterval(state.usersSyncTimer);
    state.usersSyncTimer = setInterval(() => {
      loadUsers().catch(() => {});
      loadGroups().catch(() => {});
    }, 5000);
  }

  function doLogout() {
    try { state.ws?.close(); } catch {}
    clearInterval(state.usersSyncTimer);
    stopAutoQualityMonitor();
    localStorage.removeItem(LS.TOKEN);
    state.token = '';
    state.me = null;
    state.users = [];
    state.groups = [];
    state.messages = new Map();
    state.groupMessages = new Map();
    state.activeUserId = null;
    state.activeGroupId = null;
    state.callPeerId = null;
    state.callMinimized = false;
    endCall(true);
    location.reload();
  }

  async function createGroupFlow() {
    const users = state.users.slice().sort((a, b) => Number(b.online) - Number(a.online) || a.username.localeCompare(b.username));
    if (!users.length) return void toast('Нет доступных пользователей');

    const old = document.getElementById('groupCreateOverlay');
    if (old) old.remove();

    const overlay = document.createElement('div');
    overlay.id = 'groupCreateOverlay';
    overlay.className = 'settings-overlay active';
    overlay.innerHTML = `
      <div class="settings-panel glass" style="max-width:520px;">
        <div class="settings-title">
          <span>Создать группу</span>
          <button class="settings-close" id="groupCreateClose"><i class="fas fa-times"></i></button>
        </div>
        <div class="setting-row" style="margin-bottom:12px;">
          <span class="setting-label">Название</span>
          <input type="text" class="setting-input" id="groupCreateName" maxlength="64" placeholder="Введите название группы">
        </div>
        <div class="setting-row" style="margin-bottom:8px;">
          <span class="setting-label">Поиск участников</span>
          <input type="text" class="setting-input" id="groupCreateSearch" placeholder="Введите имя">
        </div>
        <div class="setting-label" style="margin-bottom:8px;">Участники</div>
        <div id="groupCreateUsers" style="max-height:280px;overflow:auto;display:flex;flex-direction:column;gap:6px;"></div>
        <div class="setting-row" style="margin-top:12px;justify-content:flex-end;gap:10px;">
          <button class="save-btn" id="groupCreateCancel" type="button" style="width:auto;padding:10px 14px;background:#374151;">Отмена</button>
          <button class="save-btn" id="groupCreateSubmit" type="button" style="width:auto;padding:10px 14px;">Создать</button>
        </div>
      </div>
    `;
    document.body.appendChild(overlay);

    const list = overlay.querySelector('#groupCreateUsers');
    users.forEach((u) => {
      const row = document.createElement('label');
      row.dataset.username = (u.username || '').toLowerCase();
      row.style.cssText = 'display:flex;align-items:center;gap:10px;padding:8px;border:1px solid rgba(255,255,255,0.08);border-radius:10px;cursor:pointer;';
      row.innerHTML = `
        <input type="checkbox" value="${u.id}">
        <div class="user-avatar" style="width:30px;height:30px;font-size:11px;${u.avatarUrl ? `background:center/cover no-repeat url('${state.apiBase}${u.avatarUrl}')` : `background:linear-gradient(135deg,${hashColor(u.username)},${hashColor(u.username + 'z')})`}">${u.avatarUrl ? '' : initials(u.username)}</div>
        <div style="display:flex;flex-direction:column;">
          <span>${esc(u.username)}</span>
          <span style="font-size:11px;color:var(--text-dim);">${u.online ? 'Online' : 'Offline'}</span>
        </div>
      `;
      list.appendChild(row);
    });
    const searchInput = overlay.querySelector('#groupCreateSearch');
    if (searchInput) {
      searchInput.oninput = () => {
        const q = searchInput.value.trim().toLowerCase();
        Array.from(list.children).forEach((row) => {
          row.style.display = !q || row.dataset.username.includes(q) ? 'flex' : 'none';
        });
      };
    }

    const close = () => overlay.remove();
    overlay.querySelector('#groupCreateClose').onclick = close;
    overlay.querySelector('#groupCreateCancel').onclick = close;
    overlay.onclick = (e) => { if (e.target === overlay) close(); };

    overlay.querySelector('#groupCreateSubmit').onclick = async () => {
      const name = overlay.querySelector('#groupCreateName').value.trim();
      const memberIds = Array.from(overlay.querySelectorAll('#groupCreateUsers input:checked')).map((n) => Number(n.value));
      if (!name) return void toast('Введите название группы');
      if (!memberIds.length) return void toast('Выберите участников');
      try {
        const payload = await api('/api/groups', {
          method: 'POST',
          body: JSON.stringify({ name, memberIds }),
        });
        close();
        await loadGroups();
        toast(`Группа «${payload.group.name}» создана`);
        openGroup(payload.group.id);
      } catch (e) {
        toast(e.message || 'Не удалось создать группу');
      }
    };
  }

  function ensureGroupHeaderControls() {
    if (el.groupSettingsBtn) return;
    const host = el.chatHeader?.querySelector('.chat-header-actions');
    if (!host) return;
    const btn = document.createElement('button');
    btn.className = 'icon-btn';
    btn.id = 'groupSettingsBtn';
    btn.title = 'Управление группой';
    btn.innerHTML = '<i class="fas fa-users-cog"></i>';
    btn.style.display = 'none';
    btn.onclick = () => openGroupSettingsFlow();
    host.prepend(btn);
    el.groupSettingsBtn = btn;
  }

  async function openGroupSettingsFlow() {
    const groupId = state.activeGroupId;
    if (!groupId) return;
    const group = state.groups.find((g) => g.id === groupId);
    if (!group) return;
    const newName = window.prompt('Название группы:', group.name || '');
    if (newName && newName.trim() && newName.trim() !== group.name) {
      try {
        await api(`/api/groups/${groupId}`, {
          method: 'PUT',
          body: JSON.stringify({ name: newName.trim() }),
        });
      } catch (e) {
        toast(e.message || 'Не удалось обновить группу');
        return;
      }
    }
    showConfirm('Изменить аватар группы?', () => groupAvatarInput.click(), 'Изменить', 'Отмена');
    groupAvatarInput.onchange = async () => {
      if (!groupAvatarInput.files?.[0]) return;
      try {
        const fd = new FormData();
        fd.append('avatar', groupAvatarInput.files[0]);
        await api(`/api/groups/${groupId}/avatar`, { method: 'POST', body: fd });
        await loadGroups();
        if (state.activeGroupId === groupId) openGroup(groupId);
        toast('Группа обновлена');
      } catch (e) {
        toast(e.message || 'Не удалось обновить аватар группы');
      } finally {
        groupAvatarInput.value = '';
      }
    };
    await loadGroups();
    if (state.activeGroupId === groupId) openGroup(groupId);
  }

  function bind() {
    document.addEventListener('keydown', (e) => {
      if (e.key === 'F11') {
        e.preventDefault();
        toggleFullscreen();
      }
    });
    el.loginBtn.onclick = doLogin;
    el.nickInput.onkeydown = (e) => { if (e.key === 'Enter') doLogin(); };
    if (loginPasswordInput) {
      loginPasswordInput.onkeydown = (e) => { if (e.key === 'Enter') doLogin(); };
    }
    el.searchInput.oninput = () => renderUsers(el.searchInput.value);
    el.sendBtn.onclick = async () => {
      const t = el.msgInput.value.trim();
      if (!t) return;
      await sendTextMessage(t);
      el.msgInput.value = '';
      if (state.activeUserId) wsSend({ type: 'presence.typing', toUserId: state.activeUserId, isTyping: false });
    };
    el.msgInput.oninput = () => {
      el.msgInput.style.height = 'auto';
      el.msgInput.style.height = `${Math.min(120, el.msgInput.scrollHeight)}px`;
      if (state.activeUserId) {
        wsSend({ type: 'presence.typing', toUserId: state.activeUserId, isTyping: true });
        clearTimeout(state.typingTimer);
        state.typingTimer = setTimeout(() => wsSend({ type: 'presence.typing', toUserId: state.activeUserId, isTyping: false }), 1300);
      }
    };
    el.msgInput.onkeydown = async (e) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        const t = el.msgInput.value.trim();
        if (t) {
          await sendTextMessage(t);
          el.msgInput.value = '';
        }
      }
    };

    el.confirmCancel.onclick = () => {
      el.confirmOverlay.classList.remove('active');
      state.confirmCb = null;
      if (el.confirmCancel) el.confirmCancel.textContent = 'Отмена';
      if (el.confirmOk) el.confirmOk.textContent = 'Удалить';
    };
    el.confirmOk.onclick = () => {
      el.confirmOverlay.classList.remove('active');
      if (state.confirmCb) state.confirmCb();
      state.confirmCb = null;
      if (el.confirmCancel) el.confirmCancel.textContent = 'Отмена';
      if (el.confirmOk) el.confirmOk.textContent = 'Удалить';
    };

    el.settingsBtn.onclick = () => el.settingsOverlay.classList.add('active');
    if (el.createGroupTopBtn) el.createGroupTopBtn.onclick = createGroupFlow;
    el.myProfile.onclick = () => el.settingsOverlay.classList.add('active');
    el.settingsClose.onclick = () => el.settingsOverlay.classList.remove('active');
    el.settingsOverlay.onclick = (e) => { if (e.target === el.settingsOverlay) el.settingsOverlay.classList.remove('active'); };
    el.saveSettings.onclick = async () => {
      const p = await api('/api/profile', {
        method: 'PUT',
        body: JSON.stringify({
          username: (el.settNick.value || '').trim(),
          bio: el.settBio.value,
          statusText: el.settStatus.value,
        }),
      });
      if (p.token) {
        state.token = p.token;
        localStorage.setItem(LS.TOKEN, p.token);
      }
      state.me = p.user;
      el.myName.textContent = p.user.username;
      if (!p.user.avatarUrl) {
        el.myAvatar.textContent = initials(p.user.username);
        el.myAvatar.style.background = `linear-gradient(135deg,${hashColor(p.user.username)},${hashColor(p.user.username + 'x')})`;
      }
      el.settingsOverlay.classList.remove('active');
      toast('Настройки сохранены');
      await loadUsers();
    };

    const avatarRow = document.createElement('div');
    avatarRow.className = 'setting-row';
    avatarRow.innerHTML = '<span class="setting-label">Аватар</span><button class="save-btn" type="button" style="width:auto;padding:10px 14px;margin-top:0;">Изменить</button>';
    el.settNick.closest('.settings-section').appendChild(avatarRow);
    avatarRow.querySelector('button').onclick = () => avatarInput.click();
    avatarInput.onchange = async () => {
      if (!avatarInput.files?.[0]) return;
      const fd = new FormData();
      fd.append('avatar', avatarInput.files[0]);
      const p = await api('/api/profile/avatar', { method: 'POST', body: fd });
      state.me = p.user;
      el.myAvatar.textContent = '';
      el.myAvatar.style.background = `center/cover no-repeat url('${state.apiBase}${p.avatarUrl}')`;
      toast('Аватар обновлён');
    };

    const actionsRow = document.createElement('div');
    actionsRow.className = 'setting-row';
    actionsRow.style.gap = '10px';
    actionsRow.style.marginTop = '12px';
    actionsRow.innerHTML = `
      <button class="save-btn" type="button" id="logoutBtn" style="width:auto;padding:10px 14px;margin-top:0;background:#b91c1c;">Выйти</button>
    `;
    el.settNick.closest('.settings-section').appendChild(actionsRow);
    const logoutBtn = $('logoutBtn');
    if (logoutBtn) logoutBtn.onclick = doLogout;

    el.attachBtn.onclick = () => attachInput.click();
    attachInput.onchange = async () => { if (attachInput.files?.[0]) await uploadFile(attachInput.files[0]); };
    el.voiceBtn.onclick = startRecord;
    el.recCancel.onclick = () => stopRecord(false);
    el.recSend.onclick = () => stopRecord(true);
    el.backBtn.onclick = () => {
      el.sidebar.classList.remove('chat-open');
      el.chatArea.classList.remove('active-chat');
      state.activeUserId = null;
      state.activeGroupId = null;
    };
    el.voiceCallBtn.onclick = () => startCall(false);
    el.videoCallBtn.onclick = () => startCall(true);
    el.callEnd.onclick = () => endCall(false);
    if (el.callMiniEnd) el.callMiniEnd.onclick = () => endCall(false);
    if (el.callMinimize) el.callMinimize.onclick = () => setCallMinimized(true);
    if (el.callMiniExpand) el.callMiniExpand.onclick = () => setCallMinimized(false);
    el.callMute.onclick = () => {
      popBtn(el.callMute);
      const stream = state.groupCall.active ? state.groupCall.localStream : state.localStream;
      if (!stream) return;
      const audioTracks = stream.getAudioTracks();
      if (!audioTracks.length) return;
      if (state.groupCall.active) {
        state.groupCall.muted = !state.groupCall.muted;
        audioTracks.forEach((t) => { t.enabled = !state.groupCall.muted; });
      } else {
        state.micEnabled = !state.micEnabled;
        audioTracks.forEach((t) => { t.enabled = state.micEnabled; });
      }
      applyCallButtonStates();
    };
    if (el.callMiniMute) {
      el.callMiniMute.onclick = () => {
        const stream = state.groupCall.active ? state.groupCall.localStream : state.localStream;
        if (!stream) return;
        const audioTracks = stream.getAudioTracks();
        if (!audioTracks.length) return;
        if (state.groupCall.active) {
          state.groupCall.muted = !state.groupCall.muted;
          audioTracks.forEach((t) => { t.enabled = !state.groupCall.muted; });
        } else {
          state.micEnabled = !state.micEnabled;
          audioTracks.forEach((t) => { t.enabled = state.micEnabled; });
        }
        applyCallButtonStates();
      };
    }
    el.callVideo.onclick = async () => {
      popBtn(el.callVideo);
      if (state.screenShare.active) {
        await stopScreenShare(true);
        return;
      }
      const stream = state.groupCall.active ? state.groupCall.localStream : state.localStream;
      if (!stream) return;
      const videoTracks = stream.getVideoTracks();
      if (videoTracks.length) {
        if (state.groupCall.active) {
          state.groupCall.videoEnabled = !state.groupCall.videoEnabled;
          videoTracks.forEach((t) => { t.enabled = state.groupCall.videoEnabled; });
          wsSend({ type: 'group.call.video', groupId: state.groupCall.groupId, enabled: state.groupCall.videoEnabled });
        } else {
          state.callVideoEnabled = !state.callVideoEnabled;
          videoTracks.forEach((t) => { t.enabled = state.callVideoEnabled; });
          if (state.callPeerId) wsSend({ type: 'call.video', toUserId: state.callPeerId, enabled: state.callVideoEnabled });
        }
        applyCallButtonStates();
        await applyVideoQuality(selectedVideoMode());
        const enabled = state.groupCall.active ? state.groupCall.videoEnabled : state.callVideoEnabled;
        if (!enabled) removeLocalPreview();
        else attachLocalPreview();
        return;
      }
      if (state.groupCall.active) {
        try {
          const vp = videoProfile(selectedVideoMode());
          const extra = await navigator.mediaDevices.getUserMedia({
            video: { width: { ideal: vp.width, max: vp.width }, height: { ideal: vp.height, max: vp.height }, frameRate: { ideal: vp.fps, max: vp.fps } },
          });
          const track = extra.getVideoTracks()[0];
          if (!track) return;
          stream.addTrack(track);
          for (const [uid, pc] of state.groupCall.peers.entries()) {
            pc.addTrack(track, stream);
            try {
              const offer = await pc.createOffer();
              await pc.setLocalDescription(offer);
              wsSend({ type: 'group.signal.offer', groupId: state.groupCall.groupId, toUserId: uid, sdp: offer });
            } catch {}
          }
          state.groupCall.videoEnabled = true;
          wsSend({ type: 'group.call.video', groupId: state.groupCall.groupId, enabled: true });
          applyCallButtonStates();
          attachLocalPreview();
        } catch {
          toast('Не удалось включить камеру');
        }
        return;
      }
      try {
        const vp = videoProfile(selectedVideoMode());
        const extra = await navigator.mediaDevices.getUserMedia({
          video: {
            width: { ideal: vp.width, max: vp.width },
            height: { ideal: vp.height, max: vp.height },
            frameRate: { ideal: vp.fps, max: vp.fps },
          },
        });
        const track = extra.getVideoTracks()[0];
        if (!track || !state.peer) return;
        state.localStream.addTrack(track);
        state.peer.addTrack(track, state.localStream);
        state.callVideoEnabled = true;
        if (state.callPeerId) wsSend({ type: 'call.video', toUserId: state.callPeerId, enabled: true });
        applyCallButtonStates();
        await tuneSenderQuality(selectedVideoMode());
        if (state.callQuality === 'auto') startAutoQualityMonitor();
        attachLocalPreview();
        try {
          const offer = await state.peer.createOffer();
          await state.peer.setLocalDescription(offer);
          if (state.callPeerId) {
            wsSend({ type: 'signal.offer', toUserId: state.callPeerId, sdp: offer, video: true });
          }
        } catch {}
      } catch {
        toast('Не удалось включить камеру');
      }
    };
    if (el.callMiniVideo) el.callMiniVideo.onclick = () => el.callVideo.click();
    if (el.callShare) {
      el.callShare.onclick = async () => {
        popBtn(el.callShare);
        await toggleScreenShare();
      };
    }
    if (el.callMiniShare) el.callMiniShare.onclick = () => el.callShare?.click();
    if (el.callQuality) {
      el.callQuality.onchange = async () => {
        state.callQuality = el.callQuality.value;
        if (state.callQuality === 'auto') startAutoQualityMonitor();
        else stopAutoQualityMonitor();
        await applyVideoQuality(selectedVideoMode());
      };
    }
    el.themeDark.onclick = () => setTheme('dark');
    el.themeLight.onclick = () => setTheme('light');
  }

  async function boot() {
    setTheme(localStorage.getItem(LS.THEME) || 'dark');
    injectCallStyles();
    ensureCallUiEnhancements();
    applyReadableTexts();
    ensureLoginControls();
    setupEmojiStickers();
    bind();

    state.apiBase = await askApiBase();

    if (!state.token) return;
    try {
      await ensureKeys();
      const me = await api('/api/me');
      state.me = me.user;
      await afterAuth();
    } catch (e) {
      const msg = String(e?.message || '');
      const shouldDropToken = msg === 'Unauthorized' || msg === 'Invalid token' || msg === 'HTTP 401';
      if (shouldDropToken) {
        localStorage.removeItem(LS.TOKEN);
        state.token = '';
      }
    }
  }

  boot().catch((e) => {
    el.loginError.textContent = e.message;
  });
})();

