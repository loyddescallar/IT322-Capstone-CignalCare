// FD-02: optional 14-day admin trusted-device factor (hashed server-side).
// No automatic DDL. Requires an explicit migration and feature flag.
'use strict';
const crypto = require('node:crypto');
const pool = require('../config/db');

const COOKIE_NAME = 'cignalcare_admin_trust';
const TRUST_MS = 14 * 24 * 60 * 60 * 1000;
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/; // 32 cryptographically random bytes in base64url.

function enabled() {
  return String(process.env.ADMIN_TRUSTED_DEVICES_ENABLED || '').trim().toLowerCase() === 'true';
}

function tokenHash(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function readTrustedCookie(req) {
  const header = String(req?.headers?.cookie || '');
  for (const part of header.split(';')) {
    const piece = part.trim();
    if (!piece.startsWith(COOKIE_NAME + '=')) continue;
    const token = piece.slice(COOKIE_NAME.length + 1);
    return TOKEN_PATTERN.test(token) ? token : null;
  }
  return null;
}

function cookieOptions(expiresAtMs) {
  const production = String(process.env.NODE_ENV || '').toLowerCase() === 'production';
  return {
    httpOnly: true,
    secure: production,
    sameSite: production ? 'none' : 'lax',
    path: '/api/auth/admin',
    expires: new Date(expiresAtMs),
  };
}

async function schemaReady() {
  if (!enabled()) return false;
  // Read-only. A missing migration fails closed to the existing OTP flow.
  await pool.query('SELECT id FROM admin_trusted_devices WHERE 1 = 0');
  return true;
}

async function redeemTrustedDevice(userId, sessionVersion, cookieToken) {
  if (!enabled() || !TOKEN_PATTERN.test(String(cookieToken || ''))) return null;
  const now = Date.now();
  const oldHash = tokenHash(cookieToken);
  const [rows] = await pool.query(
    `SELECT id, expires_at_ms FROM admin_trusted_devices
     WHERE user_id = ? AND session_version = ? AND token_hash = ?
       AND expires_at_ms > ? LIMIT 1`,
    [userId, sessionVersion, oldHash, now]
  );
  const match = rows?.[0];
  if (!match || !Number.isSafeInteger(Number(match.expires_at_ms))) return null;

  // Rotate after each trusted sign-in to make copied/replayed cookie tokens stale.
  // Expiration is absolute: future logins do NOT extend the initial 14 days.
  const token = crypto.randomBytes(32).toString('base64url');
  const [updated] = await pool.query(
    `UPDATE admin_trusted_devices SET token_hash = ?, last_used_at = NOW()
     WHERE id = ? AND user_id = ? AND session_version = ? AND token_hash = ?
       AND expires_at_ms > ?`,
    [tokenHash(token), match.id, userId, sessionVersion, oldHash, Date.now()]
  );
  if (Number(updated?.affectedRows || 0) !== 1) return null;
  return { token, expiresAtMs: Number(match.expires_at_ms) };
}

async function registerTrustedDevice(userId, sessionVersion) {
  if (!enabled()) return null;
  const token = crypto.randomBytes(32).toString('base64url');
  const expiresAtMs = Date.now() + TRUST_MS;
  await pool.query(
    `INSERT INTO admin_trusted_devices
     (id, user_id, token_hash, session_version, expires_at_ms)
     VALUES (?, ?, ?, ?, ?)`,
    [crypto.randomUUID(), userId, tokenHash(token), sessionVersion, expiresAtMs]
  );
  return { token, expiresAtMs };
}

function setTrustedDeviceCookie(res, result) {
  res.cookie(COOKIE_NAME, result.token, cookieOptions(result.expiresAtMs));
}

module.exports = {
  enabled, schemaReady, readTrustedCookie, cookieOptions,
  redeemTrustedDevice, registerTrustedDevice, setTrustedDeviceCookie,
  TOKEN_PATTERN, COOKIE_NAME, TRUST_MS,
};
