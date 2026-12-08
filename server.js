// Procuro — marketplace reverso
// Backend: Node.js + Express + SQLite (node:sqlite, sem dependências nativas)
// "Quem procura, acha." — Poste o que procura. Quem tem, responde.
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const express = require('express');
const bcrypt = require('bcryptjs');
const nodemailer = require('nodemailer');
const multer = require('multer');
const { DatabaseSync } = require('node:sqlite');

const PORT = process.env.PORT || 3000;
const HOST = process.env.HOST || '0.0.0.0';
const DATA_DIR = process.env.DATA_DIR || __dirname;
const DB_PATH = process.env.DATABASE_PATH || path.join(DATA_DIR, 'procuro.db');
const UPLOADS_DIR = process.env.UPLOADS_DIR || path.join(DATA_DIR, 'uploads');
const PUBLIC_DIR = path.join(__dirname, 'public');
const BASE_URL = process.env.BASE_URL || '';
const CODE_TTL_MIN = 30;
const REQUEST_TTL_DAYS = 30;
const REPORTS_TO_HIDE = 3;
// Anti-spam: publicações por número de WhatsApp
const SPAM_MAX_PER_HOUR = 5;
const SPAM_MAX_PER_DAY = 20;
const RESP_MAX_PER_HOUR = 10;

