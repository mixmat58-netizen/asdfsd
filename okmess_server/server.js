import path from 'node:path';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import Fastify from 'fastify';
import cors from '@fastify/cors';
import multipart from '@fastify/multipart';
import fastifyStatic from '@fastify/static';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { WebSocketServer } from 'ws';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

const SERVER_HOST = process.env.OKMESS_HOST || '0.0.0.0';
const SERVER_PORT = Number(process.env.PORT || process.env.OKMESS_PORT || 5000);
const USE_HTTPS = String(process.env.OKMESS_HTTPS || '1') === '1';
const JWT_SECRET = process.env.OKMESS_JWT_SECRET || 'change-me-in-production';
const CLIENT_DIR = process.env.OKMESS_CLIENT_DIR || path.join(rootDir, 'okmess_client');
const DATA_DIR = process.env.OKMESS_DATA_DIR || __dirname;
const DB_PATH = path.join(DATA_DIR, 'database', 'database.db');
const UPLOAD_ROOT = path.join(DATA_DIR, 'uploads');
const AVATAR_ROOT = path.join(DATA_DIR, 'avatars');
const GROUP_AVATAR_ROOT = path.join(DATA_DIR, 'group_avatars');
const STICKERS_ROOT = path.join(DATA_DIR, 'stickers');
const LOG_DIR = path.join(DATA_DIR, 'logs');
const TMP_ROOT = path.join(UPLOAD_ROOT, '.parts');

for (const dir of [DATA_DIR, path.dirname(DB_PATH), UPLOAD_ROOT, AVATAR_ROOT, GROUP_AVATAR_ROOT, STICKERS_ROOT, LOG_DIR, TMP_ROOT]) {
  fs.mkdirSync(dir, { recursive: true });
}
const LOG_FILE = path.join(LOG_DIR, 'server.log');
if (!fs.existsSync(LOG_FILE)) fs.writeFileSync(LOG_FILE, '', 'utf8');

