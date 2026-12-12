'use strict';
// 4%定投法实验室 - 轻量后端：静态托管 + 账号认证 + 策略云存储
// 零第三方依赖，仅用 Node.js 内置模块。密码 scrypt 加盐哈希，会话用 httpOnly cookie。
// 数据全部存服务端本地 JSON（用 volume 挂载持久化），前端不再保存任何策略。

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = Number(process.env.PORT) || 80;
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const USERS_FILE = path.join(DATA_DIR, 'users.json');
const STRATEGIES_FILE = path.join(DATA_DIR, 'strategies.json');
const PUBLIC_FILE = path.join(__dirname, 'public', 'index.html');

const MAX_BODY = 2 * 1024 * 1024;      // 2MB
const MAX_STRATEGIES = 1000;
const NAME_RE = /^[A-Za-z0-9_-]{3,32}$/;
const COOKIE_NAME = 'dca_session';
const SESSION_DAYS = 30;

// 会话表（内存）：token -> { user, exp }。重启后失效，需重新登录。
const sessions = new Map();

// ---------- 数据层（同步读写 + 原子落盘，单线程无竞态） ----------
function ensureData() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(USERS_FILE)) atomicWrite(USERS_FILE, { users: {} });
  if (!fs.existsSync(STRATEGIES_FILE)) atomicWrite(STRATEGIES_FILE, {});
}
function readJSON(file, fallback) {
  try {
    const obj = JSON.parse(fs.readFileSync(file, 'utf8'));
    return obj && typeof obj === 'object' ? obj : fallback;
  } catch (e) {
    return fallback;
  }
}
function atomicWrite(file, obj) {
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(obj), 'utf8');
  fs.renameSync(tmp, file);
}
function readUsers() { return readJSON(USERS_FILE, { users: {} }); }
function readStrategies() { return readJSON(STRATEGIES_FILE, {}); }

// ---------- 认证 ----------
function hashPassword(password, salt) {
  return crypto.scryptSync(password, salt, 64).toString('hex');
}
function safeEqual(a, b) {
  const ba = Buffer.from(String(a), 'hex');
  const bb = Buffer.from(String(b), 'hex');
  return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
}
function newToken() { return crypto.randomBytes(32).toString('hex'); }
function parseCookies(req) {
  const out = {};
  const raw = req.headers.cookie || '';
  raw.split(';').forEach(part => {
    const i = part.indexOf('=');
    if (i > -1) out[part.slice(0, i).trim()] = part.slice(i + 1).trim();
  });
  return out;
}
function currentUser(req) {
  const token = parseCookies(req)[COOKIE_NAME];
  const s = sessions.get(token);
  if (!s) return null;
  if (s.exp < Date.now()) { sessions.delete(token); return null; }
  return s.user;
}
function sessionHeader(token) {
  return { 'Set-Cookie': `${COOKIE_NAME}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_DAYS * 86400}` };
}

// ---------- HTTP 工具 ----------
function sendJSON(res, status, obj, headers) {
  const body = JSON.stringify(obj);
  const h = Object.assign({
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store'
  }, headers || {});
  res.writeHead(status, h);
  res.end(body);
}
function readBody(req, cb) {
  const chunks = [];
  let size = 0, tooBig = false;
  req.on('data', c => {
    size += c.length;
    if (size > MAX_BODY) { tooBig = true; req.destroy(); return; }
    chunks.push(c);
  });
  req.on('end', () => {
    if (tooBig) return;
    let body;
    try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); }
    catch (e) { return cb({ error: '请求体不是合法 JSON' }); }
    cb(null, body);
  });
  req.on('error', () => {});
}
function requireAuth(req, res) {
  const user = currentUser(req);
  if (!user) { sendJSON(res, 401, { ok: false, error: '未登录或会话已过期' }); return null; }
  return user;
}

