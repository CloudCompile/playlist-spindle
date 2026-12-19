// Playlist — Spindle frontend. A drawer tab with a curated queue of the
// characters you are actively playing, plus next-up and one-click resume.

const STYLES = `
.pl-root { display: flex; flex-direction: column; gap: 10px; padding: 12px; height: 100%; box-sizing: border-box; overflow-y: auto; font-size: 13px; }
.pl-head { display: flex; align-items: center; gap: 8px; }
.pl-title { font-weight: 600; font-size: 14px; color: var(--lumiverse-text); flex: 1; }
.pl-btn { display: inline-flex; align-items: center; gap: 6px; padding: 6px 10px; border-radius: var(--lumiverse-radius); border: 1px solid var(--lumiverse-border); background: var(--lumiverse-fill-subtle); color: var(--lumiverse-text); font-size: 12px; cursor: pointer; transition: background 120ms ease; }
.pl-btn:hover { background: var(--lumiverse-fill); }
.pl-btn-primary { background: var(--lumiverse-accent, var(--lumiverse-fill)); border-color: var(--lumiverse-accent, var(--lumiverse-border)); font-weight: 600; }
.pl-btn:disabled { opacity: 0.5; cursor: default; }
.pl-search input { width: 100%; padding: 6px 10px; background: var(--lumiverse-fill); border: 1px solid var(--lumiverse-border); border-radius: var(--lumiverse-radius); color: var(--lumiverse-text); font-size: 12px; box-sizing: border-box; }
.pl-results { display: flex; flex-direction: column; gap: 2px; border: 1px solid var(--lumiverse-border); border-radius: var(--lumiverse-radius); overflow: hidden; }
.pl-result { display: flex; align-items: center; gap: 8px; padding: 5px 8px; background: var(--lumiverse-fill-subtle); cursor: pointer; }
.pl-result:hover { background: var(--lumiverse-fill); }
.pl-list { display: flex; flex-direction: column; gap: 6px; }
.pl-item { display: flex; align-items: center; gap: 8px; padding: 8px; border: 1px solid var(--lumiverse-border); border-radius: var(--lumiverse-radius); background: var(--lumiverse-fill-subtle); }
.pl-item.is-next { border-color: var(--lumiverse-accent, var(--lumiverse-border)); box-shadow: 0 0 0 1px var(--lumiverse-accent, transparent) inset; }
.pl-avatar { width: 34px; height: 34px; border-radius: 8px; object-fit: cover; background: var(--lumiverse-fill); flex: none; }
.pl-avatar-fallback { width: 34px; height: 34px; border-radius: 8px; background: var(--lumiverse-fill); display: flex; align-items: center; justify-content: center; font-size: 12px; color: var(--lumiverse-text-muted); flex: none; }
.pl-meta { flex: 1; min-width: 0; }
.pl-name { color: var(--lumiverse-text); font-weight: 500; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.pl-sub { color: var(--lumiverse-text-muted); font-size: 11px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.pl-actions { display: flex; gap: 4px; align-items: center; flex: none; }
.pl-icon { padding: 4px 6px; border-radius: 6px; border: 1px solid var(--lumiverse-border); background: transparent; color: var(--lumiverse-text-muted); cursor: pointer; font-size: 11px; line-height: 1; }
.pl-icon:hover { color: var(--lumiverse-text); background: var(--lumiverse-fill); }
.pl-empty { color: var(--lumiverse-text-muted); font-size: 12px; padding: 12px; text-align: center; border: 1px dashed var(--lumiverse-border); border-radius: var(--lumiverse-radius); }
.pl-icon-danger { color: #fff; background: #b42318; border-color: #b42318; font-weight: 600; }
.pl-warn { color: var(--lumiverse-text); font-size: 12px; padding: 10px; border: 1px solid var(--lumiverse-border); border-radius: var(--lumiverse-radius); background: var(--lumiverse-fill-subtle); }
.pl-foot { color: var(--lumiverse-text-muted); font-size: 11px; display: flex; justify-content: space-between; }
`;

const ICON = '<svg viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M4 5h9M4 10h9M4 15h5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><path d="M15 11.5v6l2.5-1.6L20 17.5v-6" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><circle cx="13.2" cy="11.5" r="1.8" stroke="currentColor" stroke-width="1.4"/></svg>';

