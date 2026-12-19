import { JSDOM } from 'jsdom';

const TOKEN = process.env.LUMI_TOKEN;
const BASE = 'http://127.0.0.1:7862/api/v1';
const api = async (path) => {
  const res = await fetch(BASE + path, { headers: { Authorization: `Bearer ${TOKEN}` } });
  if (!res.ok) throw new Error(`${path} -> ${res.status}`);
  return res.json();
};

const dom = new JSDOM('<!doctype html><html><body><div id="app"></div></body></html>', { url: 'https://lumiverse.test/' });
globalThis.window = dom.window;
globalThis.document = dom.window.document;
globalThis.PopStateEvent = dom.window.PopStateEvent;
globalThis.HTMLElement = dom.window.HTMLElement;

const storage = new Map();
globalThis.__deleted = [];
const withAvatar = (c) => ({ ...c, avatar_url: c.avatar_path ? `/api/v1/characters/${c.id}/avatar` : null });
let backendHandler = null;
let frontendHandler = null;
globalThis.__eventHandlers = {};

globalThis.spindle = {
  userStorage: {
    getJson: async (path, opts = {}) => (storage.has(path) ? storage.get(path) : opts.fallback),
    setJson: async (path, value) => { storage.set(path, JSON.parse(JSON.stringify(value))); },
  },
  permissions: { has: () => true },
  characters: {
    list: async ({ search, limit = 50 } = {}) => {
      const rows = await api(`/characters?limit=${limit}${search ? `&search=${encodeURIComponent(search)}` : ''}`);
      const data = Array.isArray(rows) ? rows : rows.data || [];
      return { data: data.map(withAvatar), total: data.length };
    },
    deleted: [],
    delete: async (id) => { globalThis.__deleted.push(id); return true; },
    get: async (id) => {
      const res = await api(`/characters/${id}`);
      const card = res.character || res;
      return card && card.id ? withAvatar(card) : null;
    },
  },
  chats: {
    get: async (chatId) => {
      const rows = await api(`/chats?limit=200`);
      const all = Array.isArray(rows) ? rows : rows.data || [];
      return all.find(c => c.id === chatId) || null;
    },
    list: async ({ limit = 50, characterId } = {}) => {
      const rows = await api(`/chats?limit=200`);
      const all = Array.isArray(rows) ? rows : rows.data || [];
      const data = characterId ? all.filter(c => c.character_id === characterId) : all;
      return { data: data.slice(0, limit), total: data.length };
    },
  },
  log: { info: (m) => console.log('  [backend]', m) },
  sendToFrontend: (payload) => { if (frontendHandler) frontendHandler(payload); },
  onFrontendMessage: (fn) => { backendHandler = fn; },
};

await import('./dist/backend.js');

const tabs = new Map();
const ctx = {
  dom: { addStyle: () => () => {}, cleanup: () => {} },
  ui: {
    registerDrawerTab: (opts) => {
      const root = document.createElement('div');
      document.getElementById('app').appendChild(root);
      const handle = {
        opts, root, badge: null, destroyed: false,
        setBadge(t) { this.badge = t; }, setTitle() {}, setShortName() {}, activate() {},
        destroy() { this.destroyed = true; }, activateFns: [],
        onActivate(fn) { this.activateFns.push(fn); return () => {}; },
      };
      tabs.set(opts.id, handle);
      return handle;
    },
  },
  uuid: { v4: () => globalThis.crypto.randomUUID() },
  sendToBackend: (payload) => backendHandler(payload, 'user-1'),
  events: {
    on: (name, fn) => {
      (globalThis.__eventHandlers[name] = globalThis.__eventHandlers[name] || []).push(fn);
      return () => { globalThis.__eventHandlers[name] = (globalThis.__eventHandlers[name] || []).filter(f => f !== fn); };
    },
  },
  onBackendMessage: (fn) => { frontendHandler = fn; return () => {}; },
  toast: { error: (m) => console.log('  [toast]', m), info: (m) => console.log('  [toast]', m) },
};