const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');
db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  bio TEXT NOT NULL DEFAULT '',
  status_text TEXT NOT NULL DEFAULT 'Online',
  avatar_url TEXT,
  public_key TEXT,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS messages (
  id TEXT PRIMARY KEY,
  sender_id INTEGER NOT NULL,
  recipient_id INTEGER NOT NULL,
  msg_type TEXT NOT NULL,
  payload TEXT NOT NULL,
  file_id TEXT,
  created_at INTEGER NOT NULL,
  edited_at INTEGER,
  deleted_at INTEGER,
  delivery_status TEXT NOT NULL,
  FOREIGN KEY(sender_id) REFERENCES users(id),
  FOREIGN KEY(recipient_id) REFERENCES users(id)
);
CREATE TABLE IF NOT EXISTS files (
  id TEXT PRIMARY KEY,
  owner_id INTEGER NOT NULL,
  file_name TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size INTEGER NOT NULL,
  relative_path TEXT NOT NULL,
  sha256 TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  FOREIGN KEY(owner_id) REFERENCES users(id)
);
CREATE TABLE IF NOT EXISTS uploads (
  upload_id TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL,
  file_name TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  total_size INTEGER NOT NULL,
  chunk_size INTEGER NOT NULL,
  total_chunks INTEGER NOT NULL,
  received_map TEXT NOT NULL,
  temp_path TEXT NOT NULL,
  sha256_expected TEXT,
  status TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  FOREIGN KEY(user_id) REFERENCES users(id)
);
CREATE TABLE IF NOT EXISTS groups_chat (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  owner_id INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  FOREIGN KEY(owner_id) REFERENCES users(id)
);
CREATE TABLE IF NOT EXISTS group_members (
  group_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  role TEXT NOT NULL DEFAULT 'member',
  joined_at INTEGER NOT NULL,
  PRIMARY KEY(group_id, user_id),
  FOREIGN KEY(group_id) REFERENCES groups_chat(id) ON DELETE CASCADE,
  FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS group_messages (
  id TEXT PRIMARY KEY,
  group_id INTEGER NOT NULL,
  sender_id INTEGER NOT NULL,
  msg_type TEXT NOT NULL,
  payload TEXT NOT NULL,
  file_id TEXT,
  created_at INTEGER NOT NULL,
  edited_at INTEGER,
  deleted_at INTEGER,
  FOREIGN KEY(group_id) REFERENCES groups_chat(id) ON DELETE CASCADE,
  FOREIGN KEY(sender_id) REFERENCES users(id)
);
`);
try { db.exec('ALTER TABLE groups_chat ADD COLUMN avatar_url TEXT'); } catch {}

const rateState = new Map();
function rateLimit(key, limit = 80, windowMs = 60_000) {
  const now = Date.now();
  const record = rateState.get(key) || { count: 0, resetAt: now + windowMs };
  if (record.resetAt < now) {
    record.count = 0;
    record.resetAt = now + windowMs;
  }
  record.count += 1;
  rateState.set(key, record);
  return record.count <= limit;
}

const appOptions = {
  logger: {
    level: 'info',
    transport: process.env.NODE_ENV === 'development'
      ? { target: 'pino-pretty' }
      : undefined,
  },
  bodyLimit: 1024 * 1024 * 64,
};
if (USE_HTTPS) {
  appOptions.https = {
    pfx: fs.readFileSync(path.join(__dirname, 'cert.pfx')),
    passphrase: process.env.OKMESS_PFX_PASSPHRASE || '1234',
  };
}
const app = Fastify(appOptions);

app.addContentTypeParser('application/octet-stream', { parseAs: 'buffer' }, (_req, body, done) => done(null, body));
await app.register(cors, { origin: true, credentials: true });
await app.register(multipart, { attachFieldsToBody: false, limits: { fileSize: 30 * 1024 * 1024 } });

await app.register(fastifyStatic, { root: CLIENT_DIR, prefix: '/', decorateReply: false });
await app.register(fastifyStatic, { root: UPLOAD_ROOT, prefix: '/uploads/', decorateReply: false });
await app.register(fastifyStatic, { root: AVATAR_ROOT, prefix: '/avatars/', decorateReply: false });
await app.register(fastifyStatic, { root: GROUP_AVATAR_ROOT, prefix: '/group-avatars/', decorateReply: false });
await app.register(fastifyStatic, { root: STICKERS_ROOT, prefix: '/stickers/', decorateReply: false });

function signToken(user) {
  return jwt.sign({ sub: String(user.id), username: user.username }, JWT_SECRET, { expiresIn: '14d' });
}

async function auth(req, reply) {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : null;
  if (!token) return reply.code(401).send({ error: 'Unauthorized' });
  try {
    const payload = jwt.verify(token, JWT_SECRET);
    req.user = {
      id: Number(payload.sub),
      username: payload.username,
    };
    return;
  } catch {
    return reply.code(401).send({ error: 'Invalid token' });
  }
}

function safeUser(row) {
  return {
    id: row.id,
    username: row.username,
    bio: row.bio,
    statusText: row.status_text,
    avatarUrl: row.avatar_url,
    publicKey: row.public_key,
    online: onlineUsers.has(row.id),
    presence: presence.get(row.id) || { typingTo: null, recordingTo: null, callStatus: 'idle' },
  };
}

function isGroupMember(groupId, userId) {
  const row = db.prepare('SELECT 1 FROM group_members WHERE group_id = ? AND user_id = ?').get(groupId, userId);
  return Boolean(row);
}

function groupMembers(groupId) {
  return db.prepare(`
    SELECT u.id, u.username, u.avatar_url
    FROM group_members gm
    JOIN users u ON u.id = gm.user_id
    WHERE gm.group_id = ?
    ORDER BY u.username COLLATE NOCASE
  `).all(groupId).map((m) => ({
    id: m.id,
    username: m.username,
    avatarUrl: m.avatar_url,
    online: onlineUsers.has(m.id),
  }));
}

function safeGroup(row) {
  return {
    id: row.id,
    name: row.name,
    avatarUrl: row.avatar_url || null,
    ownerId: row.owner_id,
    createdAt: row.created_at,
    members: groupMembers(row.id),
  };
}

app.addHook('onRequest', async (req, reply) => {
  const key = `${req.ip}:${req.routerPath || req.url}`;
  if (!rateLimit(key, 240, 60_000)) {
    return reply.code(429).send({ error: 'Too many requests' });
  }
});

app.get('/api/ping', async () => ({ ok: true, ts: Date.now() }));

app.post('/api/auth/register', async (req, reply) => {
  const { username, password } = req.body || {};
  const cleanUsername = String(username || '').trim();
  if (!cleanUsername || !password || cleanUsername.length < 2 || cleanUsername.length > 24 || password.length < 6) {
    return reply.code(400).send({ error: 'Invalid username/password' });
  }
  const existing = db.prepare('SELECT id FROM users WHERE username = ?').get(cleanUsername);
  if (existing) return reply.code(409).send({ error: 'Username already exists' });
  const hash = await bcrypt.hash(password, 12);
  const now = Date.now();
  const info = db.prepare('INSERT INTO users(username, password_hash, created_at) VALUES (?, ?, ?)').run(cleanUsername, hash, now);
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(info.lastInsertRowid);
  broadcast({ type: 'users.changed' });
  return { token: signToken(user), user: safeUser(user) };
});

app.post('/api/auth/login', async (req, reply) => {
  const { username, password } = req.body || {};
  const user = db.prepare('SELECT * FROM users WHERE username = ?').get((username || '').trim());
  if (!user) return reply.code(404).send({ error: 'User not found' });
  const valid = await bcrypt.compare(password || '', user.password_hash);
  if (!valid) return reply.code(401).send({ error: 'Invalid credentials' });
  return { token: signToken(user), user: safeUser(user) };
});

app.get('/api/me', { preHandler: auth }, async (req) => {
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  return { user: safeUser(user) };
});

app.get('/api/users', { preHandler: auth }, async (req) => {
  const rows = db.prepare('SELECT * FROM users WHERE id <> ? ORDER BY username COLLATE NOCASE').all(req.user.id);
  return { users: rows.map(safeUser) };
});

app.get('/api/groups', { preHandler: auth }, async (req) => {
  const rows = db.prepare(`
    SELECT g.*
    FROM groups_chat g
    JOIN group_members gm ON gm.group_id = g.id
    WHERE gm.user_id = ?
    ORDER BY g.name COLLATE NOCASE
  `).all(req.user.id);
  return { groups: rows.map(safeGroup) };
});

app.post('/api/groups', { preHandler: auth }, async (req, reply) => {
  const { name, memberIds } = req.body || {};
  const cleanName = String(name || '').trim();
  if (cleanName.length < 2 || cleanName.length > 64) {
    return reply.code(400).send({ error: 'Group name must be 2..64 chars' });
  }
  const parsedMembers = Array.isArray(memberIds) ? memberIds.map((v) => Number(v)).filter((v) => Number.isInteger(v) && v > 0) : [];
  const uniqueMembers = Array.from(new Set(parsedMembers.filter((id) => id !== req.user.id)));
  if (uniqueMembers.length === 0) {
    return reply.code(400).send({ error: 'Select at least one member' });
  }
  const users = db.prepare(`SELECT id FROM users WHERE id IN (${uniqueMembers.map(() => '?').join(',')})`).all(...uniqueMembers);
  const existing = new Set(users.map((u) => u.id));
  const missing = uniqueMembers.filter((id) => !existing.has(id));
  if (missing.length) return reply.code(400).send({ error: 'Some users do not exist' });

  const now = Date.now();
  const insertGroup = db.prepare('INSERT INTO groups_chat(name, owner_id, created_at) VALUES (?, ?, ?)');
  const insertMember = db.prepare('INSERT INTO group_members(group_id, user_id, role, joined_at) VALUES (?, ?, ?, ?)');
  let groupId = 0;
  try {
    db.exec('BEGIN');
    const info = insertGroup.run(cleanName, req.user.id, now);
    groupId = Number(info.lastInsertRowid);
    insertMember.run(groupId, req.user.id, 'owner', now);
    for (const id of uniqueMembers) insertMember.run(groupId, id, 'member', now);
    db.exec('COMMIT');
  } catch (e) {
    try { db.exec('ROLLBACK'); } catch {}
    return reply.code(500).send({ error: 'Failed to create group' });
  }
  const groupRow = db.prepare('SELECT * FROM groups_chat WHERE id = ?').get(groupId);
  const group = safeGroup(groupRow);
  for (const m of group.members) sendToUser(m.id, { type: 'groups.changed' });
  return { group };
});

app.put('/api/groups/:groupId', { preHandler: auth }, async (req, reply) => {
  const groupId = Number(req.params.groupId);
  if (!groupId) return reply.code(400).send({ error: 'Invalid group' });
  const row = db.prepare('SELECT * FROM groups_chat WHERE id = ?').get(groupId);
  if (!row) return reply.code(404).send({ error: 'Group not found' });
  if (row.owner_id !== req.user.id) return reply.code(403).send({ error: 'Only owner can edit group' });
  const { name } = req.body || {};
  const cleanName = typeof name === 'string' ? name.trim() : '';
  if (!cleanName || cleanName.length < 2 || cleanName.length > 64) {
    return reply.code(400).send({ error: 'Group name must be 2..64 chars' });
  }
  db.prepare('UPDATE groups_chat SET name = ? WHERE id = ?').run(cleanName, groupId);
  const group = safeGroup(db.prepare('SELECT * FROM groups_chat WHERE id = ?').get(groupId));
  for (const m of group.members) sendToUser(m.id, { type: 'groups.changed' });
  return { group };
});

app.post('/api/groups/:groupId/avatar', { preHandler: auth }, async (req, reply) => {
  const groupId = Number(req.params.groupId);
  if (!groupId) return reply.code(400).send({ error: 'Invalid group' });
  const group = db.prepare('SELECT * FROM groups_chat WHERE id = ?').get(groupId);
  if (!group) return reply.code(404).send({ error: 'Group not found' });
  if (group.owner_id !== req.user.id) return reply.code(403).send({ error: 'Only owner can edit group' });
  const file = await req.file();
  if (!file) return reply.code(400).send({ error: 'No file uploaded' });
  const ext = path.extname(file.filename || '').toLowerCase() || '.png';
  const avatarName = `${groupId}_${Date.now()}${ext}`;
  const fullPath = path.join(GROUP_AVATAR_ROOT, avatarName);
  await fsp.mkdir(GROUP_AVATAR_ROOT, { recursive: true });
  await new Promise((resolve, reject) => {
    const write = fs.createWriteStream(fullPath);
    file.file.pipe(write);
    file.file.on('error', reject);
    write.on('finish', resolve);
    write.on('error', reject);
  });
  const url = `/group-avatars/${avatarName}`;
  db.prepare('UPDATE groups_chat SET avatar_url = ? WHERE id = ?').run(url, groupId);
  const updated = safeGroup(db.prepare('SELECT * FROM groups_chat WHERE id = ?').get(groupId));
  for (const m of updated.members) sendToUser(m.id, { type: 'groups.changed' });
  return { avatarUrl: url, group: updated };
});

app.put('/api/profile', { preHandler: auth }, async (req, reply) => {
  const { bio, statusText, publicKey, username } = req.body || {};
  const cleanUsername = typeof username === 'string' ? username.trim() : null;
  if (cleanUsername && (cleanUsername.length < 2 || cleanUsername.length > 24)) {
    return reply.code(400).send({ error: 'Username must be 2..24 chars' });
  }
  if (cleanUsername) {
    const conflict = db.prepare('SELECT id FROM users WHERE username = ? AND id <> ?').get(cleanUsername, req.user.id);
    if (conflict) return reply.code(409).send({ error: 'Username already exists' });
  }

  db.prepare('UPDATE users SET bio = COALESCE(?, bio), status_text = COALESCE(?, status_text), public_key = COALESCE(?, public_key) WHERE id = ?')
    .run(typeof bio === 'string' ? bio.slice(0, 200) : null, typeof statusText === 'string' ? statusText.slice(0, 60) : null, typeof publicKey === 'string' ? publicKey : null, req.user.id);
  if (cleanUsername) {
    db.prepare('UPDATE users SET username = ? WHERE id = ?').run(cleanUsername, req.user.id);
  }
  const me = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  broadcast({ type: 'presence.user-updated', user: safeUser(me) });
  broadcast({ type: 'users.changed' });
  const response = { user: safeUser(me) };
  if (cleanUsername) response.token = signToken(me);
  return response;
});

app.post('/api/profile/avatar', { preHandler: auth }, async (req, reply) => {
  const file = await req.file();
  if (!file) return reply.code(400).send({ error: 'No file uploaded' });
  const ext = path.extname(file.filename || '').toLowerCase() || '.png';
  const avatarName = `${req.user.id}_${Date.now()}${ext}`;
  const fullPath = path.join(AVATAR_ROOT, avatarName);
  await fsp.mkdir(AVATAR_ROOT, { recursive: true });
  await new Promise((resolve, reject) => {
    const write = fs.createWriteStream(fullPath);
    file.file.pipe(write);
    file.file.on('error', reject);
    write.on('finish', resolve);
    write.on('error', reject);
  });
  const url = `/avatars/${avatarName}`;
  db.prepare('UPDATE users SET avatar_url = ? WHERE id = ?').run(url, req.user.id);
  const me = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  broadcast({ type: 'presence.user-updated', user: safeUser(me) });
  return { avatarUrl: url, user: safeUser(me) };
});

app.get('/api/messages/:userId', { preHandler: auth }, async (req, reply) => {
  const peerId = Number(req.params.userId);
  if (!peerId) return reply.code(400).send({ error: 'Invalid user' });
  const limit = Math.min(200, Math.max(1, Number(req.query.limit || 80)));
  const beforeTs = Number(req.query.beforeTs || Date.now() + 1);

  const rows = db.prepare(`
    SELECT * FROM messages
    WHERE ((sender_id = @me AND recipient_id = @peer) OR (sender_id = @peer AND recipient_id = @me))
      AND created_at < @beforeTs
    ORDER BY created_at DESC
    LIMIT @limit
  `).all({ me: req.user.id, peer: peerId, beforeTs, limit }).reverse();

  return {
    messages: rows.map((m) => ({
      id: m.id,
      senderId: m.sender_id,
      recipientId: m.recipient_id,
      msgType: m.msg_type,
      payload: JSON.parse(m.payload),
      fileId: m.file_id,
      createdAt: m.created_at,
      editedAt: m.edited_at,
      deletedAt: m.deleted_at,
      deliveryStatus: m.delivery_status,
    })),
  };
});

app.get('/api/group-messages/:groupId', { preHandler: auth }, async (req, reply) => {
  const groupId = Number(req.params.groupId);
  if (!groupId) return reply.code(400).send({ error: 'Invalid group' });
  if (!isGroupMember(groupId, req.user.id)) return reply.code(403).send({ error: 'Forbidden' });
  const limit = Math.min(200, Math.max(1, Number(req.query.limit || 120)));
  const beforeTs = Number(req.query.beforeTs || Date.now() + 1);
  const rows = db.prepare(`
    SELECT * FROM group_messages
    WHERE group_id = ? AND created_at < ?
    ORDER BY created_at DESC
    LIMIT ?
  `).all(groupId, beforeTs, limit).reverse();
  return {
    messages: rows.map((m) => ({
      id: m.id,
      groupId: m.group_id,
      senderId: m.sender_id,
      msgType: m.msg_type,
      payload: JSON.parse(m.payload),
      fileId: m.file_id,
      createdAt: m.created_at,
      editedAt: m.edited_at,
      deletedAt: m.deleted_at,
    })),
  };
});

app.post('/api/files/init', { preHandler: auth }, async (req, reply) => {
  const { fileName, mimeType, totalSize, chunkSize, sha256 } = req.body || {};
  if (!fileName || !totalSize || !chunkSize) return reply.code(400).send({ error: 'Invalid payload' });

  const uploadId = crypto.randomUUID();
  const totalChunks = Math.ceil(Number(totalSize) / Number(chunkSize));
  const tempPath = path.join(TMP_ROOT, `${uploadId}.bin`);
  await fsp.mkdir(TMP_ROOT, { recursive: true });

  const handle = await fsp.open(tempPath, 'w');
  await handle.truncate(Number(totalSize));
  await handle.close();

  db.prepare(`
    INSERT INTO uploads(upload_id, user_id, file_name, mime_type, total_size, chunk_size, total_chunks, received_map, temp_path, sha256_expected, status, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'uploading', ?)
  `).run(uploadId, req.user.id, fileName, mimeType || 'application/octet-stream', Number(totalSize), Number(chunkSize), totalChunks, '[]', tempPath, sha256 || null, Date.now());

  return { uploadId, totalChunks };
});

app.put('/api/files/chunk/:uploadId', { preHandler: auth, config: { bodyLimit: 1024 * 1024 * 64 } }, async (req, reply) => {
  const uploadId = req.params.uploadId;
  const index = Number(req.query.index);
  if (!Number.isInteger(index) || index < 0) return reply.code(400).send({ error: 'Invalid chunk index' });
  const row = db.prepare('SELECT * FROM uploads WHERE upload_id = ? AND user_id = ?').get(uploadId, req.user.id);
  if (!row || row.status !== 'uploading') return reply.code(404).send({ error: 'Upload not found' });

  const chunk = req.body;
  if (!Buffer.isBuffer(chunk)) return reply.code(400).send({ error: 'Chunk must be binary' });

  const received = JSON.parse(row.received_map);
  if (!received.includes(index)) {
    const handle = await fsp.open(row.temp_path, 'r+');
    await handle.write(chunk, 0, chunk.length, index * row.chunk_size);
    await handle.close();
    received.push(index);
    db.prepare('UPDATE uploads SET received_map = ? WHERE upload_id = ?').run(JSON.stringify(received), uploadId);
  }

  return { received: received.length, totalChunks: row.total_chunks };
});

app.post('/api/files/complete/:uploadId', { preHandler: auth }, async (req, reply) => {
  const uploadId = req.params.uploadId;
  const row = db.prepare('SELECT * FROM uploads WHERE upload_id = ? AND user_id = ?').get(uploadId, req.user.id);
  if (!row || row.status !== 'uploading') return reply.code(404).send({ error: 'Upload not found' });

  const received = JSON.parse(row.received_map);
  if (received.length < row.total_chunks) {
    return reply.code(400).send({ error: 'Upload incomplete', missingChunks: row.total_chunks - received.length });
  }

  const hash = await hashFile(row.temp_path);
  if (row.sha256_expected && row.sha256_expected !== hash) {
    return reply.code(400).send({ error: 'SHA256 mismatch' });
  }

  const now = new Date();
  const year = String(now.getUTCFullYear());
  const month = String(now.getUTCMonth() + 1).padStart(2, '0');
  const subDir = path.join(UPLOAD_ROOT, year, month);
  await fsp.mkdir(subDir, { recursive: true });
  const fileId = crypto.randomUUID();
  const safeName = row.file_name.replace(/[^a-zA-Z0-9._-]/g, '_');
  const finalName = `${fileId}_${safeName}`;
  const finalPath = path.join(subDir, finalName);
  await fsp.rename(row.temp_path, finalPath);

  const rel = path.join(year, month, finalName).replaceAll('\\', '/');
  db.prepare(`INSERT INTO files(id, owner_id, file_name, mime_type, size, relative_path, sha256, created_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(fileId, req.user.id, row.file_name, row.mime_type, row.total_size, rel, hash, Date.now());
  db.prepare('UPDATE uploads SET status = ? WHERE upload_id = ?').run('done', uploadId);

  return {
    file: {
      id: fileId,
      name: row.file_name,
      mimeType: row.mime_type,
      size: row.total_size,
      sha256: hash,
      url: `/uploads/${rel}`,
    },
  };
});

