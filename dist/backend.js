// Playlist — Spindle backend. Stores the queue in per-user storage and enriches
// it with each card's latest chat, so every device sees the same rotation.
const KEY = 'playlist.json';
const MAX_ITEMS = 100;

function normalize(data) {
  if (!data || !Array.isArray(data.items)) return { items: [], done: [], settings: { autoAdvance: true } };
  return {
    items: data.items.filter(it => it && typeof it.characterId === 'string'),
    done: Array.isArray(data.done) ? data.done : [],
    settings: { autoAdvance: !(data.settings && data.settings.autoAdvance === false) },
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

function withConcurrency(items, limit, worker) {
  const results = new Array(items.length);
  let cursor = 0;
  async function run() {
    while (cursor < items.length) {
      const index = cursor++;
      results[index] = await worker(items[index], index);
    }
  }
  const runners = [];
  for (let i = 0; i < Math.min(limit, items.length); i++) runners.push(run());
  return Promise.all(runners).then(() => results);
}

// Every card is resolved by id and every latest chat by characterId, so a
// library larger than one page never produces "(deleted card)" rows.
async function enrich(entries, userId) {
  return withConcurrency(entries, 6, async entry => {
    let card = null;
    let cardError = null;
    try { card = await spindle.characters.get(entry.characterId, userId); } catch (err) { cardError = String(err && err.message ? err.message : err); }

    let chat = null;
    let chatCount = 0;
    try {
      const res = await spindle.chats.list({ characterId: entry.characterId, limit: 50, userId });
      const chats = res.data || [];
      chatCount = typeof res.total === 'number' ? res.total : chats.length;
      for (const candidate of chats) {
        if (!chat || candidate.updated_at > chat.updated_at) chat = candidate;
      }
    } catch { /* leave the row unstarted */ }

    return {
      characterId: entry.characterId,
      addedAt: entry.addedAt || null,
      name: card ? card.name : (cardError ? '(unavailable: ' + cardError.slice(0, 60) + ')' : '(deleted card)'),
      nickname: (card && card.extensions && card.extensions.alternate_character_name) || null,
      avatarUrl: card ? card.avatar_url || null : null,
      chatId: chat ? chat.id : null,
      lastChatAt: chat ? chat.updated_at : null,
      chatCount,
    };
  });
}

async function buildState(userId) {
  const store = await load(userId);
  const missing = missingPermissions();
  if (missing.length) {
    return { items: [], doneCount: store.done.length, missingPermissions: missing, settings: store.settings };
  }
  const items = await enrich(store.items, userId);
  const named = items.filter(it => it.name && !it.name.startsWith('(')).length;
  spindle.log.info('state: ' + items.length + ' items, ' + named + ' named' + (named < items.length && items.length ? ' (' + items[0].name + ')' : ''));
  return { items, doneCount: store.done.length, missingPermissions: [], settings: store.settings };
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

    if (type === 'playlist:settings') {
      const store = await load(userId);
      if (payload.autoAdvance !== undefined) store.settings.autoAdvance = !!payload.autoAdvance;
      await save(userId, store);
      reply(userId, requestId, { type: 'playlist:state', state: await buildState(userId) });
      return;
    }

    // Called after the user sends a message in a queued character's chat: work
    // out which character comes next so the client can jump straight there.
    if (type === 'playlist:advance') {
      const chatId = String(payload.chatId || '');
      const store = await load(userId);
      if (!chatId || store.items.length < 2) {
        reply(userId, requestId, { type: 'playlist:advance', characterId: null, next: null });
        return;
      }
      let characterId = null;
      try {
        const chat = await spindle.chats.get(chatId, userId);
        characterId = chat ? chat.character_id : null;
      } catch { characterId = null; }
      const index = characterId ? store.items.findIndex(it => it.characterId === characterId) : -1;
      if (index === -1) {
        reply(userId, requestId, { type: 'playlist:advance', characterId, next: null });
        return;
      }
      const nextEntry = store.items[(index + 1) % store.items.length];
      const [next] = await enrich([nextEntry], userId);
      spindle.log.info('advance: ' + characterId + ' -> ' + nextEntry.characterId);
      reply(userId, requestId, { type: 'playlist:advance', characterId, next });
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
        const res = await spindle.characters.list({ search: query, limit: 20, userId });
        results = res.data || [];
      } catch {
        const res = await spindle.characters.list({ limit: 200, userId });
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

    if (type === 'playlist:delete') {
      const characterId = String(payload.characterId || '');
      if (!characterId) throw new Error('characterId is required');
      if (!spindle.permissions.has('characters')) throw new Error('The Characters permission is required to delete a card');
      await spindle.characters.delete(characterId, userId);
      const store = await load(userId);
      store.items = store.items.filter(it => it.characterId !== characterId);
      store.done = store.done.filter(it => it.characterId !== characterId);
      await save(userId, store);
      reply(userId, requestId, { type: 'playlist:state', state: await buildState(userId), deleted: characterId });
      return;
    }

    if (type === 'playlist:reset') {
      await save(userId, { items: [], done: [], settings: (await load(userId)).settings });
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