function el(tag, props, children) {
  const node = document.createElement(tag);
  if (props) {
    for (const [key, value] of Object.entries(props)) {
      if (value === null || value === undefined) continue;
      if (key === 'class') node.className = value;
      else if (key === 'text') node.textContent = value;
      else if (key.startsWith('on') && typeof value === 'function') node.addEventListener(key.slice(2).toLowerCase(), value);
      else node.setAttribute(key, value);
    }
  }
  for (const child of children || []) if (child) node.appendChild(child);
  return node;
}

function relativeTime(seconds) {
  if (!seconds) return 'not started';
  const delta = Math.max(0, Math.floor(Date.now() / 1000) - seconds);
  if (delta < 60) return 'just now';
  if (delta < 3600) return Math.floor(delta / 60) + 'm ago';
  if (delta < 86400) return Math.floor(delta / 3600) + 'h ago';
  if (delta < 604800) return Math.floor(delta / 86400) + 'd ago';
  return new Date(seconds * 1000).toLocaleDateString();
}

function avatarNode(item) {
  const label = (item.nickname || item.name || '?').slice(0, 1).toUpperCase();
  if (!item.avatarUrl) return el('div', { class: 'pl-avatar-fallback', text: label });
  const img = el('img', { class: 'pl-avatar', src: item.avatarUrl, alt: '' });
  img.addEventListener('error', () => { img.replaceWith(el('div', { class: 'pl-avatar-fallback', text: label })); });
  return img;
}

function displayLabel(item) {
  if (item.nickname && item.nickname !== item.name) return item.nickname + ' · ' + item.name;
  return item.name;
}

