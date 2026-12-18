import { createHash, randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { pool, withTransaction } from './db.js';

const scrypt = promisify(scryptCallback);
const SESSION_TTL_MS = 8 * 60 * 60 * 1000;
const COOKIE_NAME = 'gestao_sst_session';
const attempts = new Map();

const hashToken = (token) => createHash('sha256').update(token).digest('hex');
const cookieOptions = () => `Path=/; HttpOnly; SameSite=Strict; Max-Age=${SESSION_TTL_MS / 1000}${process.env.NODE_ENV === 'production' ? '; Secure' : ''}`;

export async function hashPassword(password) {
  const salt = randomBytes(16);
  const derived = await scrypt(password, salt, 64);
  return `scrypt$${salt.toString('hex')}$${derived.toString('hex')}`;
}

async function verifyPassword(password, encoded) {
  const [algorithm, saltHex, hashHex] = String(encoded || '').split('$');
  if (algorithm !== 'scrypt' || !saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, 'hex');
  const actual = await scrypt(password, Buffer.from(saltHex, 'hex'), expected.length);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

function readCookie(req) {
  const raw = req.headers.cookie || '';
  const value = raw.split(';').map((item) => item.trim()).find((item) => item.startsWith(`${COOKIE_NAME}=`));
  return value ? decodeURIComponent(value.slice(COOKIE_NAME.length + 1)) : '';
}

function checkSameOrigin(req, res, next) {
  if (!['POST', 'PATCH', 'PUT', 'DELETE'].includes(req.method)) return next();
  const origin = req.get('origin');
  if (req.get('sec-fetch-site') === 'cross-site' || (origin && origin !== `${req.protocol}://${req.get('host')}`)) {
    return res.status(403).json({ error: 'Origem da requisição não permitida.' });
  }
  next();
}

export async function bootstrapAdmin() {
  const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD;
  const name = process.env.ADMIN_NAME?.trim() || 'Administrador';
  if (process.env.NODE_ENV === 'production' && (!email || !password || password.length < 12)) {
    throw new Error('Configure ADMIN_EMAIL e ADMIN_PASSWORD (mínimo de 12 caracteres) nos segredos antes de iniciar em produção.');
  }
  if (!email || !password) return;
  const existing = await pool.query('SELECT id FROM app_users WHERE lower(email)=$1 LIMIT 1', [email]);
  if (existing.rowCount) {
    await pool.query("UPDATE app_users SET role='admin' WHERE id=$1", [existing.rows[0].id]);
    return;
  }
  const passwordHash = await hashPassword(password);
  try {
    await pool.query("INSERT INTO app_users(email,full_name,password_hash,role) VALUES($1,$2,$3,'admin')", [email, name, passwordHash]);
  } catch (error) {
    if (error.code !== '23505') throw error;
  }
  console.log(`Usuário inicial criado: ${email}`);
}

export function registerAuthRoutes(app, asyncRoute, bad) {
  app.post('/api/auth/login', checkSameOrigin, asyncRoute(async (req, res) => {
    const email = String(req.body.email || '').trim().toLowerCase();
    const password = String(req.body.password || '');
    if (password.length > 128) return res.status(401).json({ error: 'E-mail ou senha inválidos.' });
    const ip = req.ip;
    const recent = attempts.get(ip) || [];
    const active = recent.filter((time) => Date.now() - time < 15 * 60 * 1000);
    if (active.length >= 10) return res.status(429).json({ error: 'Muitas tentativas. Aguarde 15 minutos e tente novamente.' });
    const { rows: [user] } = await pool.query('SELECT * FROM app_users WHERE lower(email)=$1 AND active=true', [email]);
    const valid = user && await verifyPassword(password, user.password_hash);
    if (!valid) {
      attempts.set(ip, [...active, Date.now()]);
      return res.status(401).json({ error: 'E-mail ou senha inválidos.' });
    }
    attempts.delete(ip);
    const token = randomBytes(32).toString('base64url');
    await pool.query('DELETE FROM app_sessions WHERE expires_at < now()');
    await pool.query('INSERT INTO app_sessions(token_hash,user_id,expires_at) VALUES($1,$2,$3)', [hashToken(token), user.id, new Date(Date.now() + SESSION_TTL_MS)]);
    res.setHeader('Set-Cookie', `${COOKIE_NAME}=${encodeURIComponent(token)}; ${cookieOptions()}`);
    res.json({ user: { id: user.id, email: user.email, fullName: user.full_name, role: user.role } });
  }));

  app.post('/api/auth/logout', checkSameOrigin, asyncRoute(async (req, res) => {
    const token = readCookie(req);
    if (token) await pool.query('DELETE FROM app_sessions WHERE token_hash=$1', [hashToken(token)]);
    res.setHeader('Set-Cookie', `${COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0${process.env.NODE_ENV === 'production' ? '; Secure' : ''}`);
    res.sendStatus(204);
  }));

  app.use('/api', checkSameOrigin, asyncRoute(async (req, res, next) => {
    if (req.path === '/health' || req.path === '/auth/login' || req.path === '/auth/logout' || req.path === '/auth/cron' || req.path === '/drive/callback' || req.path === '/gmail/callback' || req.path === '/notifications/cron') return next();
    const token = readCookie(req);
    if (!token) return res.status(401).json({ error: 'Faça login para continuar.' });
    const { rows: [user] } = await pool.query(`SELECT u.id,u.email,u.full_name,u.role FROM app_sessions s
      JOIN app_users u ON u.id=s.user_id WHERE s.token_hash=$1 AND s.expires_at>now() AND u.active=true`, [hashToken(token)]);
    if (!user) return res.status(401).json({ error: 'Sessão expirada. Entre novamente.' });
    req.user = user;
    next();
  }));

  app.get('/api/auth/me', (req, res) => {
    res.json({ user: { id: req.user.id, email: req.user.email, fullName: req.user.full_name, role: req.user.role } });
  });

  app.patch('/api/auth/profile', asyncRoute(async (req, res) => {
    const fullName = String(req.body.fullName || '').trim();
    if (!fullName || fullName.length > 120) throw bad('Informe um nome com até 120 caracteres.');
    const user = await withTransaction(async (client) => {
      const { rows: [updated] } = await client.query(
        'UPDATE app_users SET full_name=$1 WHERE id=$2 RETURNING id,email,full_name,role', [fullName, req.user.id],
      );
      await client.query('INSERT INTO audit_log(entity_type,entity_id,action,details,actor_user_id,actor_name) VALUES($1,$2,$3,$4,$5,$6)', [
        'user', req.user.id, 'profile_updated', { fullName }, req.user.id, req.user.full_name,
      ]);
      return updated;
    });
    res.json({ user: { id: user.id, email: user.email, fullName: user.full_name, role: user.role } });
  }));

  app.get('/api/auth/sessions', asyncRoute(async (req, res) => {
    const currentTokenHash = hashToken(readCookie(req));
    const { rows } = await pool.query(`SELECT created_at,expires_at,token_hash=$2 AS current
      FROM app_sessions WHERE user_id=$1 AND expires_at>now() ORDER BY created_at DESC`, [req.user.id, currentTokenHash]);
    res.json(rows);
  }));

  app.delete('/api/auth/sessions', asyncRoute(async (req, res) => {
    const currentTokenHash = hashToken(readCookie(req));
    const { rowCount } = await pool.query(`DELETE FROM app_sessions
      WHERE user_id=$1 AND token_hash<>$2 AND expires_at>now()`, [req.user.id, currentTokenHash]);
    res.json({ ended: rowCount });
  }));

  app.patch('/api/auth/password', asyncRoute(async (req, res) => {
    const currentPassword = String(req.body.currentPassword || '');
    const newPassword = String(req.body.newPassword || '');
    if (newPassword.length < 12 || newPassword.length > 128) throw bad('A nova senha deve ter entre 12 e 128 caracteres.');
    const { rows: [user] } = await pool.query('SELECT password_hash FROM app_users WHERE id=$1 AND active=true', [req.user.id]);
    if (!user || !await verifyPassword(currentPassword, user.password_hash)) {
      return res.status(400).json({ error: 'A senha atual está incorreta.' });
    }
    const passwordHash = await hashPassword(newPassword);
    const token = randomBytes(32).toString('base64url');
    await withTransaction(async (client) => {
      await client.query('UPDATE app_users SET password_hash=$1 WHERE id=$2', [passwordHash, req.user.id]);
      await client.query('DELETE FROM app_sessions WHERE user_id=$1', [req.user.id]);
      await client.query('INSERT INTO app_sessions(token_hash,user_id,expires_at) VALUES($1,$2,$3)', [hashToken(token), req.user.id, new Date(Date.now() + SESSION_TTL_MS)]);
    });
    res.setHeader('Set-Cookie', `${COOKIE_NAME}=${encodeURIComponent(token)}; ${cookieOptions()}`);
    res.json({ ok: true });
  }));

  app.get('/api/auth/users', asyncRoute(async (req, res) => {
    if (req.user.role !== 'admin') return res.status(403).json({ error: 'Somente administradores podem gerenciar contas.' });
    const { rows } = await pool.query('SELECT id,email,full_name,role,active,created_at FROM app_users ORDER BY full_name');
    res.json(rows);
  }));

  app.patch('/api/auth/users/:id', asyncRoute(async (req, res) => {
    if (req.user.role !== 'admin') return res.status(403).json({ error: 'Somente administradores podem gerenciar contas.' });
    const role = req.body.role == null ? null : String(req.body.role);
    const fullName = req.body.fullName == null ? null : String(req.body.fullName).trim();
    const email = req.body.email == null ? null : String(req.body.email).trim().toLowerCase();
    const password = req.body.password == null ? '' : String(req.body.password);
    if (role !== null && !['admin', 'manager', 'viewer'].includes(role)) throw bad('Selecione um nível de acesso válido.');
    if (fullName !== null && (!fullName || fullName.length > 120)) throw bad('Informe um nome válido com até 120 caracteres.');
    if (email !== null && (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) throw bad('Informe um e-mail válido.');
    if (password && (password.length < 12 || password.length > 128)) throw bad('A senha deve ter entre 12 e 128 caracteres.');
    if (role === null && fullName === null && email === null && !password) throw bad('Informe ao menos um dado para atualizar.');
    if (req.params.id === req.user.id && role && role !== 'admin') {
      return res.status(400).json({ error: 'Você não pode remover o próprio acesso de administrador.' });
    }
    const passwordHash = password ? await hashPassword(password) : null;
    let result;
    try { result = await withTransaction(async (client) => {
      const { rows: [target] } = await client.query('SELECT id,email,full_name,role FROM app_users WHERE id=$1 FOR UPDATE', [req.params.id]);
      if (!target) return 'missing';
      const nextRole = role || target.role;
      if (target.role === 'admin' && nextRole !== 'admin') {
        const { rows: [count] } = await client.query("SELECT count(*)::int AS total FROM app_users WHERE role='admin' AND active=true");
        if (count.total <= 1) return 'last-admin';
      }
      const nextName = fullName ?? target.full_name;
      const nextEmail = email ?? target.email;
      await client.query(`UPDATE app_users SET full_name=$1,email=$2,role=$3,
        password_hash=COALESCE($4,password_hash) WHERE id=$5`, [nextName, nextEmail, nextRole, passwordHash, target.id]);
      if (passwordHash) await client.query('DELETE FROM app_sessions WHERE user_id=$1', [target.id]);
      await client.query('INSERT INTO audit_log(entity_type,entity_id,action,details,actor_user_id,actor_name) VALUES($1,$2,$3,$4,$5,$6)', [
        'user', target.id, 'updated', { changes: { name: fullName !== null, email: email !== null, role: role !== null, password: Boolean(passwordHash) } }, req.user.id, req.user.full_name,
      ]);
      return 'updated';
    }); } catch (error) {
      if (error.code === '23505') throw bad('Já existe um usuário com esse e-mail.');
      throw error;
    }
    if (result === 'missing') return res.status(404).json({ error: 'Conta não encontrada.' });
    if (result === 'last-admin') return res.status(400).json({ error: 'Não é possível remover o último administrador.' });
    if (email !== null) {
      const { rows: [updated] } = await pool.query('SELECT id,email,full_name,role FROM app_users WHERE id=$1', [req.params.id]);
      if (updated && updated.id === req.user.id) req.user = { ...req.user, email: updated.email, full_name: updated.full_name, role: updated.role };
    }
    res.sendStatus(204);
  }));

  app.delete('/api/auth/users/:id', asyncRoute(async (req, res) => {
    if (req.user.role !== 'admin') return res.status(403).json({ error: 'Somente administradores podem gerenciar contas.' });
    if (req.params.id === req.user.id) return res.status(400).json({ error: 'Não é possível excluir a própria conta.' });
    const result = await withTransaction(async (client) => {
      const { rows: [target] } = await client.query('SELECT id,email,role FROM app_users WHERE id=$1 FOR UPDATE', [req.params.id]);
      if (!target) return 'missing';
      if (target.role === 'admin') {
        const { rows: [count] } = await client.query("SELECT count(*)::int AS total FROM app_users WHERE role='admin' AND active=true");
        if (count.total <= 1) return 'last-admin';
      }
      await client.query('INSERT INTO audit_log(entity_type,entity_id,action,details,actor_user_id,actor_name) VALUES($1,$2,$3,$4,$5,$6)', [
        'user', target.id, 'deleted', { email: target.email }, req.user.id, req.user.full_name,
      ]);
      await client.query('DELETE FROM app_users WHERE id=$1', [target.id]);
      return 'deleted';
    });
    if (result === 'missing') return res.status(404).json({ error: 'Conta não encontrada.' });
    if (result === 'last-admin') return res.status(400).json({ error: 'Não é possível excluir o último administrador.' });
    res.sendStatus(204);
  }));

  app.post('/api/auth/users', asyncRoute(async (req, res) => {
    if (req.user.role !== 'admin') return res.status(403).json({ error: 'Somente administradores podem criar contas.' });
    const email = String(req.body.email || '').trim().toLowerCase();
    const fullName = String(req.body.fullName || '').trim();
    const password = String(req.body.password || '');
    const role = String(req.body.role || 'viewer');
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw bad('Informe um e-mail válido.');
    if (!fullName) throw bad('Informe o nome da pessoa.');
    if (password.length < 12 || password.length > 128) throw bad('A senha deve ter entre 12 e 128 caracteres.');
    if (!['admin', 'manager', 'viewer'].includes(role)) throw bad('Selecione um nível de acesso válido.');
    const passwordHash = await hashPassword(password);
    try {
      const { rows: [user] } = await pool.query('INSERT INTO app_users(email,full_name,password_hash,role) VALUES($1,$2,$3,$4) RETURNING id,email,full_name,role', [email, fullName, passwordHash, role]);
      res.status(201).json({ id: user.id, email: user.email, fullName: user.full_name });
    } catch (error) {
      if (error.code === '23505') throw bad('Já existe um usuário com esse e-mail.');
      throw error;
    }
  }));
}