const realFetch = globalThis.fetch;
globalThis.fetch = async (url, init) => {
  if (typeof url === 'string' && url.endsWith('/api/v1/chats') && init && init.method === 'POST') {
    return { ok: true, json: async () => ({ id: 'chat-created-1', character_id: JSON.parse(init.body).character_id }) };
  }
  return realFetch(url, init);
};

const mod = await import('./dist/frontend.js');
const cleanup = mod.setup(ctx);
const tick = (ms = 60) => new Promise(r => setTimeout(r, ms));
await tick(600);

const tab = tabs.get('playlist');
const say = (ok, msg) => console.log(`${ok ? 'PASS' : 'FAIL'}  ${msg}`);
say(!!tab, 'drawer tab registered');
say(tab && tab.opts.shortName === 'Queue', 'sidebar label is "Queue"');
say(tab && /Nothing queued yet/.test(tab.root.textContent), 'empty state renders');

// Search through the real API and add the first hit
const input = tab.root.querySelector('input[type=search]');
input.value = 'cheated on your bully';
input.dispatchEvent(new dom.window.Event('input'));
await tick(1200);
const results = [...tab.root.querySelectorAll('.pl-result')];
say(results.length > 0, `search returned ${results.length} result(s)`);
const first = results.find(r => /cheated on your bully/i.test(r.textContent)) || results[0];
const clickedLabel = first.querySelector('.pl-name')?.textContent || '';
first.click();
await tick(900);

say(storage.get('playlist.json')?.items?.length === 1, 'item persisted to user storage');
say(tab.badge === '1', 'tab badge shows queue size');
const row = tab.root.querySelector('.pl-item');
say(!!row && row.textContent.includes(clickedLabel.split(' · ').pop()), 'queue row shows the clicked card: ' + (row ? row.querySelector('.pl-name').textContent : 'none') + ' (clicked: ' + clickedLabel + ')');
say(/not started|ago|just now/.test(row.textContent), 'row shows chat state');

// Next up + resume
const nextBtn = [...tab.root.querySelectorAll('button')].find(b => /Next up/.test(b.textContent));
say(!!nextBtn, 'next-up button present');
const resumeBtn = [...row.querySelectorAll('button')].find(b => /Resume|Start/.test(b.textContent));
resumeBtn.click();
await tick(120);
const path = dom.window.location.pathname;
say(path === '/chat/chat-created-1', `Start creates a chat and opens it: ${path}`);

// Chat-backed card: seed straight through the backend, then refresh on activate
const withChatId = '088c1138-5120-43b0-8b58-3ab844b4b86d'; // "You cheated on your bully", has a chat
let sawState = null;
frontendHandler = ((orig) => (payload) => { if (payload.type === 'playlist:state') sawState = payload.state; orig(payload); })(frontendHandler);
backendHandler({ type: 'playlist:add', requestId: 'seed-1', characterId: withChatId }, 'user-1');
await tick(800);
tab.activateFns.forEach(fn => fn());
await tick(1200);

const rows2 = [...tab.root.querySelectorAll('.pl-item')];
say(rows2.length === 2, `queue has ${rows2.length} rows after seeding`);
const chatRow = rows2.find(r => /cheated on your bully/i.test(r.textContent));
say(!!chatRow, 'chat-backed row rendered: ' + (chatRow ? chatRow.querySelector('.pl-name').textContent : 'none'));
say(!!chatRow && /(ago|just now)/.test(chatRow.textContent), 'chat-backed row shows last chatted at');
const resumeBtn2 = chatRow && [...chatRow.querySelectorAll('button')].find(b => b.textContent === 'Resume');
say(!!resumeBtn2, 'Resume button shown for a card with a chat');
if (resumeBtn2) { resumeBtn2.click(); await tick(120); }
const resumedPath = dom.window.location.pathname;
say(/^\/chat\/[0-9a-f-]{36}$/.test(resumedPath), `resume opens the chat: ${resumedPath}`);

// Reorder + archive
dom.window.history.pushState({}, '', '/');
const targetRow = chatRow;
const archive = [...targetRow.querySelectorAll('button')].find(b => b.textContent === '✓');
archive.click();
await tick(900);
say(tab.root.querySelectorAll('.pl-item').length === 1, 'archive removes just that row');
say(storage.get('playlist.json')?.done?.length === 1, 'archive recorded in history');