fs.mkdirSync(UPLOADS_DIR, { recursive: true });
fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  whatsapp TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  verified INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS verification_codes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL,
  code TEXT NOT NULL,
  channel TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  expires_at TEXT NOT NULL,
  used INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS sessions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  token TEXT NOT NULL UNIQUE,
  user_id INTEGER NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  expires_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER REFERENCES users(id),
  type TEXT NOT NULL CHECK (type IN ('produto','servico')),
  title TEXT NOT NULL,
  category TEXT NOT NULL,
  description TEXT NOT NULL,
  city TEXT NOT NULL,
  uf TEXT NOT NULL,
  budget REAL,
  urgent INTEGER NOT NULL DEFAULT 0,
  name TEXT NOT NULL,
  whatsapp TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','closed')),
  hidden INTEGER NOT NULL DEFAULT 0,
  reports_count INTEGER NOT NULL DEFAULT 0,
  photos TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  expires_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS responses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  request_id INTEGER NOT NULL REFERENCES requests(id),
  user_id INTEGER REFERENCES users(id),
  name TEXT NOT NULL,
  message TEXT NOT NULL,
  price REAL,
  whatsapp TEXT NOT NULL,
  photo TEXT,
  hidden INTEGER NOT NULL DEFAULT 0,
  reports_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  target_type TEXT NOT NULL CHECK (target_type IN ('request','response')),
  target_id INTEGER NOT NULL,
  reporter_ip TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(target_type, target_id, reporter_ip)
);
CREATE TABLE IF NOT EXISTS ratings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  response_id INTEGER NOT NULL REFERENCES responses(id),
  rater_user_id INTEGER NOT NULL REFERENCES users(id),
  stars INTEGER NOT NULL CHECK (stars BETWEEN 1 AND 5),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(response_id, rater_user_id)
);
CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id),
  request_id INTEGER NOT NULL REFERENCES requests(id),
  response_id INTEGER REFERENCES responses(id),
  message TEXT NOT NULL,
  is_read INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS whatsapp_config (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  token TEXT,
  phone_number_id TEXT,
  template TEXT,
  language TEXT NOT NULL DEFAULT 'pt_BR',
  admin_password_hash TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_requests_created ON requests(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_requests_uf ON requests(uf);
CREATE INDEX IF NOT EXISTS idx_responses_request ON responses(request_id);
CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, is_read);
`);

// ---------- helpers ----------
function nowIso() { return new Date().toISOString(); }
function addMinutes(d, m) { return new Date(d.getTime() + m * 60000).toISOString(); }
function addDays(d, n) { return new Date(d.getTime() + n * 86400000).toISOString(); }
function normWhatsapp(w) { return String(w || '').replace(/\D/g, ''); }
function normEmail(e) { return String(e || '').trim().toLowerCase(); }
function waLink(number, text) {
  const n = normWhatsapp(number);
  const num = n.startsWith('55') ? n : '55' + n;
  return 'https://wa.me/' + num + (text ? '?text=' + encodeURIComponent(text) : '');
}
function publicUser(u) {
  if (!u) return null;
  return { id: u.id, name: u.name, whatsapp: u.whatsapp, email: u.email, verified: !!u.verified };
}
function parsePhotos(row) {
  try { return JSON.parse(row.photos || '[]'); } catch { return []; }
}
function requestPublic(r) {
  return {
    id: r.id, user_id: r.user_id, type: r.type, title: r.title, category: r.category,
    description: r.description, city: r.city, uf: r.uf, budget: r.budget,
    urgent: !!r.urgent, name: r.name, whatsapp: r.whatsapp, status: r.status,
    hidden: !!r.hidden, reports_count: r.reports_count, photos: parsePhotos(r),
    created_at: r.created_at, expires_at: r.expires_at,
    responses_count: r.responses_count || 0
  };
}
function responsePublic(x, rating) {
  return {
    id: x.id, request_id: x.request_id, user_id: x.user_id, name: x.name,
    message: x.message, price: x.price, whatsapp: x.whatsapp, photo: x.photo,
    hidden: !!x.hidden, reports_count: x.reports_count, created_at: x.created_at,
    rating_avg: rating ? rating.avg : null, rating_count: rating ? rating.count : 0
  };
}
function getWhatsappConfig() {
  return db.prepare('SELECT * FROM whatsapp_config WHERE id = 1').get() || null;
}
function getSessionUser(req) {
  const token = req.cookies && req.cookies.procuro_session;
  if (!token) return null;
  const s = db.prepare("SELECT * FROM sessions WHERE token = ? AND expires_at > datetime('now')").get(token);
  if (!s) return null;
  return db.prepare('SELECT * FROM users WHERE id = ?').get(s.user_id) || null;
}
function requireAuth(req, res, next) {
  const u = getSessionUser(req);
  if (!u) return res.status(401).json({ error: 'Faça login para continuar.' });
  req.user = u;
  next();
}
function isRequestOwner(req, r) {
  const u = getSessionUser(req);
  return !!(u && r.user_id && r.user_id === u.id);
}

// ---------- e-mail (SMTP opcional) ----------
let mailer = null;
if (process.env.SMTP_HOST && process.env.SMTP_USER) {
  mailer = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT || 587),
    secure: process.env.SMTP_SECURE === 'true',
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }
  });
}
async function sendEmail(to, subject, text) {
  if (!mailer) return false;
  try {
    await mailer.sendMail({
      from: process.env.SMTP_FROM || process.env.SMTP_USER,
      to, subject, text
    });
    return true;
  } catch (e) { console.error('SMTP falhou:', e.message); return false; }
}

// ---------- WhatsApp Cloud API (Meta) ----------
async function sendWhatsappCode(toNumber, code) {
  const cfg = getWhatsappConfig();
  if (!cfg || !cfg.token || !cfg.phone_number_id || !cfg.template) return false;
  const url = `https://graph.facebook.com/v21.0/${cfg.phone_number_id}/messages`;
  const body = {
    messaging_product: 'whatsapp',
    to: normWhatsapp(toNumber),
    type: 'template',
    template: {
      name: cfg.template,
      language: { code: cfg.language || 'pt_BR' },
      components: [{ type: 'body', parameters: [{ type: 'text', text: String(code) }] }]
    }
  };
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Authorization': 'Bearer ' + cfg.token, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15000)
    });
    if (!res.ok) { console.error('WhatsApp API:', res.status, await res.text()); return false; }
    return true;
  } catch (e) { console.error('WhatsApp API falhou:', e.message); return false; }
}

// ---------- código de verificação ----------
async function dispatchCode(user) {
  const code = String(Math.floor(100000 + Math.random() * 900000));
  const now = new Date();
  db.prepare('INSERT INTO verification_codes (email, code, channel, expires_at) VALUES (?, ?, ?, ?)')
    .run(user.email, code, 'pending', addMinutes(now, CODE_TTL_MIN));
  // 1) WhatsApp primeiro (se configurado)
  const waOk = await sendWhatsappCode(user.whatsapp, code);
  if (waOk) {
    db.prepare('UPDATE verification_codes SET channel = ? WHERE email = ? AND code = ?').run('whatsapp', user.email, code);
    return { channel: 'whatsapp' };
  }
  // 2) E-mail como reserva automática
  const mailOk = await sendEmail(user.email, 'Seu código do Procuro',
    `Olá, ${user.name}!\n\nSeu código de verificação do Procuro é: ${code}\n\nEle vale por ${CODE_TTL_MIN} minutos. Não compartilhe este código com ninguém.\n\nProcuro — Quem procura, acha.`);
  if (mailOk) {
    db.prepare('UPDATE verification_codes SET channel = ? WHERE email = ? AND code = ?').run('email', user.email, code);
    return { channel: 'email' };
  }
  // 3) Nenhum envio saiu: mostrar na tela com aviso, para ninguém ficar travado
  db.prepare('UPDATE verification_codes SET channel = ? WHERE email = ? AND code = ?').run('screen', user.email, code);
  return { channel: 'screen', code, warning: 'Não foi possível enviar o código por WhatsApp nem por e-mail. Use o código abaixo (ele só aparece aqui porque nenhum envio saiu).' };
}

