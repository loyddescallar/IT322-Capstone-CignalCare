// FD-02: isolated no-database tests of trusted-device factor and wiring.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');
const base = path.resolve(__dirname, '..');
const frontend = path.resolve(base, '../Cignal_Frontend/src');

function loadService(env, db) {
  const source = fs.readFileSync(path.join(base, 'services/adminTrustedDeviceService.js'), 'utf8');
  const module = {exports:{}};
  const make = new vm.Script('(function(require,module,exports){' + source + '\n})');
  const factory = make.runInNewContext({process:{env},Date,Number,String,Buffer,console});
  factory(name => {
    if (name === 'node:crypto') return crypto;
    if (name === '../config/db') return db;
    throw Error('Unexpected require: ' + name);
  },module,module.exports);
  return module.exports;
}

function fakeDb() {
  const entries = new Map();
  return { entries, async query(sql, args=[]) {
    if (sql.includes('WHERE 1 = 0')) return [[]];
    if (sql.includes('INSERT INTO admin_trusted_devices')) {
      const [id,userId,hash,version,expires] = args;
      entries.set(id,{id,userId,hash,version,expires}); return [{affectedRows:1}];
    }
    if (sql.includes('SELECT id, expires_at_ms')) {
      const [uid,version,hash,now] = args;
      const rows = [...entries.values()].filter(e => e.userId === uid && e.version === version && e.hash === hash && e.expires > now).map(e=>({id:e.id,expires_at_ms:e.expires}));
      return [rows.slice(0,1)];
    }
    if (sql.includes('UPDATE admin_trusted_devices')) {
      const [newHash,id,uid,version,oldHash,now] = args;
      const row=entries.get(id);
      if (!row || row.userId !== uid || row.version !== version || row.hash !== oldHash || row.expires <= now) return [{affectedRows:0}];
      row.hash=newHash;return [{affectedRows:1}];
    }
    throw Error('Unexpected query: ' + sql);
  }};
}

test('FD-02 disabled by default; no migration access or trusted bypass',async()=>{
  const db=fakeDb(); const svc=loadService({},db);
  assert.equal(svc.enabled(),false);
  assert.equal(await svc.schemaReady(),false);
  assert.equal(await svc.registerTrustedDevice(1,1),null);
  assert.equal(await svc.redeemTrustedDevice(1,1,'invalid'),null);
  assert.equal(db.entries.size,0);
});

test('FD-02 trusted device is random, hashed, 14-day absolute and version-bound',async()=>{
  const db=fakeDb();const svc=loadService({ADMIN_TRUSTED_DEVICES_ENABLED:'true'},db);
  assert.equal(await svc.schemaReady(),true);
  const first=await svc.registerTrustedDevice(9,3);
  assert.match(first.token,svc.TOKEN_PATTERN);
  assert.equal(db.entries.size,1);
  assert.ok([...db.entries.values()][0].hash !== first.token);
  assert.ok(first.expiresAtMs - Date.now() <= svc.TRUST_MS);
  assert.ok(first.expiresAtMs - Date.now() > svc.TRUST_MS-20000);
  assert.equal(await svc.redeemTrustedDevice(9,4,first.token),null);
  assert.equal(await svc.redeemTrustedDevice(10,3,first.token),null);
  const rotated=await svc.redeemTrustedDevice(9,3,first.token);
  assert.ok(rotated);
  assert.notEqual(rotated.token,first.token);
  assert.equal(rotated.expiresAtMs,first.expiresAtMs);
  assert.equal(await svc.redeemTrustedDevice(9,3,first.token),null);
  assert.ok(await svc.redeemTrustedDevice(9,3,rotated.token));
  const row=[...db.entries.values()][0];row.expires=Date.now()-1;
  assert.equal(await svc.redeemTrustedDevice(9,3,rotated.token),null);
});

test('FD-02 browser cookie is HttpOnly and secure in production',()=>{
  const svc=loadService({NODE_ENV:'production'},fakeDb());
  const opts=svc.cookieOptions(Date.now()+1000);
  assert.equal(opts.httpOnly,true);
  assert.equal(opts.secure,true);
  assert.equal(opts.sameSite,'none');
  assert.equal(opts.path,'/api/auth/admin');
  const token=crypto.randomBytes(32).toString('base64url');
  assert.equal(svc.readTrustedCookie({headers:{cookie:`other=abc; ${svc.COOKIE_NAME}=${token}`}}),token);
  assert.equal(svc.readTrustedCookie({headers:{cookie:`${svc.COOKIE_NAME}=fake`}}),null);
});

test('FD-02 login requires password before token redemption and remains OTP fallback',()=>{
  const auth=fs.readFileSync(path.join(base,'controllers/authController.js'),'utf8');
  const login=auth.slice(auth.indexOf('async function adminLogin'),auth.indexOf('async function adminSendTwoFactor'));
  assert.ok(login.indexOf('const matches = await bcrypt.compare') < login.indexOf('redeemTrustedDevice('));
  assert.ok(login.indexOf('redeemTrustedDevice(') < login.indexOf('const methods = [];'));
  assert.match(login,/requiresTwoFactor: true/);
  assert.match(login,/trustedDeviceAvailable/);
  assert.match(auth,/req\.body\.trustDevice === true/);
  assert.match(auth,/ADMIN_TRUSTED_DEVICE_USED/);
  assert.match(auth,/setTrustedDeviceCookie/);
});

test('FD-02 frontend uses HttpOnly cookie path, not localStorage token',()=>{
  const api=fs.readFileSync(path.join(frontend,'api/authApi.js'),'utf8');
  const ui=fs.readFileSync(path.join(frontend,'pages/auth/AdminLogin.jsx'),'utf8');
  const cors=fs.readFileSync(path.join(base,'server.js'),'utf8');
  assert.match(api,/adminLogin:[\s\S]*?withCredentials: true/);
  assert.match(api,/adminVerifyTwoFactor:[\s\S]*?withCredentials: true/);
  assert.match(ui,/trustDevice/);
  assert.match(ui,/Trust this device for 14 days/);
  assert.match(ui,/response\.data\?\.trustedDevice/);
  assert.match(cors,/credentials: true/);
  assert.doesNotMatch(ui,/localStorage\.setItem\(['"]cignalcare_admin_trust/);
});

test('FD-02 schema is additive, private, and disabled until explicitly enabled',()=>{
  const mysql=fs.readFileSync(path.join(base,'migrations/20261129_admin_trusted_devices_mysql.sql'),'utf8');
  const postgres=fs.readFileSync(path.join(base,'migrations/20261129_admin_trusted_devices_postgres.sql'),'utf8');
  for (const sql of [mysql,postgres]) {
    assert.match(sql,/CREATE TABLE IF NOT EXISTS/i);
    assert.match(sql,/token_hash/i);
    assert.match(sql,/session_version/i);
    assert.doesNotMatch(sql,/\bDROP\s+TABLE|\bTRUNCATE\b|\bDELETE\s+FROM/i);
  }
  assert.match(postgres,/ROW LEVEL SECURITY/);
  assert.match(postgres,/REVOKE ALL/);
});