// Delete-from-queue button (deletes the card after a confirm click)
const remaining = tab.root.querySelector('.pl-item');
const trash = [...remaining.querySelectorAll('button')].find(b => b.textContent === '🗑');
say(!!trash, 'delete button present on the row');
trash.click();
await tick(120);
say(trash.textContent === 'Confirm?', 'first click arms the delete');
trash.click();
await tick(900);
const targetId = remaining.getAttribute('data-character-id');
say(globalThis.__deleted.length === 1 && globalThis.__deleted[0] === targetId, `delete targets the clicked row (${targetId})`);
say(tab.root.querySelectorAll('.pl-item').length === 0, 'deleted card leaves the queue');
say((storage.get('playlist.json')?.items || []).length === 0, 'queue storage no longer holds it');

// ── Auto-advance after sending a message ───────────────────────────────────
dom.window.history.pushState({}, '', '/');
const emit = (payload) => (globalThis.__eventHandlers.MESSAGE_SENT || []).forEach(fn => fn(payload));

storage.set('playlist.json', {
  items: [
    { characterId: '088c1138-5120-43b0-8b58-3ab844b4b86d', addedAt: 1 },
    { characterId: 'ffc2a7b1-8f26-4779-ae19-71421eb3e8a2', addedAt: 2 },
  ],
  done: [],
});
tab.activateFns.forEach(fn => fn());
await tick(1500);
const autoRows = [...tab.root.querySelectorAll('.pl-item')];
say(autoRows.length === 2, `auto-advance fixture: ${autoRows.length} rows queued`);
const autoBtn = [...tab.root.querySelectorAll('button')].find(b => /Auto-next/.test(b.textContent));
say(!!autoBtn && / on$/.test(autoBtn.textContent), 'auto-next toggle shows on by default');

function stateItem(characterId) {
  return (sawState?.items || []).find(it => it.characterId === characterId);
}
const firstItem = stateItem('088c1138-5120-43b0-8b58-3ab844b4b86d');
const secondItem = stateItem('ffc2a7b1-8f26-4779-ae19-71421eb3e8a2');
say(!!firstItem?.chatId && !!secondItem?.chatId, 'both fixture cards have chats');

dom.window.history.pushState({}, '', '/chat/' + firstItem.chatId);
emit({ chatId: firstItem.chatId, message: { is_user: false, role: 'assistant' } });
await tick(1400);
say(dom.window.location.pathname === '/chat/' + firstItem.chatId, 'an assistant message does not advance');

emit({ chatId: firstItem.chatId, message: { is_user: true } });
await tick(1400);
say(dom.window.location.pathname === '/chat/' + secondItem.chatId, `a sent message advances to the next card: ${dom.window.location.pathname}`);

// Wraps from the last card back to the first
dom.window.history.pushState({}, '', '/chat/' + secondItem.chatId);
emit({ chatId: secondItem.chatId, message: { is_user: true } });
await tick(1400);
say(dom.window.location.pathname === '/chat/' + firstItem.chatId, `advancing off the end wraps to the first card: ${dom.window.location.pathname}`);

// Feed a chat outside the queue: no advance
dom.window.history.pushState({}, '', '/chat/' + firstItem.chatId);
emit({ chatId: 'not-a-queued-chat', message: { is_user: true } });
await tick(1400);
say(dom.window.location.pathname === '/chat/' + firstItem.chatId, 'a chat outside the queue does not advance');

// Turning the toggle off stops the switching
autoBtn.click();
await tick(900);
say(storage.get('playlist.json')?.settings?.autoAdvance === false, 'toggle persists autoNext=false');
say(/ off$/.test(autoBtn.textContent), 'toggle now shows off');
dom.window.history.pushState({}, '', '/chat/' + firstItem.chatId);
emit({ chatId: firstItem.chatId, message: { is_user: true } });
await tick(1400);
say(dom.window.location.pathname === '/chat/' + firstItem.chatId, 'auto-next off leaves you in the chat');

cleanup();
say(tab.destroyed, 'cleanup destroys the tab');
