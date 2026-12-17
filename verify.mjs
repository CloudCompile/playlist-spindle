import { writeFile } from 'node:fs/promises';
const list = async () => (await (await fetch('http://[::1]:9222/json/list')).json());
const ver = await (await fetch('http://[::1]:9222/json/version')).json();
const bws = new WebSocket(ver.webSocketDebuggerUrl); const bp = new Map(); let bid = 0;
bws.addEventListener('message', e => { const m = JSON.parse(e.data); if (bp.has(m.id)) { bp.get(m.id)(m); bp.delete(m.id); } });
await new Promise(r => bws.addEventListener('open', r));
const bsend = (m, p = {}) => new Promise(res => { const i = ++bid; bp.set(i, res); bws.send(JSON.stringify({ id: i, method: m, params: p })); });
const created = await bsend('Target.createTarget', { url: 'https://lumiverse.cjhauser.me/', background: true });
const targetId = created.result.targetId;
let t = null;
for (let i = 0; i < 40 && !t; i++) { await new Promise(r => setTimeout(r, 800)); t = (await list()).find(x => x.id === targetId); }
const ws = new WebSocket(t.webSocketDebuggerUrl); const pend = new Map(); let id = 0;
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } });
await new Promise(r => ws.addEventListener('open', r));
const send = (method, params = {}) => new Promise(res => { const i = ++id; pend.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (expression) => (await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })).result?.result?.value;

for (let i = 0; i < 30; i++) {
  const st = await ev('document.readyState + "|" + location.href + "|" + document.body.innerText.length');
  if (String(st).startsWith('complete') && Number(String(st).split('|')[2]) > 200) break;
  await new Promise(r => setTimeout(r, 1000));
}
console.log('state:', await ev('document.readyState + " | " + location.pathname'));
await new Promise(r => setTimeout(r, 4000));
console.log('playlist root present:', await ev('!!document.querySelector(".pl-root")'));
console.log('queue label present:', await ev('[...document.querySelectorAll("*")].some(n => n.children.length === 0 && /^Queue$/.test(n.textContent||""))'));
console.log('extension errors:', await ev('JSON.stringify(window.__spindleErrors || null)'));
// activate our tab by clicking the sidebar entry labelled Queue
const clicked = await ev(`(() => {
  const node = [...document.querySelectorAll('button, [role="button"], div')].find(n => (n.textContent || '').trim() === 'Queue' && n.offsetParent !== null);
  if (!node) return 'no queue button';
  node.click();
  return 'clicked';
})()`);
console.log('activate:', clicked);
await new Promise(r => setTimeout(r, 2500));
const shot = await send('Page.captureScreenshot', { format: 'png' });
if (shot.result?.data) { await writeFile('/tmp/playlist-tab.png', Buffer.from(shot.result.data, 'base64')); console.log('screenshot saved'); }
console.log('panel html length:', await ev('(document.querySelector(".pl-root")||{innerHTML:""}).innerHTML.length'));
console.log('panel text:', String(await ev('(document.querySelector(".pl-root")||{innerText:""}).innerText')).slice(0, 300));
ws.close();