export function setup(ctx) {
  const removeStyle = ctx.dom.addStyle(STYLES);
  const tab = ctx.ui.registerDrawerTab({
    id: 'playlist',
    title: 'Playlist',
    shortName: 'Queue',
    description: 'Curated character queue with next-up and one-click resume',
    keywords: ['queue', 'playlist', 'next', 'resume', 'continue', 'rotation'],
    headerTitle: 'Playlist',
    iconSvg: ICON,
  });

  const pending = new Map();
  let state = { items: [], missingPermissions: [], doneCount: 0, settings: { autoAdvance: true } };
  let searchResults = [];
  let busy = false;

  // Persistent chrome: only the list and results are rebuilt on each render, so
  // the search box keeps its text and focus across refreshes.
  const root = el('div', { class: 'pl-root' });
  const nextButton = el('button', { class: 'pl-btn pl-btn-primary', text: 'Queue empty' });
  const autoButton = el('button', {
    class: 'pl-btn',
    title: 'Jump to the next character in the queue after you send a message',
    onclick: () => mutate('playlist:settings', { autoAdvance: !autoAdvanceOn() }),
  });
  const head = el('div', { class: 'pl-head' }, [el('div', { class: 'pl-title', text: 'Playlist' }), autoButton, nextButton]);
  const warnBox = el('div');
  const searchInput = el('input', { type: 'search', placeholder: 'Add a character…' });
  const searchWrap = el('div', { class: 'pl-search' }, [searchInput]);
  const resultsBox = el('div');
  const listBox = el('div', { class: 'pl-list' });
  const foot = el('div', { class: 'pl-foot' });
  [[head], [warnBox], [searchWrap], [resultsBox], [listBox], [foot]].forEach(([node]) => node && root.appendChild(node));
  tab.root.appendChild(root);

  function ask(type, payload) {
    return new Promise((resolve, reject) => {
      const requestId = ctx.uuid.v4();
      pending.set(requestId, { resolve, reject, at: Date.now() });
      ctx.sendToBackend(Object.assign({ type, requestId }, payload || {}));
      setTimeout(() => {
        if (pending.has(requestId)) {
          pending.delete(requestId);
          reject(new Error('Timed out waiting for the extension backend'));
        }
      }, 15000);
    });
  }

  function navigate(path) {
    try {
      window.history.pushState({}, '', path);
      window.dispatchEvent(new PopStateEvent('popstate'));
    } catch {
      window.location.assign(path);
    }
  }

  function autoAdvanceOn() {
    return !(state.settings && state.settings.autoAdvance === false);
  }

  function nextItem() {
    const unstarted = state.items.find(item => !item.lastChatAt);
    if (unstarted) return unstarted;
    return state.items.reduce((oldest, item) => {
      if (!oldest) return item;
      return (item.lastChatAt || 0) < (oldest.lastChatAt || 0) ? item : oldest;
    }, null);
  }

  // A card with no chat yet should open a conversation, not its profile page.
  async function startChat(item) {
    try {
      const res = await fetch('/api/v1/chats', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ character_id: item.characterId }),
      });
      if (res.ok) {
        const payload = await res.json();
        const chatId = (payload && payload.chat ? payload.chat.id : payload && payload.id) || null;
        if (chatId) {
          navigate('/chat/' + chatId);
          return;
        }
      }
    } catch { /* fall through to the profile page */ }
    navigate('/characters/' + item.characterId);
  }

  function resume(item) {
    if (item.chatId) navigate('/chat/' + item.chatId);
    else startChat(item);
  }

  let pendingDelete = null;

  function deleteCard(item, button) {
    if (pendingDelete !== item.characterId) {
      pendingDelete = item.characterId;
      button.textContent = 'Confirm?';
      button.classList.add('pl-icon-danger');
      setTimeout(() => {
        if (pendingDelete === item.characterId) {
          pendingDelete = null;
          button.textContent = '🗑';
          button.classList.remove('pl-icon-danger');
        }
      }, 4000);
      return;
    }
    pendingDelete = null;
    mutate('playlist:delete', { characterId: item.characterId });
  }

  function renderItem(item, nextId) {
    const sub = item.chatId
      ? relativeTime(item.lastChatAt) + (item.chatCount > 1 ? ' · ' + item.chatCount + ' chats' : '')
      : 'not started';
    return el('div', { class: 'pl-item' + (item.characterId === nextId ? ' is-next' : ''), 'data-character-id': item.characterId }, [
      avatarNode(item),
      el('div', { class: 'pl-meta' }, [
        el('div', { class: 'pl-name', text: displayLabel(item), title: displayLabel(item) }),
        el('div', { class: 'pl-sub', text: sub }),
      ]),
      el('div', { class: 'pl-actions' }, [
        el('button', { class: 'pl-icon', title: 'Move up', text: '↑', onclick: () => mutate('playlist:move', { characterId: item.characterId, delta: -1 }) }),
        el('button', { class: 'pl-icon', title: 'Move down', text: '↓', onclick: () => mutate('playlist:move', { characterId: item.characterId, delta: 1 }) }),
        el('button', { class: 'pl-icon', title: 'Archive (finished)', text: '✓', onclick: () => mutate('playlist:done', { characterId: item.characterId }) }),
        el('button', { class: 'pl-icon', title: 'Remove from queue', text: '×', onclick: () => mutate('playlist:remove', { characterId: item.characterId }) }),
        el('button', {
          class: 'pl-icon',
          title: 'Delete this card from Lumiverse',
          text: '🗑',
          onclick: (event) => deleteCard(item, event.currentTarget),
        }),
        el('button', { class: 'pl-btn pl-btn-primary', text: item.chatId ? 'Resume' : 'Start', onclick: () => resume(item) }),
      ]),
    ]);
  }

  function renderResults() {
    resultsBox.textContent = '';
    if (!searchResults.length) return;
    const rows = searchResults.map(card => el('div', {
      class: 'pl-result',
      onclick: async () => {
        searchResults = [];
        searchInput.value = '';
        await mutate('playlist:add', { characterId: card.id });
      },
    }, [
      avatarNode(card),
      el('div', { class: 'pl-meta' }, [el('div', { class: 'pl-name', text: displayLabel(card) })]),
    ]));
    resultsBox.appendChild(el('div', { class: 'pl-results' }, rows));
  }

  function render() {
    const autoOn = autoAdvanceOn();
    autoButton.textContent = 'Auto-next ' + (autoOn ? 'on' : 'off');
    autoButton.classList.toggle('pl-btn-primary', autoOn);

    const next = nextItem();
    nextButton.textContent = next ? 'Next up: ' + (next.nickname || next.name) : 'Queue empty';
    nextButton.disabled = !next || busy;
    nextButton.onclick = () => next && resume(next);

    warnBox.textContent = '';
    const missing = state.missingPermissions || [];
    if (missing.length) {
      const names = missing.map(p => (p === 'chats' ? 'Chats' : 'Characters')).join(' and ');
      warnBox.appendChild(el('div', { class: 'pl-warn' }, [
        el('div', { text: 'Playlist needs the ' + names + ' permission.' }),
        el('div', { class: 'pl-sub', text: 'Grant it in Extensions → Playlist → Permissions, then reopen this tab.' }),
      ]));
      searchWrap.style.display = 'none';
      listBox.textContent = '';
      foot.textContent = '';
      return;
    }
    searchWrap.style.display = '';

    listBox.textContent = '';
    if (!state.items.length) {
      listBox.appendChild(el('div', { class: 'pl-empty', text: 'Nothing queued yet. Search above to add the characters you are playing.' }));
    } else {
      state.items.forEach(item => listBox.appendChild(renderItem(item, next ? next.characterId : null)));
    }

    foot.textContent = '';
    if (state.items.length || state.doneCount) {
      foot.appendChild(el('span', { text: state.doneCount + ' archived' }));
      foot.appendChild(el('span', { text: state.items.length + ' in rotation' }));
    }
  }

  let advanceTimer = null;

  // After you send in a queued character's chat, move to the next card in the
  // queue so a rotation can be worked through without back-navigation. The
  // reply keeps generating server-side and is waiting when you come back.
  async function advanceFrom(chatId) {
    if (busy) return;
    busy = true;
    try {
      const res = await ask('playlist:advance', { chatId });
      if (res.state) state = res.state;
      render();
      if (res.next) {
        if (ctx.toast && ctx.toast.info) ctx.toast.info('Next up: ' + displayLabel(res.next));
        if (res.next.chatId) navigate('/chat/' + res.next.chatId);
        else await startChat(res.next);
      }
    } catch { /* switching is best-effort */ } finally {
      busy = false;
    }
  }

  async function mutate(type, payload) {
    if (busy) return;
    busy = true;
    try {
      const res = await ask(type, payload);
      state = res.state || state;
      tab.setBadge(state.items.length ? String(state.items.length) : null);
    } catch (err) {
      if (ctx.toast && ctx.toast.error) ctx.toast.error(err.message);
    } finally {
      busy = false;
      render();
    }
  }

  let debounce = null;
  searchInput.addEventListener('input', () => {
    clearTimeout(debounce);
    const query = searchInput.value.trim();
    if (!query) { searchResults = []; renderResults(); return; }
    debounce = setTimeout(async () => {
      try {
        const res = await ask('playlist:search', { query });
        searchResults = res.results || [];
        renderResults();
      } catch { /* search is best-effort */ }
    }, 220);
  });

  const unsubSent = ctx.events.on('MESSAGE_SENT', (payload) => {
    if (!autoAdvanceOn()) return;
    if (!payload || !payload.chatId) return;
    const message = payload.message;
    if (!message || message.is_user !== true) return;
    if ((state.items || []).length < 2) return;
    clearTimeout(advanceTimer);
    advanceTimer = setTimeout(() => { advanceFrom(payload.chatId); }, 900);
  });

  const unsub = ctx.onBackendMessage((payload) => {
    if (!payload || !payload.requestId) return;
    const waiter = pending.get(payload.requestId);
    if (!waiter) return;
    pending.delete(payload.requestId);
    if (payload.type === 'playlist:error') waiter.reject(new Error(payload.error || 'Backend error'));
    else waiter.resolve(payload);
  });

  render();
  const refresh = () => ask('playlist:get').then(res => {
    state = res.state || state;
    tab.setBadge(state.items.length ? String(state.items.length) : null);
    render();
  }).catch(err => {
    warnBox.textContent = '';
    warnBox.appendChild(el('div', { class: 'pl-warn', text: 'Could not load playlist: ' + err.message }));
  });

  refresh();
  const unsubActivate = tab.onActivate(() => { refresh(); });

  return () => {
    clearTimeout(debounce);
    clearTimeout(advanceTimer);
    unsubSent();
    for (const [, waiter] of pending) waiter.reject(new Error('Extension unloaded'));
    pending.clear();
    unsubActivate();
    unsub();
    tab.destroy();
    removeStyle();
    ctx.dom.cleanup();
  };
}
