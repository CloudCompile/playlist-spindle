// Playlist — Spindle backend. Stores the queue in per-user storage and enriches
// it with each card's latest chat, so every device sees the same rotation.
const KEY = 'playlist.json';
const MAX_ITEMS = 100;

function normalize(data) {
  if (!data || !Array.isArray(data.items)) return { items: [], done: [] };
  return {
    items: data.items.filter(it => it && typeof it.characterId === 'string'),
    done: Array.isArray(data.done) ? data.done : [],
  };
}

async function load(userId) {
  const data = await spindle.userStorage.getJson(KEY, { fallback: { items: [], done: [] }, userId });
  return normalize(data);
}

async function save(userId, data) {
  await spindle.userStorage.setJson(KEY, data, { userId, indent: 2 });
}

function missingPermissions() {
  const missing = [];
  if (!spindle.permissions.has('chats')) missing.push('chats');
  if (!spindle.permissions.has('characters')) missing.push('characters');
  return missing;
}

async function snapshotCharacters() {
  const res = await spindle.characters.list({ limit: 200 });
  return new Map((res.data || []).map(c => [c.id, c]));
}

async function snapshotChats() {
  const res = await spindle.chats.list({ limit: 200 });
  const latest = new Map();
  const counts = new Map();
  for (const chat of res.data || []) {
    counts.set(chat.character_id, (counts.get(chat.character_id) || 0) + 1);
    const prev = latest.get(chat.character_id);
    if (!prev || chat.updated_at > prev.updated_at) latest.set(chat.character_id, chat);
  }
  return { latest, counts };
}

async function buildState(userId) {
  const store = await load(userId);
  const missing = missingPermissions();
  if (missing.length) {
    return { items: [], doneCount: store.done.length, missingPermissions: missing };
  }
  const [chars, chats] = await Promise.all([snapshotCharacters(), snapshotChats()]);
  const items = store.items.map(entry => {
    const card = chars.get(entry.characterId);
    const chat = chats.latest.get(entry.characterId);
    return {
      characterId: entry.characterId,
      addedAt: entry.addedAt || null,
      name: card ? card.name : '(deleted card)',
      nickname: (card && card.extensions && card.extensions.alternate_character_name) || null,
      avatarUrl: card ? card.avatar_url || null : null,
      chatId: chat ? chat.id : null,
      lastChatAt: chat ? chat.updated_at : null,
      chatCount: chats.counts.get(entry.characterId) || 0,
    };
  });
  return { items, doneCount: store.done.length, missingPermissions: [] };
}

function reply(userId, requestId, body) {
  spindle.sendToFrontend(Object.assign({ requestId }, body), userId);
}

spindle.onFrontendMessage(async (payload, userId) => {
  const type = payload && payload.type;
  const requestId = payload && payload.requestId;
  try {
    if (type === 'playlist:get') {
      reply(userId, requestId, { type: 'playlist:state', state: await buildState(userId) });
      return;
    }

    if (type === 'playlist:add') {
      const characterId = String(payload.characterId || '');
      if (!characterId) throw new Error('characterId is required');
      const store = await load(userId);
      if (store.items.length >= MAX_ITEMS) throw new Error('Playlist is full');
      if (!store.items.some(it => it.characterId === characterId)) {
        store.items.push({ characterId, addedAt: Math.floor(Date.now() / 1000) });
        await save(userId, store);
      }
      reply(userId, requestId, { type: 'playlist:state', state: await buildState(userId) });
      return;
    }

    if (type === 'playlist:remove') {
      const characterId = String(payload.characterId || '');
      const store = await load(userId);
      store.items = store.items.filter(it => it.characterId !== characterId);
      await save(userId, store);
      reply(userId, requestId, { type: 'playlist:state', state: await buildState(userId) });
      return;
    }

    if (type === 'playlist:done') {
      const characterId = String(payload.characterId || '');
      const store = await load(userId);
      store.items = store.items.filter(it => it.characterId !== characterId);
      store.done = [{ characterId, doneAt: Math.floor(Date.now() / 1000) }, ...store.done].slice(0, 100);
      await save(userId, store);
      reply(userId, requestId, { type: 'playlist:state', state: await buildState(userId) });
      return;
    }

    if (type === 'playlist:move') {
      const characterId = String(payload.characterId || '');
      const delta = Number(payload.delta) || 0;
      const store = await load(userId);
      const index = store.items.findIndex(it => it.characterId === characterId);
      const target = index + delta;
      if (index >= 0 && target >= 0 && target < store.items.length) {
        const [entry] = store.items.splice(index, 1);
        store.items.splice(target, 0, entry);
        await save(userId, store);
      }
      reply(userId, requestId, { type: 'playlist:state', state: await buildState(userId) });
      return;
    }

    if (type === 'playlist:search') {
      const query = String(payload.query || '').trim();
      if (!query) {
        reply(userId, requestId, { type: 'playlist:search', results: [] });
        return;
      }
      let results = [];
      try {
        const res = await spindle.characters.list({ search: query, limit: 20 });
        results = res.data || [];
      } catch {
        const res = await spindle.characters.list({ limit: 200 });
        const needle = query.toLowerCase();
        results = (res.data || []).filter(c => String(c.name || '').toLowerCase().includes(needle)).slice(0, 20);
      }
      reply(userId, requestId, {
        type: 'playlist:search',
        results: results.map(c => ({
          id: c.id,
          name: c.name,
          nickname: (c.extensions && c.extensions.alternate_character_name) || null,
          avatarUrl: c.avatar_url || null,
        })),
      });
      return;
    }

    if (type === 'playlist:reset') {
      await save(userId, { items: [], done: [] });
      reply(userId, requestId, { type: 'playlist:state', state: await buildState(userId) });
      return;
    }

    throw new Error('Unknown request type: ' + String(type));
  } catch (err) {
    spindle.sendToFrontend({
      type: 'playlist:error',
      requestId,
      error: (err && err.message) ? err.message : String(err),
    }, userId);
  }
});

spindle.log.info('Playlist extension loaded');
