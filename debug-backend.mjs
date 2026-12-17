const TOKEN = process.env.LUMI_TOKEN;
const BASE = 'http://127.0.0.1:7862/api/v1';
const api = async (p) => { const r = await fetch(BASE + p, { headers: { Authorization: `Bearer ${TOKEN}` } }); return { status: r.status, body: await r.json().catch(() => null) }; };
console.log('search param:', JSON.stringify(await api('/characters?limit=3&search=Claire')).slice(0, 200));
console.log('plain list:', JSON.stringify((await api('/characters?limit=2')).body?.data?.map?.(c => c.name)));
