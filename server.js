// server.js — Ước Nguyện Pháo Hoa v2.1
const http = require('http');
const fs   = require('fs');
const path = require('path');

const isVercel = !!(process.env.VERCEL || process.env.VERCEL_ENV);
const PORT     = process.env.PORT || 3000;

const PUBLIC     = path.join(__dirname, 'public');
const DATA_DIR   = isVercel ? '/tmp/data'    : path.join(__dirname, 'data');
const UPLOAD_DIR = isVercel ? '/tmp/uploads' : path.join(__dirname, 'public', 'uploads');
const DATA_FILE  = path.join(DATA_DIR, 'wishes.json');

[UPLOAD_DIR, DATA_DIR].forEach(d => { try { fs.mkdirSync(d, { recursive: true }); } catch(e){} });
if (!fs.existsSync(DATA_FILE)) fs.writeFileSync(DATA_FILE, '[]');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css':  'text/css',
  '.js':   'application/javascript',
  '.json': 'application/json',
  '.png':  'image/png',
  '.jpg':  'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif':  'image/gif',
  '.webp': 'image/webp',
  '.ico':  'image/x-icon',
  '.svg':  'image/svg+xml',
};

// ── Helpers ────────────────────────────────────────────────────────
function readWishes() {
  try { return JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')); }
  catch(e) { return []; }
}
function writeWishes(data) {
  fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2), 'utf8');
}
function jsonRes(res, code, obj) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Access-Control-Allow-Origin': '*' });
  res.end(JSON.stringify(obj));
}
function htmlRes(res, html) {
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(html);
}

function parseMultipart(buffer, boundary) {
  const fields = {}, files = {};
  const sep = Buffer.from('--' + boundary);
  const parts = [];
  let start = 0, limit = 0;
  while (start < buffer.length && limit++ < 1000) {
    const idx = buffer.indexOf(sep, start);
    if (idx === -1) break;
    const end = buffer.indexOf(sep, idx + sep.length);
    if (end === -1 || end <= start) break;
    parts.push(buffer.slice(idx + sep.length + 2, end - 2));
    start = end;
  }
  parts.forEach(part => {
    const headerEnd = part.indexOf('\r\n\r\n');
    if (headerEnd === -1) return;
    const headerStr = part.slice(0, headerEnd).toString();
    const body      = part.slice(headerEnd + 4);
    const nameMatch     = headerStr.match(/name="([^"]+)"/);
    const filenameMatch = headerStr.match(/filename="([^"]+)"/);
    const ctMatch       = headerStr.match(/Content-Type:\s*(\S+)/i);
    if (!nameMatch) return;
    const fn = nameMatch[1];
    if (filenameMatch) {
      files[fn] = { filename: filenameMatch[1], contentType: ctMatch ? ctMatch[1] : 'application/octet-stream', data: body };
    } else {
      fields[fn] = body.toString('utf8').trim();
    }
  });
  return { fields, files };
}