// ---------- Express ----------
const app = express();
app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: true }));
app.use((req, res, next) => { // cookies sem dependência extra
  req.cookies = {};
  const h = req.headers.cookie;
  if (h) h.split(';').forEach(p => {
    const i = p.indexOf('=');
    if (i > -1) req.cookies[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim());
  });
  next();
});
app.use('/uploads', express.static(UPLOADS_DIR));
app.use(express.static(PUBLIC_DIR));

function setSessionCookie(res, user) {
  const token = crypto.randomBytes(32).toString('hex');
  db.prepare('INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)')
    .run(token, user.id, addDays(new Date(), 30));
  res.setHeader('Set-Cookie', `procuro_session=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${30 * 86400}`);
}
function clearSessionCookie(req, res) {
  const token = req.cookies && req.cookies.procuro_session;
  if (token) db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
  res.setHeader('Set-Cookie', 'procuro_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0');
}
function clientIp(req) {
  return (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').toString().split(',')[0].trim();
}

// ---------- upload de fotos ----------
const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, UPLOADS_DIR),
  filename: (req, file, cb) => cb(null, Date.now() + '-' + crypto.randomBytes(6).toString('hex') + path.extname(file.originalname).toLowerCase())
});
const upload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    if (/^image\/(jpeg|png|webp|gif)$/.test(file.mimetype)) cb(null, true);
    else cb(new Error('Envie apenas imagens (JPG, PNG, WebP ou GIF).'));
  }
});
const uploadPhotos = (field, max) => (req, res, next) => {
  upload.array(field, max)(req, res, err => {
    if (err) return res.status(400).json({ error: err.message });
    next();
  });
};

// ---------- auth ----------
app.post('/api/auth/signup', async (req, res) => {
  const { name, whatsapp, email, password } = req.body || {};
  if (!name || !whatsapp || !email || !password)
    return res.status(400).json({ error: 'Preencha nome, WhatsApp, e-mail e senha.' });
  if (String(password).length < 6)
    return res.status(400).json({ error: 'A senha precisa ter pelo menos 6 caracteres.' });
  if (normWhatsapp(whatsapp).length < 10)
    return res.status(400).json({ error: 'Informe um WhatsApp válido com DDD.' });
  const em = normEmail(email);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em))
    return res.status(400).json({ error: 'Informe um e-mail válido.' });
  const existing = db.prepare('SELECT * FROM users WHERE email = ?').get(em);
  if (existing) {
    if (existing.verified) return res.status(400).json({ error: 'Já existe uma conta com esse e-mail. Faça login.' });
    const out = await dispatchCode(existing);
    return res.json({ ok: true, email: em, pending_verification: true, ...out });
  }
  const hash = bcrypt.hashSync(password, 10);
  const info = db.prepare('INSERT INTO users (name, whatsapp, email, password_hash, verified) VALUES (?, ?, ?, ?, 0)')
    .run(String(name).trim(), normWhatsapp(whatsapp), em, hash);
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(info.lastInsertRowid);
  const out = await dispatchCode(user);
  res.json({ ok: true, email: em, pending_verification: true, ...out });
});

app.post('/api/auth/verify', async (req, res) => {
  const { email, code } = req.body || {};
  const em = normEmail(email);
  const row = db.prepare("SELECT * FROM verification_codes WHERE email = ? AND code = ? AND used = 0 AND expires_at > datetime('now') ORDER BY id DESC LIMIT 1")
    .get(em, String(code || '').trim());
  if (!row) return res.status(400).json({ error: 'Código inválido ou expirado. Peça um novo código.' });
  db.prepare('UPDATE verification_codes SET used = 1 WHERE id = ?').run(row.id);
  db.prepare('UPDATE users SET verified = 1 WHERE email = ?').run(em);
  const user = db.prepare('SELECT * FROM users WHERE email = ?').get(em);
  setSessionCookie(res, user);
  res.json({ ok: true, user: publicUser(user) });
});