// ---------- 路由 ----------
const server = http.createServer((req, res) => {
  let url;
  try { url = new URL(req.url, 'http://localhost'); }
  catch (e) { return sendJSON(res, 400, { ok: false, error: '请求地址无效' }); }
  const p = url.pathname;

  if (p === '/api/health') {
    return sendJSON(res, 200, { ok: true });
  }

  // 注册
  if (p === '/api/register' && req.method === 'POST') {
    return readBody(req, (err, body) => {
      if (err) return sendJSON(res, 400, { ok: false, error: err.error });
      const username = (body && body.username || '').toString().trim();
      const password = body && body.password;
      if (!NAME_RE.test(username)) {
        return sendJSON(res, 400, { ok: false, error: '用户名需为 3-32 位字母、数字、下划线或连字符' });
      }
      if (typeof password !== 'string' || password.length < 6 || password.length > 128) {
        return sendJSON(res, 400, { ok: false, error: '密码需为 6-128 位' });
      }
      const db = readUsers();
      if (db.users[username]) {
        return sendJSON(res, 409, { ok: false, error: '该用户名已存在' });
      }
      const salt = crypto.randomBytes(16).toString('hex');
      db.users[username] = { salt, hash: hashPassword(password, salt), createdAt: new Date().toISOString() };
      atomicWrite(USERS_FILE, db);

      const st = readStrategies();
      if (!Array.isArray(st[username])) { st[username] = []; atomicWrite(STRATEGIES_FILE, st); }

      const token = newToken();
      sessions.set(token, { user: username, exp: Date.now() + SESSION_DAYS * 86400000 });
      return sendJSON(res, 200, { ok: true, username }, sessionHeader(token));
    });
  }

  // 登录
  if (p === '/api/login' && req.method === 'POST') {
    return readBody(req, (err, body) => {
      if (err) return sendJSON(res, 400, { ok: false, error: err.error });
      const username = (body && body.username || '').toString().trim();
      const password = body && body.password;
      const db = readUsers();
      const rec = db.users[username];
      // 用户不存在时也做一次哈希计算，减小用户枚举的时序差异
      const salt = rec ? rec.salt : '00000000000000000000000000000000';
      const hash = typeof password === 'string' ? hashPassword(password, salt) : '';
      if (!rec || !safeEqual(hash, rec.hash)) {
        return sendJSON(res, 401, { ok: false, error: '用户名或密码错误' });
      }
      const token = newToken();
      sessions.set(token, { user: username, exp: Date.now() + SESSION_DAYS * 86400000 });
      return sendJSON(res, 200, { ok: true, username }, sessionHeader(token));
    });
  }

  // 登出
  if (p === '/api/logout' && req.method === 'POST') {
    const token = parseCookies(req)[COOKIE_NAME];
    if (token) sessions.delete(token);
    return sendJSON(res, 200, { ok: true }, { 'Set-Cookie': `${COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0` });
  }

  // 当前用户
  if (p === '/api/me') {
    const user = currentUser(req);
    if (!user) return sendJSON(res, 401, { ok: false, error: '未登录' });
    return sendJSON(res, 200, { ok: true, username: user });
  }

  // 策略读写（按登录用户隔离，不再用访问码）
  if (p === '/api/strategies') {
    const user = requireAuth(req, res);
    if (!user) return;

    if (req.method === 'GET') {
      const st = readStrategies();
      const strategies = Array.isArray(st[user]) ? st[user] : [];
      return sendJSON(res, 200, { ok: true, strategies, updatedAt: st.__updatedAt || null });
    }

    if (req.method === 'POST') {
      return readBody(req, (err, body) => {
        if (err) return sendJSON(res, 400, { ok: false, error: err.error });
        if (!body || !Array.isArray(body.strategies)) {
          return sendJSON(res, 400, { ok: false, error: '缺少 strategies 数组' });
        }
        if (body.strategies.length > MAX_STRATEGIES) {
          return sendJSON(res, 400, { ok: false, error: '策略数量超过上限 ' + MAX_STRATEGIES });
        }
        const st = readStrategies();
        st[user] = body.strategies;
        st.__updatedAt = new Date().toISOString();
        try {
          atomicWrite(STRATEGIES_FILE, st);
          return sendJSON(res, 200, { ok: true, count: body.strategies.length, updatedAt: st.__updatedAt });
        } catch (e) {
          return sendJSON(res, 500, { ok: false, error: '写入数据失败：' + e.message });
        }
      });
    }

    res.setHeader('Allow', 'GET, POST');
    return sendJSON(res, 405, { ok: false, error: '不支持的请求方法' });
  }

  // 静态页面：非 API 请求一律返回应用入口
  if (req.method === 'GET' || req.method === 'HEAD') {
    fs.readFile(PUBLIC_FILE, (err, data) => {
      if (err) {
        res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
        return res.end('index.html 缺失');
      }
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-cache, no-store, must-revalidate'
      });
      res.end(req.method === 'HEAD' ? undefined : data);
    });
    return;
  }

  res.writeHead(404);
  res.end('not found');
});

ensureData();
server.listen(PORT, '0.0.0.0', () => {
  console.log('dca-lab 已启动，端口 ' + PORT + '，数据目录 ' + DATA_DIR);
});