// ── Route handler ──────────────────────────────────────────────────
function handleRequest(req, res) {
  const parsed   = new URL(req.url, 'http://localhost');
  const pathname = parsed.pathname.replace(/\/+$/, '') || '/';

  res.setHeader('Access-Control-Allow-Origin', '*');

  // ── GET /api ────────────────────────────────────────────────────
  if (req.method === 'GET' && pathname === '/api') {
    const wishes = readWishes()
      .map(w => ({ id: w.id, name: w.name, wish: w.wish, photo: w.photo, time: w.time }))
      .sort((a, b) => b.time.localeCompare(a.time));
    return jsonRes(res, 200, { wishes, total: wishes.length });
  }

  // ── POST /submit ────────────────────────────────────────────────
  if (req.method === 'POST' && pathname === '/submit') {
    let chunks = [];
    req.on('data', c => chunks.push(c));
    req.on('end', () => {
      try {
        const buffer = Buffer.concat(chunks);
        const ct = req.headers['content-type'] || '';
        const bm = ct.match(/boundary=(.+)$/);
        if (!bm) return jsonRes(res, 400, { error: 'Bad request' });

        const { fields, files } = parseMultipart(buffer, bm[1].trim());
        const name  = (fields.name  || '').trim();
        const phone = (fields.phone || '').trim();
        const wish  = (fields.wish  || '').trim();
        if (!name) return jsonRes(res, 400, { error: 'Vui lòng nhập họ và tên' });
        if (!wish) return jsonRes(res, 400, { error: 'Vui lòng nhập điều ước' });

        let photoUrl = '';
        if (files.photo && files.photo.data.length > 0) {
          const ext = path.extname(files.photo.filename || '.jpg') || '.jpg';
          const fn  = 'photo_' + Date.now() + '_' + Math.random().toString(36).slice(2) + ext;
          fs.writeFileSync(path.join(UPLOAD_DIR, fn), files.photo.data);
          photoUrl = '/uploads/' + fn;
        }

        const w = {
          id:    Date.now().toString(36) + Math.random().toString(36).slice(2),
          name:  name.slice(0, 100),
          phone: phone.slice(0, 20),
          wish:  wish.slice(0, 300),
          photo: photoUrl,
          time:  new Date().toISOString(),
        };
        const wishes = readWishes();
        wishes.push(w);
        if (wishes.length > 500) wishes.splice(0, wishes.length - 500);
        writeWishes(wishes);
        return jsonRes(res, 200, { success: true, id: w.id, name: w.name, wish: w.wish, photo: w.photo });
      } catch(e) {
        return jsonRes(res, 500, { error: 'Lỗi máy chủ: ' + e.message });
      }
    });
    return;
  }

  // ── POST /delete ────────────────────────────────────────────────
  if (req.method === 'POST' && pathname === '/delete') {
    let body = '';
    req.on('data', c => body += c);
    req.on('end', () => {
      try {
        const { id } = JSON.parse(body);
        let wishes = readWishes();
        const before = wishes.length;
        wishes = wishes.filter(w => w.id !== id);
        if (wishes.length < before) { writeWishes(wishes); return jsonRes(res, 200, { success: true }); }
        else return jsonRes(res, 404, { error: 'Không tìm thấy điều ước' });
      } catch(e) { return jsonRes(res, 400, { error: 'Lỗi: ' + e.message }); }
    });
    return;
  }

  // ── POST /delete-all ────────────────────────────────────────────
  if (req.method === 'POST' && pathname === '/delete-all') {
    try { writeWishes([]); return jsonRes(res, 200, { success: true }); }
    catch(e) { return jsonRes(res, 500, { error: 'Lỗi máy chủ' }); }
  }

  // ── GET /admin ──────────────────────────────────────────────────
  if (req.method === 'GET' && (pathname === '/admin' || pathname === '/admin.html')) {
    const adminFile = path.join(PUBLIC, 'admin.html');
    const html = fs.readFileSync(adminFile, 'utf8');
    return htmlRes(res, html);
  }

  // ── GET /uploads/* ───────────────────────────────────────────────
  if (req.method === 'GET' && pathname.startsWith('/uploads/')) {
    const fn  = pathname.slice(9);
    const fp  = path.join(UPLOAD_DIR, fn);
    if (!fp.startsWith(UPLOAD_DIR)) { res.writeHead(403); return res.end('Forbidden'); }
    fs.readFile(fp, (err, data) => {
      if (err) { res.writeHead(404); return res.end('Not Found'); }
      const mime = MIME[path.extname(fp).toLowerCase()] || 'application/octet-stream';
      res.writeHead(200, { 'Content-Type': mime });
      res.end(data);
    });
    return;
  }

  // ── Static files ─────────────────────────────────────────────────
  // Only serve known static files — never fall through to index.html for API paths
  const fp = path.join(PUBLIC, pathname === '/' ? 'index.html' : pathname);
  if (!fp.startsWith(PUBLIC)) { res.writeHead(403); return res.end('Forbidden'); }

  fs.readFile(fp, (err, data) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('404 Not Found: ' + pathname);
    }
    const mime = MIME[path.extname(fp).toLowerCase()] || 'application/octet-stream';
    res.writeHead(200, { 'Content-Type': mime });
    res.end(data);
  });
}