async function hashFile(filePath) {
  const hash = crypto.createHash('sha256');
  return new Promise((resolve, reject) => {
    const stream = fs.createReadStream(filePath);
    stream.on('data', (c) => hash.update(c));
    stream.on('end', () => resolve(hash.digest('hex')));
    stream.on('error', reject);
  });
}

const onlineUsers = new Map();
const presence = new Map();
const wsRate = new Map();
const activeCalls = new Map();
const groupCallRooms = new Map();

function linkCall(a, b) {
  if (!a || !b) return;
  activeCalls.set(a, b);
  activeCalls.set(b, a);
}

function unlinkCall(a, b) {
  if (a) activeCalls.delete(a);
  if (b && activeCalls.get(b) === a) activeCalls.delete(b);
}

function wsAllowed(userId) {
  const now = Date.now();
  const rec = wsRate.get(userId) || { count: 0, resetAt: now + 1000 };
  if (now > rec.resetAt) {
    rec.count = 0;
    rec.resetAt = now + 1000;
  }
  rec.count += 1;
  wsRate.set(userId, rec);
  return rec.count < 80;
}

function send(ws, msg) {
  if (ws.readyState === 1) ws.send(JSON.stringify(msg));
}

function broadcast(msg) {
  for (const set of onlineUsers.values()) {
    for (const ws of set) send(ws, msg);
  }
}

