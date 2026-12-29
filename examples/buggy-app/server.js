// Demo app with planted bugs, used by the examples and the e2e tests. Zero dependencies.
//   node server.js [--port 0]      (0 = random free port; prints "listening http://127.0.0.1:<port>")
//   BUGGY_FIXED=1 node server.js   (orders save is fixed: 201 + success toast)
import http from 'node:http';
import { randomBytes } from 'node:crypto';

const argPort = process.argv.indexOf('--port');
const PORT = Number(argPort > 0 ? process.argv[argPort + 1] : process.env.PORT ?? 0);
const FIXED = process.env.BUGGY_FIXED === '1';
const USERS = { 'demo@example.com': { password: 'demo-pass', role: 'admin', name: 'Demo Admin' }, 'viewer@example.com': { password: 'viewer-pass', role: 'viewer', name: 'Viewer' } };
const sessions = new Map();
const orders = [{ id: 1, customer: 'Acme Corp', total: 1200 }, { id: 2, customer: 'Globex', total: 640 }];

const PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Buggy App</title><style>
*{box-sizing:border-box}body{margin:0;font:14px/1.5 system-ui,sans-serif;color:#1f2937;background:#f8fafc}
header{display:flex;align-items:center;gap:20px;padding:0 24px;height:52px;background:#0f172a;color:#fff}header b{font-weight:600}
nav{display:flex;gap:16px}nav a{color:#cbd5e1;text-decoration:none}nav a:hover{color:#fff}#who{margin-left:auto;color:#94a3b8;font-size:13px}
main{max-width:960px;margin:24px auto;padding:0 24px}h1{font-size:22px;margin:0 0 16px}
table{width:100%;border-collapse:collapse;background:#fff;border:1px solid #e2e8f0}th,td{text-align:left;padding:8px 12px;border-bottom:1px solid #e2e8f0}
button{font:inherit;padding:7px 14px;border:1px solid #cbd5e1;border-radius:6px;background:#fff;cursor:pointer}button.primary{background:#1d4ed8;color:#fff;border-color:#1d4ed8}
button.danger{color:#b91c1c;border-color:#fca5a5}input{font:inherit;padding:7px 10px;border:1px solid #cbd5e1;border-radius:6px;width:100%}
form.login{max-width:340px;margin:60px auto;background:#fff;border:1px solid #e2e8f0;border-radius:8px;padding:24px;display:grid;gap:12px}
label{display:grid;gap:4px;font-size:13px;color:#475569}.toast{position:fixed;top:16px;right:16px;padding:10px 16px;border-radius:6px;color:#fff}
.toast-error{background:#b91c1c}.toast-success{background:#15803d}.spinner{width:28px;height:28px;border:3px solid #cbd5e1;border-top-color:#1d4ed8;border-radius:50%;animation:s 1s linear infinite}
@keyframes s{to{transform:rotate(360deg)}}.row{display:flex;gap:12px;align-items:center;margin-bottom:16px}
</style></head><body><div id="app"></div><script>
const app=document.getElementById('app');
const h=(html)=>{app.innerHTML=html};
const toast=(text,ok)=>{const t=document.createElement('div');t.className='toast '+(ok?'toast-success':'toast-error');if(!ok)t.setAttribute('data-evrec-error','');t.setAttribute('role','status');t.textContent=text;document.body.append(t);setTimeout(()=>t.remove(),6000)};
const shell=(me,body)=>'<header><b>Buggy App</b><nav aria-label="Main"><a href="/">Home</a><a href="/orders">Orders</a><a href="/users">Users</a><a href="/settings">Settings</a><a href="/broken">Broken</a></nav><span id="who">'+me.name+' ('+me.role+')</span></header><main>'+body+'</main>';
async function go(path){
  if(path==='/login'){h('<form class="login" id="f"><h1>Sign in</h1><label>Email<input name="email" type="email" autocomplete="username"></label><label>Password<input name="password" type="password"></label><button class="primary" type="submit">Sign in</button><div id="err" role="alert"></div></form>');
    document.getElementById('f').onsubmit=async e=>{e.preventDefault();const d=Object.fromEntries(new FormData(e.target));const r=await fetch('/api/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(d)});if(r.ok){history.pushState(null,'','/');go('/')}else document.getElementById('err').textContent='Invalid email or password'};return}
  const r=await fetch('/api/me');if(r.status===401){history.replaceState(null,'','/login');return go('/login')}
  const me=await r.json();
  if(path==='/orders'){const list=await (await fetch('/api/orders')).json();
    h(shell(me,'<h1>Orders</h1><div class="row"><label style="flex:1">Customer<input id="customer" placeholder="Customer name"></label><button class="primary" id="save">Save</button></div><table><thead><tr><th>ID</th><th>Customer</th><th>Total</th></tr></thead><tbody>'+list.map(o=>'<tr><td>'+o.id+'</td><td>'+o.customer+'</td><td>'+o.total+'</td></tr>').join('')+'</tbody></table>'));
    document.getElementById('save').onclick=async()=>{const r=await fetch('/api/orders',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({customer:document.getElementById('customer').value})});if(r.ok)toast('Order saved',true);else toast('Could not save the order',false)};return}
  if(path==='/users'){let total;const avg=total/0;
    h(shell(me,'<h1>Users</h1><p>users.table.emptyState</p><table><thead><tr><th>Name</th><th>Last login</th><th>Score</th><th></th></tr></thead><tbody><tr><td>Ana Lima</td><td>'+undefined+'</td><td>'+(avg*0)+'</td><td><button class="danger" id="del">Delete user</button></td></tr></tbody></table>'));
    document.getElementById('del').onclick=async()=>{const r=await fetch('/api/users/1',{method:'DELETE'});if(r.ok)toast('User deleted',true);else toast('Not allowed ('+r.status+')',false)};return}
  if(path==='/settings'){h(shell(me,'<h1>Settings</h1><div aria-busy="true" class="spinner" aria-label="Loading settings"></div>'));fetch('/api/settings');return}
  if(path==='/broken'){h(shell(me,'<h1>Broken</h1><img src="/missing-logo.png" alt="Company logo" width="120" height="40">'));console.error('Failed to render widget: config is null');setTimeout(()=>{null.render()},50);return}
  h(shell(me,'<h1>Home</h1><p>Welcome back. Pick a section in the menu.</p><p id="events"></p>'));
  const es=new EventSource('/api/events');let n=0;es.onmessage=e=>{n++;document.getElementById('events')&&(document.getElementById('events').textContent='Events received: '+n);if(n>=3)es.close()};
}
document.addEventListener('click',e=>{const a=e.target.closest('a[href^="/"]');if(a){e.preventDefault();history.pushState(null,'',a.getAttribute('href'));go(a.getAttribute('href'))}});
addEventListener('popstate',()=>go(location.pathname));go(location.pathname);
</script></body></html>`;

const json = (res, code, body, headers = {}) => res.writeHead(code, { 'content-type': 'application/json', ...headers }).end(JSON.stringify(body));
const readBody = (req) => new Promise((ok) => { let s = ''; req.on('data', (d) => (s += d)); req.on('end', () => { try { ok(JSON.parse(s || '{}')); } catch { ok({}); } }); });
const userOf = (req) => sessions.get(/(?:^|;\s*)sid=([^;]+)/.exec(req.headers.cookie ?? '')?.[1]);

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const p = url.pathname;
  if (p === '/version') return json(res, 200, { version: '1.0.0', commit: 'abc1234' });
  if (p === '/api/login' && req.method === 'POST') {
    const { email, password } = await readBody(req);
    const u = USERS[email];
    if (!u || u.password !== password) return json(res, 401, { error: 'invalid_credentials' });
    const sid = randomBytes(16).toString('hex');
    sessions.set(sid, { email, role: u.role, name: u.name });
    return json(res, 200, { ok: true }, { 'set-cookie': `sid=${sid}; HttpOnly; SameSite=Strict; Path=/` });
  }
  if (p.startsWith('/api/')) {
    const me = userOf(req);
    if (!me) return json(res, 401, { error: 'unauthenticated' });
    if (p === '/api/me') return json(res, 200, me);
    if (p === '/api/orders' && req.method === 'GET') return json(res, 200, orders);
    if (p === '/api/orders' && req.method === 'POST') {
      const body = await readBody(req);
      if (!FIXED) return json(res, 500, { error: 'internal_error', detail: 'orders.total is not defined' });
      const o = { id: orders.length + 1, customer: body.customer || 'New customer', total: 0 };
      orders.push(o);
      return json(res, 201, o);
    }
    if (p.startsWith('/api/users/') && req.method === 'DELETE') return me.role === 'admin' ? json(res, 204, {}) : json(res, 403, { error: 'forbidden' });
    if (p === '/api/settings') { await new Promise((r) => setTimeout(r, 2600)); return json(res, 200, { theme: 'light' }); }
    if (p === '/api/events') {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' });
      let n = 0;
      const timer = setInterval(() => { n += 1; res.write(`data: {"n":${n}}\n\n`); if (n >= 3) { clearInterval(timer); res.end(); } }, 300);
      req.on('close', () => clearInterval(timer));
      return undefined;
    }
    return json(res, 404, { error: 'not_found' });
  }
  if (/\.(png|jpe?g|svg|ico)$/.test(p)) return res.writeHead(404).end();
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(PAGE);
});

server.listen(PORT, '127.0.0.1', () => console.log(`listening http://127.0.0.1:${server.address().port}`));