// ── Admin HTML ─────────────────────────────────────────────────────
function adminHTML() {
  return `<!DOCTYPE html>
<html lang="vi">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>🎇 Quản Trị Pháo Hoa</title>
<style>
*, *::before, *::after { margin:0; padding:0; box-sizing:border-box; }
:root {
  --bg:#080b1a; --surface:rgba(255,255,255,0.05); --border:rgba(255,255,255,0.1);
  --gold:#FFD700; --pink:#FF6B9D; --purple:#9B59B6;
  --red:#ff4d4d; --green:#4dff91;
  --text:rgba(255,255,255,0.85); --muted:rgba(255,255,255,0.4);
}
body {
  background:var(--bg); color:var(--text);
  font-family:'Segoe UI',system-ui,sans-serif; min-height:100vh;
}
body::before {
  content:''; position:fixed; inset:0; pointer-events:none; z-index:0;
  background-image:
    radial-gradient(1px 1px at 12% 18%,rgba(255,255,255,.6) 0%,transparent 100%),
    radial-gradient(1px 1px at 35% 55%,rgba(255,255,255,.4) 0%,transparent 100%),
    radial-gradient(1.5px 1.5px at 58% 22%,rgba(255,255,255,.7) 0%,transparent 100%),
    radial-gradient(1px 1px at 75% 68%,rgba(255,255,255,.4) 0%,transparent 100%),
    radial-gradient(1px 1px at 90% 15%,rgba(255,255,255,.5) 0%,transparent 100%),
    radial-gradient(1px 1px at 22% 85%,rgba(255,255,255,.3) 0%,transparent 100%),
    radial-gradient(1px 1px at 62% 82%,rgba(255,255,255,.5) 0%,transparent 100%);
}
.layout { position:relative; z-index:1; max-width:980px; margin:0 auto; padding:24px 20px 60px; }

/* Header */
.header {
  display:flex; align-items:center; justify-content:space-between;
  flex-wrap:wrap; gap:12px; margin-bottom:24px;
  padding-bottom:18px; border-bottom:1px solid var(--border);
}
.header-title { font-size:20px; font-weight:700; }
.header-title span {
  background:linear-gradient(135deg,var(--gold),var(--pink));
  -webkit-background-clip:text; -webkit-text-fill-color:transparent; background-clip:text;
}
.header-sub { font-size:12px; color:var(--muted); margin-top:3px; }
.header-actions { display:flex; gap:8px; flex-wrap:wrap; align-items:center; }

/* Stats */
.stats { display:grid; grid-template-columns:repeat(auto-fit,minmax(130px,1fr)); gap:10px; margin-bottom:20px; }
.stat { background:var(--surface); border:1px solid var(--border); border-radius:12px; padding:14px 16px; }
.stat-val { font-size:26px; font-weight:700; color:var(--gold); }
.stat-lbl { font-size:11px; color:var(--muted); margin-top:2px; }

/* Toolbar */
.toolbar { display:flex; gap:10px; flex-wrap:wrap; margin-bottom:16px; align-items:center; }
.search {
  flex:1; min-width:180px;
  background:var(--surface); border:1px solid var(--border); border-radius:10px;
  color:var(--text); font-size:14px; font-family:inherit;
  padding:10px 14px; outline:none; transition:border-color 0.2s;
}
.search:focus { border-color:rgba(255,215,0,0.5); }
.search::placeholder { color:var(--muted); }

/* Buttons */
.btn {
  padding:9px 16px; border-radius:9px; border:1px solid var(--border);
  background:var(--surface); color:var(--text); font-size:13px; font-family:inherit;
  cursor:pointer; transition:all 0.15s; white-space:nowrap;
}
.btn:hover { background:rgba(255,255,255,0.1); }
.btn.danger { border-color:rgba(255,77,77,0.35); color:var(--red); }
.btn.danger:hover { background:rgba(255,77,77,0.12); border-color:rgba(255,77,77,0.6); }
.btn.primary { background:linear-gradient(135deg,var(--pink),var(--purple)); border:none; color:#fff; font-weight:600; }
.btn.primary:hover { opacity:0.88; }
.btn:disabled { opacity:0.35; cursor:not-allowed; }
.btn-sm { padding:6px 12px; font-size:12px; }

/* Table */
.table-wrap { background:var(--surface); border:1px solid var(--border); border-radius:14px; overflow:hidden; }
table { width:100%; border-collapse:collapse; }
thead th {
  background:rgba(255,255,255,0.035); padding:12px 16px;
  font-size:11px; font-weight:600; text-transform:uppercase; letter-spacing:.5px;
  color:var(--muted); text-align:left; border-bottom:1px solid var(--border);
}
tbody tr { border-bottom:1px solid rgba(255,255,255,0.05); transition:background 0.12s; }
tbody tr:last-child { border-bottom:none; }
tbody tr:hover { background:rgba(255,255,255,0.03); }
td { padding:13px 16px; font-size:14px; vertical-align:middle; }

.td-name strong { display:block; font-weight:600; color:#fff; }
.td-name small  { font-size:12px; color:var(--muted); margin-top:2px; display:block; }
.td-wish { color:rgba(255,255,255,0.65); font-style:italic; }
.td-time { font-size:12px; color:var(--muted); white-space:nowrap; }

.badge { display:inline-block; padding:2px 8px; border-radius:20px; font-size:10px; font-weight:700; vertical-align:middle; margin-left:4px; }
.badge-new { background:rgba(77,255,145,0.15); color:var(--green); border:1px solid rgba(77,255,145,0.3); }

/* Empty / Loading */
.empty { text-align:center; padding:56px 20px; color:var(--muted); }
.empty .ico { font-size:44px; margin-bottom:12px; }
.empty p { font-size:14px; }
.empty small { font-size:12px; color:rgba(255,255,255,0.25); display:block; margin-top:6px; }

.spinner-wrap { text-align:center; padding:56px; }
.spinner {
  width:34px; height:34px; border:3px solid rgba(255,255,255,0.08); border-top-color:var(--gold);
  border-radius:50%; animation:spin .8s linear infinite; margin:0 auto 12px;
}
@keyframes spin { to { transform:rotate(360deg); } }

/* Toast */
#toast {
  position:fixed; bottom:20px; right:20px; z-index:9999;
  background:#12172e; border:1px solid var(--border); border-radius:10px;
  padding:11px 18px; font-size:13px; color:var(--text);
  transform:translateY(60px); opacity:0;
  transition:all 0.28s cubic-bezier(0.34,1.56,0.64,1); pointer-events:none;
}
#toast.show { transform:translateY(0); opacity:1; }
#toast.ok  { border-color:rgba(77,255,145,0.4); color:var(--green); }
#toast.err { border-color:rgba(255,77,77,0.4);  color:var(--red); }

/* Modal */
.overlay {
  position:fixed; inset:0; background:rgba(0,0,0,0.72); z-index:1000;
  display:flex; align-items:center; justify-content:center;
  opacity:0; pointer-events:none; transition:opacity 0.18s;
}
.overlay.open { opacity:1; pointer-events:all; }
.modal {
  background:#0d1126; border:1px solid var(--border); border-radius:16px;
  padding:26px 28px; max-width:380px; width:92%; text-align:center;
}
.modal h3 { font-size:17px; margin-bottom:8px; }
.modal p  { font-size:13px; color:var(--muted); margin-bottom:20px; line-height:1.5; }
.modal-btns { display:flex; gap:10px; justify-content:center; }

/* Nav */
.nav-link {
  padding:8px 13px; border-radius:8px; font-size:12px; color:var(--muted);
  text-decoration:none; border:1px solid var(--border); background:var(--surface);
  transition:all 0.15s;
}
.nav-link:hover { color:var(--text); background:rgba(255,255,255,0.07); }

@media(max-width:620px) {
  .header { flex-direction:column; align-items:flex-start; }
  .stats { grid-template-columns:1fr 1fr; }
  .td-time { display:none; }
  thead th:nth-child(3) { display:none; }
  td:nth-child(3) { display:none; }
}
</style>
</head>
<body>
<div class="layout">

  <div class="header">
    <div>
      <div class="header-title">🎇 <span>Quản Trị Pháo Hoa</span></div>
      <div class="header-sub">Quản lý điều ước hiển thị trên màn hình LED</div>
    </div>
    <div class="header-actions">
      <a class="nav-link" href="/" target="_blank">📱 Form gửi</a>
      <a class="nav-link" href="/show.html" target="_blank">🖥️ Màn hình</a>
      <button class="btn primary" onclick="loadWishes()">↺ Làm mới</button>
    </div>
  </div>

  <div class="stats">
    <div class="stat"><div class="stat-val" id="s-total">—</div><div class="stat-lbl">Tổng điều ước</div></div>
    <div class="stat"><div class="stat-val" id="s-today">—</div><div class="stat-lbl">Hôm nay</div></div>
    <div class="stat"><div class="stat-val" id="s-last">—</div><div class="stat-lbl">Gần nhất</div></div>
  </div>

  <div class="toolbar">
    <input class="search" id="searchInput" type="text" placeholder="🔍  Tìm theo tên hoặc điều ước..." oninput="filterWishes()">
    <button class="btn danger" id="deleteAllBtn" onclick="confirmDeleteAll()" disabled>🗑 Xóa tất cả</button>
  </div>

  <div class="table-wrap">
    <div id="tableContainer">
      <div class="spinner-wrap"><div class="spinner"></div><p style="color:var(--muted);font-size:13px">Đang tải...</p></div>
    </div>
  </div>

</div>

<!-- Modal -->
<div class="overlay" id="overlay">
  <div class="modal">
    <h3 id="modalTitle">⚠️ Xác nhận</h3>
    <p id="modalMsg"></p>
    <div class="modal-btns">
      <button class="btn" onclick="closeModal()">Hủy</button>
      <button class="btn danger" id="modalOk">Xóa</button>
    </div>
  </div>
</div>

<div id="toast"></div>

<script>
let allWishes = [];

async function loadWishes() {
  try {
    const res  = await fetch("/api?_=" + Date.now());
    const text = await res.text();
    let data;
    try { data = JSON.parse(text); }
    catch(e) { throw new Error("Phản hồi không hợp lệ: " + text.slice(0, 100)); }
    allWishes = data.wishes || [];
    renderStats();
    renderTable(allWishes);
  } catch(e) {
    setTable('<div class="empty"><div class="ico">⚠️</div><p>Không load được dữ liệu<small>' + esc(e.message) + '</small></p></div>');
    toast("❌ " + e.message, "err");
  }
}

function renderStats() {
  const today = new Date().toISOString().slice(0,10);
  document.getElementById('s-total').textContent = allWishes.length;
  document.getElementById('s-today').textContent = allWishes.filter(w => (w.time||'').startsWith(today)).length;
  const last = allWishes[0];
  document.getElementById('s-last').textContent = last
    ? new Date(last.time).toLocaleTimeString('vi-VN',{hour:'2-digit',minute:'2-digit'})
    : '—';
}

function filterWishes() {
  const q = document.getElementById('searchInput').value.toLowerCase();
  renderTable(q ? allWishes.filter(w => (w.name||'').toLowerCase().includes(q) || (w.wish||'').toLowerCase().includes(q)) : allWishes);
}

function renderTable(list) {
  document.getElementById('deleteAllBtn').disabled = allWishes.length === 0;
  if (!list.length) {
    setTable('<div class="empty"><div class="ico">🌟</div><p>' + (allWishes.length ? 'Không tìm thấy kết quả.' : 'Chưa có điều ước nào.') + '</p></div>');
    return;
  }
  const today = new Date().toISOString().slice(0,10);
  const rows = list.map(w => {
    const isNew = (w.time||'').startsWith(today);
    const time  = w.time ? new Date(w.time).toLocaleString('vi-VN') : '—';
    const wish  = (w.wish||'').length > 90 ? w.wish.slice(0,90)+'…' : (w.wish||'');
    return '<tr>' +
      '<td class="td-name"><strong>' + esc(w.name||'') + (isNew ? '<span class="badge badge-new">Mới</span>' : '') + '</strong>' +
        '<small>' + esc(w.phone || 'Không có SĐT') + '</small></td>' +
      '<td class="td-wish">' + esc(wish) + '</td>' +
      '<td class="td-time">' + time + '</td>' +
      '<td><button class="btn btn-sm danger" onclick="confirmDel(\'' + esc(w.id) + '\')">🗑 Xóa</button></td>' +
    '</tr>';
  }).join('');
  setTable('<table><thead><tr>' +
    '<th>Họ và tên</th><th>Điều ước</th><th>Thời gian</th><th style="width:80px">Xóa</th>' +
    '</tr></thead><tbody>' + rows + '</tbody></table>');
}

function setTable(html) { document.getElementById('tableContainer').innerHTML = html; }
function esc(s) {
  return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

// Delete one
function confirmDel(id) {
  const w = allWishes.find(x => x.id === id);
  document.getElementById('modalTitle').textContent = '🗑 Xóa điều ước';
  document.getElementById('modalMsg').textContent = w
    ? 'Xóa điều ước của "' + w.name + '"? Hành động này không thể hoàn tác.'
    : 'Xác nhận xóa? Không thể hoàn tác.';
  document.getElementById('modalOk').onclick = async () => {
    closeModal();
    try {
      const r = await fetch('/delete', { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({id}) });
      const d = await r.json();
      if (d.success) { toast('✅ Đã xóa', 'ok'); loadWishes(); }
      else toast('❌ ' + (d.error||'Lỗi'), 'err');
    } catch(e) { toast('❌ Lỗi kết nối', 'err'); }
  };
  openModal();
}

// Delete all
function confirmDeleteAll() {
  document.getElementById('modalTitle').textContent = '🗑 Xóa tất cả';
  document.getElementById('modalMsg').textContent = 'Xóa toàn bộ ' + allWishes.length + ' điều ước? Không thể hoàn tác.';
  document.getElementById('modalOk').onclick = async () => {
    closeModal();
    try {
      const r = await fetch('/delete-all', { method:'POST' });
      const d = await r.json();
      if (d.success) { toast('✅ Đã xóa tất cả', 'ok'); loadWishes(); }
      else toast('❌ ' + (d.error||'Lỗi'), 'err');
    } catch(e) { toast('❌ Lỗi kết nối', 'err'); }
  };
  openModal();
}

function openModal()  { document.getElementById('overlay').classList.add('open'); }
function closeModal() { document.getElementById('overlay').classList.remove('open'); }
document.getElementById('overlay').addEventListener('click', e => { if (e.target.id==='overlay') closeModal(); });

let toastT;
function toast(msg, type) {
  const el = document.getElementById('toast');
  el.textContent = msg; el.className = 'show ' + (type||'');
  clearTimeout(toastT);
  toastT = setTimeout(() => el.className = '', 3000);
}

loadWishes();
setInterval(loadWishes, 12000);
</script>
</body>
</html>`;
}

// ── Server ─────────────────────────────────────────────────────────
const server = http.createServer(handleRequest);

if (isVercel) {
  module.exports = (req, res) => server.emit('request', req, res);
} else {
  server.listen(PORT, () => {
    console.log('');
    console.log('  🎆 Ước Nguyện Pháo Hoa đang chạy!');
    console.log('');
    console.log('  📱 Form gửi:       http://localhost:' + PORT + '/');
    console.log('  🎇 Màn hình LED:   http://localhost:' + PORT + '/show.html');
    console.log('  ⚙️  Trang quản trị: http://localhost:' + PORT + '/admin');
    console.log('');
    console.log('  Nhấn Ctrl+C để dừng');
    console.log('');
  });
}