function sendToUser(userId, msg) {
  const set = onlineUsers.get(userId);
  if (!set) return;
  for (const ws of set) send(ws, msg);
}

function sendToGroupMembers(groupId, msg) {
  const rows = db.prepare('SELECT user_id FROM group_members WHERE group_id = ?').all(groupId);
  for (const r of rows) sendToUser(r.user_id, msg);
}

function roomSnapshot(groupId) {
  const room = groupCallRooms.get(groupId) || new Map();
  const users = Array.from(room.keys());
  const videoByUser = {};
  for (const [uid, meta] of room.entries()) videoByUser[uid] = Boolean(meta.video);
  return { users, videoByUser };
}

function sendToGroupCallRoom(groupId, msg, excludeUserId = null) {
  const room = groupCallRooms.get(groupId);
  if (!room) return;
  for (const uid of room.keys()) {
    if (excludeUserId && uid === excludeUserId) continue;
    sendToUser(uid, msg);
  }
}

function leaveGroupCall(groupId, userId) {
  const room = groupCallRooms.get(groupId);
  if (!room) return;
  if (!room.has(userId)) return;
  room.delete(userId);
  sendToGroupCallRoom(groupId, { type: 'group.call.user-left', groupId, userId });
  if (room.size === 0) groupCallRooms.delete(groupId);
}