app.post('/api/auth/resend', async (req, res) => {
  const em = normEmail(req.body && req.body.email);
  const user = db.prepare('SELECT * FROM users WHERE email = ?').get(em);
  if (!user) return res.status(404).json({ error: 'Conta não encontrada.' });
  if (user.verified) return res.json({ ok: true, already_verified: true });
  const out = await dispatchCode(user);
  res.json({ ok: true, ...out });
});

app.post('/api/auth/login', (req, res) => {
  const { email, password } = req.body || {};
  const user = db.prepare('SELECT * FROM users WHERE email = ?').get(normEmail(email));
  if (!user || !bcrypt.compareSync(String(password || ''), user.password_hash))
    return res.status(400).json({ error: 'E-mail ou senha incorretos.' });
  if (!user.verified) return res.status(403).json({ error: 'Conta ainda não verificada.', needs_verification: true, email: user.email });
  setSessionCookie(res, user);
  res.json({ ok: true, user: publicUser(user) });
});

app.post('/api/auth/logout', (req, res) => { clearSessionCookie(req, res); res.json({ ok: true }); });
app.get('/api/auth/me', (req, res) => {
  const u = getSessionUser(req);
  res.json({ user: publicUser(u) });
});

// ---------- pedidos ----------
const CATEGORIES = {
  produto: ['Peças', 'Eletrônicos', 'Eletrodomésticos', 'Móveis', 'Veículos', 'Roupas e calçados', 'Outros'],
  servico: ['Mecânica', 'Elétrica', 'Reforma e construção', 'Limpeza', 'Transporte', 'Beleza', 'Aulas e cursos', 'Outros']
};
app.get('/api/categories', (req, res) => res.json(CATEGORIES));

function spamBlocked(whatsapp) {
  const w = normWhatsapp(whatsapp);
  const hour = db.prepare("SELECT COUNT(*) c FROM requests WHERE whatsapp = ? AND created_at > datetime('now','-1 hour')").get(w).c;
  if (hour >= SPAM_MAX_PER_HOUR) return `Você já publicou ${SPAM_MAX_PER_HOUR} pedidos na última hora com esse WhatsApp. Aguarde um pouco.`;
  const day = db.prepare("SELECT COUNT(*) c FROM requests WHERE whatsapp = ? AND created_at > datetime('now','-1 day')").get(w).c;
  if (day >= SPAM_MAX_PER_DAY) return `Limite diário de ${SPAM_MAX_PER_DAY} pedidos por WhatsApp atingido. Tente amanhã.`;
  return null;
}

app.get('/api/requests', (req, res) => {
  const { type, q, uf, categoria, mostrar_atendidos, sort } = req.query;
  const where = ["hidden = 0", "status = 'open'", "expires_at > datetime('now')"];
  const params = [];
  if (type === 'produto' || type === 'servico') { where.push('type = ?'); params.push(type); }
  if (uf) { where.push('uf = ?'); params.push(String(uf).toUpperCase()); }
  if (categoria) { where.push('category = ?'); params.push(categoria); }
  if (q) { where.push('(title LIKE ? OR description LIKE ?)'); params.push('%' + q + '%', '%' + q + '%'); }
  if (mostrar_atendidos !== '1') where.push("status = 'open'");
  let order = 'urgent DESC, created_at DESC';
  if (sort === 'menor_orcamento') order = 'CASE WHEN budget IS NULL THEN 1 ELSE 0 END, budget ASC, created_at DESC';
  if (sort === 'maior_orcamento') order = 'budget DESC, created_at DESC';
  if (sort === 'urgentes') order = 'urgent DESC, created_at DESC';
  const rows = db.prepare(
    `SELECT r.*, (SELECT COUNT(*) FROM responses WHERE request_id = r.id AND hidden = 0) AS responses_count
     FROM requests r WHERE ${where.join(' AND ')} ORDER BY ${order} LIMIT 200`
  ).all(...params);
  res.json(rows.map(requestPublic));
});