function upsertPresence(userId, patch) {
  const current = presence.get(userId) || { typingTo: null, recordingTo: null, callStatus: 'idle' };
  const next = { ...current, ...patch };
  presence.set(userId, next);
  broadcast({ type: 'presence.update', userId, presence: next, online: onlineUsers.has(userId) });
}

const wss = new WebSocketServer({ noServer: true });
app.server.on('upgrade', (req, socket, head) => {
  if (!req.url?.startsWith('/ws')) return;
  const base = new URL(req.url, 'http://localhost');
  const token = base.searchParams.get('token');
  if (!token) return socket.destroy();
  try {
    const payload = jwt.verify(token, JWT_SECRET);
    req.userId = Number(payload.sub);
    req.username = payload.username;
  } catch {
    return socket.destroy();
  }
  wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
});

wss.on('connection', (ws, req) => {
  const userId = req.userId;
  let currentGroupCallGroupId = null;
  const existing = onlineUsers.get(userId) || new Set();
  existing.add(ws);
  onlineUsers.set(userId, existing);
  upsertPresence(userId, {});

  send(ws, {
    type: 'ws.ready',
    onlineUserIds: Array.from(onlineUsers.keys()),
  });

  ws.on('message', (raw) => {
    if (!wsAllowed(userId)) return send(ws, { type: 'error', message: 'Rate limited' });
    let data;
    try {
      data = JSON.parse(raw.toString());
    } catch {
      return;
    }

    if (data.type === 'chat.send') {
      const toUserId = Number(data.toUserId);
      if (!toUserId) return;
      const id = crypto.randomUUID();
      const createdAt = Date.now();
      const deliveryStatus = onlineUsers.has(toUserId) ? 'delivered' : 'sent';
      db.prepare(`INSERT INTO messages(id, sender_id, recipient_id, msg_type, payload, file_id, created_at, delivery_status)
                  VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(id, userId, toUserId, data.msgType || 'text', JSON.stringify(data.payload || {}), data.fileId || null, createdAt, deliveryStatus);

      const event = {
        type: 'chat.new',
        message: {
          id,
          senderId: userId,
          recipientId: toUserId,
          msgType: data.msgType || 'text',
          payload: data.payload || {},
          fileId: data.fileId || null,
          createdAt,
          deliveryStatus,
        },
      };

      sendToUser(userId, event);
      sendToUser(toUserId, event);
      return;
    }

    if (data.type === 'group.chat.send') {
      const groupId = Number(data.groupId);
      if (!groupId || !isGroupMember(groupId, userId)) return;
      const id = crypto.randomUUID();
      const createdAt = Date.now();
      db.prepare(`INSERT INTO group_messages(id, group_id, sender_id, msg_type, payload, file_id, created_at)
                  VALUES (?, ?, ?, ?, ?, ?, ?)`)
        .run(id, groupId, userId, data.msgType || 'text', JSON.stringify(data.payload || {}), data.fileId || null, createdAt);
      const event = {
        type: 'group.chat.new',
        message: {
          id,
          groupId,
          senderId: userId,
          msgType: data.msgType || 'text',
          payload: data.payload || {},
          fileId: data.fileId || null,
          createdAt,
        },
      };
      sendToGroupMembers(groupId, event);
      return;
    }

    if (data.type === 'group.chat.edit') {
      const msg = db.prepare('SELECT * FROM group_messages WHERE id = ?').get(data.messageId);
      if (!msg || msg.sender_id !== userId || msg.deleted_at) return;
      if (!isGroupMember(msg.group_id, userId)) return;
      const editedAt = Date.now();
      db.prepare('UPDATE group_messages SET payload = ?, edited_at = ? WHERE id = ?')
        .run(JSON.stringify(data.payload || {}), editedAt, data.messageId);
      sendToGroupMembers(msg.group_id, { type: 'group.chat.edited', messageId: data.messageId, groupId: msg.group_id, payload: data.payload || {}, editedAt });
      return;
    }

    if (data.type === 'group.chat.delete') {
      const msg = db.prepare('SELECT * FROM group_messages WHERE id = ?').get(data.messageId);
      if (!msg || msg.sender_id !== userId || msg.deleted_at) return;
      if (!isGroupMember(msg.group_id, userId)) return;
      const deletedAt = Date.now();
      db.prepare('UPDATE group_messages SET deleted_at = ? WHERE id = ?').run(deletedAt, data.messageId);
      sendToGroupMembers(msg.group_id, { type: 'group.chat.deleted', messageId: data.messageId, groupId: msg.group_id, deletedAt });
      return;
    }

    if (data.type === 'group.call.join') {
      const groupId = Number(data.groupId);
      if (!groupId || !isGroupMember(groupId, userId)) return;
      if (currentGroupCallGroupId && currentGroupCallGroupId !== groupId) {
        leaveGroupCall(currentGroupCallGroupId, userId);
      }
      let room = groupCallRooms.get(groupId);
      if (!room) {
        room = new Map();
        groupCallRooms.set(groupId, room);
      }
      room.set(userId, { video: Boolean(data.video) });
      currentGroupCallGroupId = groupId;
      const snap = roomSnapshot(groupId);
      sendToUser(userId, {
        type: 'group.call.participants',
        groupId,
        userIds: snap.users.filter((id) => id !== userId),
        videoByUser: snap.videoByUser,
      });
      sendToGroupCallRoom(groupId, {
        type: 'group.call.user-joined',
        groupId,
        userId,
        video: Boolean(data.video),
      }, userId);
      return;
    }

    if (data.type === 'group.call.leave') {
      const groupId = Number(data.groupId || currentGroupCallGroupId || 0);
      if (!groupId) return;
      leaveGroupCall(groupId, userId);
      if (currentGroupCallGroupId === groupId) currentGroupCallGroupId = null;
      return;
    }

    if (data.type === 'group.call.video') {
      const groupId = Number(data.groupId || currentGroupCallGroupId || 0);
      if (!groupId) return;
      const room = groupCallRooms.get(groupId);
      if (!room || !room.has(userId)) return;
      room.set(userId, { video: Boolean(data.enabled) });
      sendToGroupCallRoom(groupId, {
        type: 'group.call.video',
        groupId,
        fromUserId: userId,
        enabled: Boolean(data.enabled),
      }, userId);
      return;
    }

    if (['group.signal.offer', 'group.signal.answer', 'group.signal.ice'].includes(data.type)) {
      const groupId = Number(data.groupId || currentGroupCallGroupId || 0);
      const toUserId = Number(data.toUserId || 0);
      if (!groupId || !toUserId) return;
      const room = groupCallRooms.get(groupId);
      if (!room || !room.has(userId) || !room.has(toUserId)) return;
      sendToUser(toUserId, { ...data, groupId, fromUserId: userId });
      return;
    }

    if (data.type === 'chat.edit') {
      const msg = db.prepare('SELECT * FROM messages WHERE id = ?').get(data.messageId);
      if (!msg || msg.sender_id !== userId || msg.deleted_at) return;
      const editedAt = Date.now();
      db.prepare('UPDATE messages SET payload = ?, edited_at = ? WHERE id = ?')
        .run(JSON.stringify(data.payload || {}), editedAt, data.messageId);
      sendToUser(msg.sender_id, { type: 'chat.edited', messageId: data.messageId, payload: data.payload || {}, editedAt });
      sendToUser(msg.recipient_id, { type: 'chat.edited', messageId: data.messageId, payload: data.payload || {}, editedAt });
      return;
    }

    if (data.type === 'chat.delete') {
      const msg = db.prepare('SELECT * FROM messages WHERE id = ?').get(data.messageId);
      if (!msg || msg.sender_id !== userId || msg.deleted_at) return;
      const deletedAt = Date.now();
      db.prepare('UPDATE messages SET deleted_at = ? WHERE id = ?').run(deletedAt, data.messageId);
      sendToUser(msg.sender_id, { type: 'chat.deleted', messageId: data.messageId, deletedAt });
      sendToUser(msg.recipient_id, { type: 'chat.deleted', messageId: data.messageId, deletedAt });
      return;
    }

    if (data.type === 'presence.typing') return upsertPresence(userId, { typingTo: data.isTyping ? Number(data.toUserId) : null });
    if (data.type === 'presence.recording') return upsertPresence(userId, { recordingTo: data.isRecording ? Number(data.toUserId) : null });
    if (data.type === 'call.status') {
      upsertPresence(userId, { callStatus: data.status || 'idle' });
      const explicitPeer = Number(data.toUserId || 0);
      const mappedPeer = activeCalls.get(userId);
      const peerId = explicitPeer || mappedPeer || null;
      const status = data.status || 'idle';
      if (status === 'in_call' && peerId) {
        linkCall(userId, peerId);
      } else if (status === 'idle') {
        unlinkCall(userId, peerId);
      }
      if (peerId) {
        sendToUser(peerId, { type: 'call.status', fromUserId: userId, status });
      }
      return;
    }

    if (data.type === 'call.end') {
      upsertPresence(userId, { callStatus: 'idle' });
      const explicitPeer = Number(data.toUserId || 0);
      const mappedPeer = activeCalls.get(userId);
      const peerId = explicitPeer || mappedPeer || null;
      if (peerId) {
        unlinkCall(userId, peerId);
        sendToUser(peerId, { type: 'call.end', fromUserId: userId });
        sendToUser(peerId, { type: 'call.status', fromUserId: userId, status: 'idle' });
      }
      return;
    }

    if (data.type === 'call.video') {
      if (data.toUserId) {
        sendToUser(Number(data.toUserId), {
          type: 'call.video',
          fromUserId: userId,
          enabled: Boolean(data.enabled),
        });
      }
      return;
    }

    if (['signal.offer', 'signal.answer', 'signal.ice'].includes(data.type)) {
      const toUserId = Number(data.toUserId);
      if (toUserId) sendToUser(toUserId, { ...data, fromUserId: userId });
      return;
    }
  });

  ws.on('close', () => {
    if (currentGroupCallGroupId) {
      leaveGroupCall(currentGroupCallGroupId, userId);
      currentGroupCallGroupId = null;
    }
    const peerId = activeCalls.get(userId);
    if (peerId) {
      unlinkCall(userId, peerId);
      sendToUser(peerId, { type: 'call.end', fromUserId: userId });
      sendToUser(peerId, { type: 'call.status', fromUserId: userId, status: 'idle' });
    }
    const set = onlineUsers.get(userId);
    if (!set) return;
    set.delete(ws);
    if (set.size === 0) {
      onlineUsers.delete(userId);
      upsertPresence(userId, { typingTo: null, recordingTo: null, callStatus: 'idle' });
    }
  });
});

await app.listen({ host: SERVER_HOST, port: SERVER_PORT });
const protocol = USE_HTTPS ? 'https' : 'http';
console.log(`okmess server running on ${protocol}://${SERVER_HOST}:${SERVER_PORT}`);