app.post('/api/requests', uploadPhotos('photos', 3), (req, res) => {
  const u = getSessionUser(req);
  const b = req.body || {};
  const type = b.type === 'servico' ? 'servico' : 'produto';
  if (!b.title || !b.category || !b.description || !b.city || !b.uf || !b.name || !b.whatsapp)
    return res.status(400).json({ error: 'Preencha todos os campos obrigatórios.' });
  if (!CATEGORIES[type].includes(b.category))
    return res.status(400).json({ error: 'Categoria inválida para o tipo escolhido.' });
  if (normWhatsapp(b.whatsapp).length < 10)
    return res.status(400).json({ error: 'Informe um WhatsApp válido com DDD.' });
  const blocked = spamBlocked(b.whatsapp);
  if (blocked) return res.status(429).json({ error: blocked });
  const budget = b.budget ? Number(String(b.budget).replace(',', '.')) : null;
  const photos = (req.files || []).map(f => '/uploads/' + f.filename);
  const info = db.prepare(
    `INSERT INTO requests (user_id, type, title, category, description, city, uf, budget, urgent, name, whatsapp, photos, expires_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(u ? u.id : null, type, String(b.title).trim(), b.category, String(b.description).trim(),
    String(b.city).trim(), String(b.uf).toUpperCase(), budget || null, b.urgent ? 1 : 0,
    String(b.name).trim(), normWhatsapp(b.whatsapp), JSON.stringify(photos), addDays(new Date(), REQUEST_TTL_DAYS));
  res.status(201).json(requestPublic(db.prepare('SELECT * FROM requests WHERE id = ?').get(info.lastInsertRowid)));
});

app.get('/api/requests/:id', (req, res) => {
  const r = db.prepare('SELECT * FROM requests WHERE id = ?').get(req.params.id);
  if (!r) return res.status(404).json({ error: 'Pedido não encontrado.' });
  const mine = isRequestOwner(req, r);
  if (r.hidden && !mine) return res.status(404).json({ error: 'Pedido não encontrado.' });
  const resps = db.prepare('SELECT * FROM responses WHERE request_id = ? AND hidden = 0 ORDER BY created_at ASC').all(r.id);
  const out = resps.map(x => {
    const rating = db.prepare('SELECT AVG(stars) avg, COUNT(*) count FROM ratings WHERE response_id = ?').get(x.id);
    return responsePublic(x, { avg: rating.avg ? Number(rating.avg.toFixed(1)) : null, count: rating.count });
  });
  res.json({ request: requestPublic(r), responses: out, mine });
});

app.patch('/api/requests/:id', requireAuth, (req, res) => {
  const r = db.prepare('SELECT * FROM requests WHERE id = ?').get(req.params.id);
  if (!r) return res.status(404).json({ error: 'Pedido não encontrado.' });
  if (!isRequestOwner(req, r)) return res.status(403).json({ error: 'Só o dono do pedido pode editá-lo.' });
  const b = req.body || {};
  const fields = {};
  if (b.title) fields.title = String(b.title).trim();
  if (b.category) fields.category = b.category;
  if (b.description) fields.description = String(b.description).trim();
  if (b.city) fields.city = String(b.city).trim();
  if (b.uf) fields.uf = String(b.uf).toUpperCase();
  if (b.budget !== undefined) fields.budget = b.budget ? Number(String(b.budget).replace(',', '.')) : null;
  if (b.urgent !== undefined) fields.urgent = b.urgent ? 1 : 0;
  const keys = Object.keys(fields);
  if (!keys.length) return res.json(requestPublic(r));
  db.prepare(`UPDATE requests SET ${keys.map(k => k + ' = ?').join(', ')} WHERE id = ?`)
    .run(...keys.map(k => fields[k]), r.id);
  res.json(requestPublic(db.prepare('SELECT * FROM requests WHERE id = ?').get(r.id)));
});

app.post('/api/requests/:id/close', requireAuth, (req, res) => {
  const r = db.prepare('SELECT * FROM requests WHERE id = ?').get(req.params.id);
  if (!r) return res.status(404).json({ error: 'Pedido não encontrado.' });
  if (!isRequestOwner(req, r)) return res.status(403).json({ error: 'Só o dono do pedido pode encerrá-lo.' });
  db.prepare("UPDATE requests SET status = 'closed' WHERE id = ?").run(r.id);
  res.json({ ok: true });
});

app.post('/api/requests/:id/renew', requireAuth, (req, res) => {
  const r = db.prepare('SELECT * FROM requests WHERE id = ?').get(req.params.id);
  if (!r) return res.status(404).json({ error: 'Pedido não encontrado.' });
  if (!isRequestOwner(req, r)) return res.status(403).json({ error: 'Só o dono do pedido pode renová-lo.' });
  db.prepare("UPDATE requests SET expires_at = ?, status = 'open' WHERE id = ?").run(addDays(new Date(), REQUEST_TTL_DAYS), r.id);
  res.json({ ok: true, expires_at: addDays(new Date(), REQUEST_TTL_DAYS) });
});

app.delete('/api/requests/:id', requireAuth, (req, res) => {
  const r = db.prepare('SELECT * FROM requests WHERE id = ?').get(req.params.id);
  if (!r) return res.status(404).json({ error: 'Pedido não encontrado.' });
  if (!isRequestOwner(req, r)) return res.status(403).json({ error: 'Só o dono do pedido pode excluí-lo.' });
  db.prepare('DELETE FROM responses WHERE request_id = ?').run(r.id);
  db.prepare('DELETE FROM notifications WHERE request_id = ?').run(r.id);
  db.prepare('DELETE FROM requests WHERE id = ?').run(r.id);
  res.json({ ok: true });
});

app.post('/api/requests/:id/claim', requireAuth, (req, res) => {
  const r = db.prepare('SELECT * FROM requests WHERE id = ?').get(req.params.id);
  if (!r) return res.status(404).json({ error: 'Pedido não encontrado.' });
  if (r.user_id) return res.status(400).json({ error: 'Este pedido já pertence a uma conta.' });
  if (normWhatsapp(r.whatsapp) !== normWhatsapp(req.user.whatsapp))
    return res.status(403).json({ error: 'Só é possível reivindicar pedidos publicados com o mesmo WhatsApp da sua conta.' });
  db.prepare('UPDATE requests SET user_id = ? WHERE id = ?').run(req.user.id, r.id);
  res.json({ ok: true });
});

// ---------- respostas ----------
app.post('/api/requests/:id/responses', uploadPhotos('photo', 1), (req, res) => {
  const u = getSessionUser(req);
  const r = db.prepare('SELECT * FROM requests WHERE id = ?').get(req.params.id);
  if (!r) return res.status(404).json({ error: 'Pedido não encontrado.' });
  if (r.status !== 'open') return res.status(400).json({ error: 'Este pedido já foi atendido/encerrado e não aceita mais respostas.' });
  const b = req.body || {};
  if (!b.name || !b.message || !b.whatsapp)
    return res.status(400).json({ error: 'Preencha nome, mensagem e WhatsApp.' });
  if (normWhatsapp(b.whatsapp).length < 10)
    return res.status(400).json({ error: 'Informe um WhatsApp válido com DDD.' });
  const hour = db.prepare("SELECT COUNT(*) c FROM responses WHERE whatsapp = ? AND created_at > datetime('now','-1 hour')").get(normWhatsapp(b.whatsapp)).c;
  if (hour >= RESP_MAX_PER_HOUR) return res.status(429).json({ error: 'Muitas respostas na última hora com esse WhatsApp. Aguarde um pouco.' });
  const price = b.price ? Number(String(b.price).replace(',', '.')) : null;
  const photo = req.files && req.files[0] ? '/uploads/' + req.files[0].filename : null;
  const info = db.prepare(
    'INSERT INTO responses (request_id, user_id, name, message, price, whatsapp, photo) VALUES (?, ?, ?, ?, ?, ?, ?)'
  ).run(r.id, u ? u.id : null, String(b.name).trim(), String(b.message).trim(), price || null, normWhatsapp(b.whatsapp), photo);
  // notificação para o dono do pedido
  if (r.user_id) {
    db.prepare('INSERT INTO notifications (user_id, request_id, response_id, message) VALUES (?, ?, ?, ?)')
      .run(r.user_id, r.id, info.lastInsertRowid, `${String(b.name).trim()} respondeu ao seu pedido "${r.title}".`);
  }
  const x = db.prepare('SELECT * FROM responses WHERE id = ?').get(info.lastInsertRowid);
  res.status(201).json(responsePublic(x, { avg: null, count: 0 }));
});

app.patch('/api/responses/:id', requireAuth, (req, res) => {
  const x = db.prepare('SELECT * FROM responses WHERE id = ?').get(req.params.id);
  if (!x) return res.status(404).json({ error: 'Resposta não encontrada.' });
  const r = db.prepare('SELECT * FROM requests WHERE id = ?').get(x.request_id);
  const isAuthor = x.user_id && x.user_id === req.user.id;
  const isReqOwner = r.user_id && r.user_id === req.user.id;
  if (!isAuthor && !isReqOwner) return res.status(403).json({ error: 'Você não pode editar esta resposta.' });
  const b = req.body || {};
  const fields = {};
  if (b.message) fields.message = String(b.message).trim();
  if (b.price !== undefined) fields.price = b.price ? Number(String(b.price).replace(',', '.')) : null;
  const keys = Object.keys(fields);
  if (!keys.length) return res.json(responsePublic(x, { avg: null, count: 0 }));
  db.prepare(`UPDATE responses SET ${keys.map(k => k + ' = ?').join(', ')} WHERE id = ?`).run(...keys.map(k => fields[k]), x.id);
  res.json(responsePublic(db.prepare('SELECT * FROM responses WHERE id = ?').get(x.id), { avg: null, count: 0 }));
});

app.delete('/api/responses/:id', requireAuth, (req, res) => {
  const x = db.prepare('SELECT * FROM responses WHERE id = ?').get(req.params.id);
  if (!x) return res.status(404).json({ error: 'Resposta não encontrada.' });
  const r = db.prepare('SELECT * FROM requests WHERE id = ?').get(x.request_id);
  const isAuthor = x.user_id && x.user_id === req.user.id;
  const isReqOwner = r.user_id && r.user_id === req.user.id;
  if (!isAuthor && !isReqOwner) return res.status(403).json({ error: 'Você não pode excluir esta resposta.' });
  db.prepare('DELETE FROM ratings WHERE response_id = ?').run(x.id);
  db.prepare('DELETE FROM responses WHERE id = ?').run(x.id);
  res.json({ ok: true });
});

// ---------- denúncias ----------
app.post('/api/report', (req, res) => {
  const { target_type, target_id } = req.body || {};
  if (!['request', 'response'].includes(target_type) || !target_id)
    return res.status(400).json({ error: 'Denúncia inválida.' });
  const table = target_type === 'request' ? 'requests' : 'responses';
  const row = db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(target_id);
  if (!row) return res.status(404).json({ error: 'Conteúdo não encontrado.' });
  const ip = clientIp(req);
  const existing = db.prepare('SELECT * FROM reports WHERE target_type = ? AND target_id = ? AND reporter_ip = ?').get(target_type, target_id, ip);
  if (existing) return res.json({ ok: true, already: true });
  db.prepare('INSERT INTO reports (target_type, target_id, reporter_ip) VALUES (?, ?, ?)').run(target_type, target_id, ip);
  const count = db.prepare('SELECT COUNT(*) c FROM reports WHERE target_type = ? AND target_id = ?').get(target_type, target_id).c;
  db.prepare(`UPDATE ${table} SET reports_count = ? WHERE id = ?`).run(count, target_id);
  if (count >= REPORTS_TO_HIDE) db.prepare(`UPDATE ${table} SET hidden = 1 WHERE id = ?`).run(target_id);
  res.json({ ok: true, reports: count });
});

// ---------- avaliações ----------
app.post('/api/responses/:id/rate', requireAuth, (req, res) => {
  const stars = Number(req.body && req.body.stars);
  if (![1, 2, 3, 4, 5].includes(stars)) return res.status(400).json({ error: 'Avalie de 1 a 5 estrelas.' });
  const x = db.prepare('SELECT * FROM responses WHERE id = ?').get(req.params.id);
  if (!x) return res.status(404).json({ error: 'Resposta não encontrada.' });
  const r = db.prepare('SELECT * FROM requests WHERE id = ?').get(x.request_id);
  if (!r.user_id || r.user_id !== req.user.id)
    return res.status(403).json({ error: 'Só o dono do pedido pode avaliar quem respondeu.' });
  db.prepare(`INSERT INTO ratings (response_id, rater_user_id, stars) VALUES (?, ?, ?)
    ON CONFLICT(response_id, rater_user_id) DO UPDATE SET stars = excluded.stars`).run(x.id, req.user.id, stars);
  res.json({ ok: true });
});

app.get('/api/users/:id/reputation', (req, res) => {
  const row = db.prepare(
    `SELECT AVG(rt.stars) avg, COUNT(*) count FROM ratings rt
     JOIN responses resp ON resp.id = rt.response_id WHERE resp.user_id = ?`
  ).get(req.params.id);
  res.json({ avg: row.avg ? Number(row.avg.toFixed(1)) : null, count: row.count });
});

// ---------- Meus pedidos + notificações ----------
app.get('/api/me/requests', requireAuth, (req, res) => {
  const rows = db.prepare(
    `SELECT r.*, (SELECT COUNT(*) FROM responses WHERE request_id = r.id AND hidden = 0) AS responses_count
     FROM requests r WHERE r.user_id = ? ORDER BY r.created_at DESC`
  ).all(req.user.id);
  res.json(rows.map(requestPublic));
});
app.get('/api/me/notifications', requireAuth, (req, res) => {
  const rows = db.prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 50').all(req.user.id);
  const unread = db.prepare('SELECT COUNT(*) c FROM notifications WHERE user_id = ? AND is_read = 0').get(req.user.id).c;
  res.json({ unread, items: rows });
});
app.post('/api/me/notifications/read', requireAuth, (req, res) => {
  db.prepare('UPDATE notifications SET is_read = 1 WHERE user_id = ?').run(req.user.id);
  res.json({ ok: true });
});

// ---------- Configuração do WhatsApp (administrador) ----------
app.get('/api/admin/whatsapp/status', (req, res) => {
  const cfg = getWhatsappConfig();
  res.json({
    configurado: !!(cfg && cfg.token && cfg.phone_number_id && cfg.template),
    tem_token: !!(cfg && cfg.token),
    tem_numero_id: !!(cfg && cfg.phone_number_id),
    template: cfg && cfg.template ? cfg.template : '',
    language: (cfg && cfg.language) || 'pt_BR'
  });
});

app.post('/api/admin/whatsapp/config', (req, res) => {
  const { token, phone_number_id, template, language, admin_password } = req.body || {};
  const cfg = getWhatsappConfig();
  if (cfg && cfg.admin_password_hash) {
    if (!admin_password || !bcrypt.compareSync(String(admin_password), cfg.admin_password_hash))
      return res.status(403).json({ error: 'Senha do administrador incorreta.' });
  } else if (!admin_password || String(admin_password).length < 6) {
    return res.status(400).json({ error: 'Crie uma senha de administrador com pelo menos 6 caracteres no primeiro salvamento.' });
  }
  const next = {
    token: token ? String(token).trim() : (cfg ? cfg.token : null),
    phone_number_id: phone_number_id ? String(phone_number_id).trim() : (cfg ? cfg.phone_number_id : null),
    template: template ? String(template).trim() : (cfg ? cfg.template : null),
    language: language ? String(language).trim() : 'pt_BR'
  };
  const hash = cfg && cfg.admin_password_hash ? cfg.admin_password_hash : bcrypt.hashSync(String(admin_password), 10);
  db.prepare(`INSERT INTO whatsapp_config (id, token, phone_number_id, template, language, admin_password_hash, updated_at)
    VALUES (1, ?, ?, ?, ?, ?, datetime('now'))
    ON CONFLICT(id) DO UPDATE SET token = excluded.token, phone_number_id = excluded.phone_number_id,
      template = excluded.template, language = excluded.language, admin_password_hash = excluded.admin_password_hash,
      updated_at = datetime('now')`)
    .run(next.token, next.phone_number_id, next.template, next.language, hash);
  res.json({ ok: true, configurado: !!(next.token && next.phone_number_id && next.template) });
});

app.post('/api/admin/whatsapp/test', async (req, res) => {
  const { to, admin_password } = req.body || {};
  const cfg = getWhatsappConfig();
  if (!cfg || !cfg.admin_password_hash || !bcrypt.compareSync(String(admin_password || ''), cfg.admin_password_hash))
    return res.status(403).json({ error: 'Senha do administrador incorreta.' });
  if (!cfg.token || !cfg.phone_number_id || !cfg.template)
    return res.status(400).json({ error: 'Configure token, ID do número e nome do modelo antes de testar.' });
  const toNumber = normWhatsapp(to);
  if (toNumber.length < 10) return res.status(400).json({ error: 'Informe o WhatsApp de destino com DDD.' });
  const ok = await sendWhatsappCode(toNumber, '123456');
  if (!ok) return res.status(502).json({ error: 'A Meta não aceitou a mensagem de teste. Confira token, ID do número e nome do modelo.' });
  res.json({ ok: true, message: 'Mensagem de teste enviada. Confira o WhatsApp de destino.' });
});

// ---------- SPA ----------
app.get('*', (req, res) => res.sendFile(path.join(PUBLIC_DIR, 'index.html')));

app.listen(PORT, HOST, () => {
  console.log(`Procuro rodando em http://${HOST}:${PORT} (banco: ${DB_PATH})`);
});
