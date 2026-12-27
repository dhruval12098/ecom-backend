const bcrypt = require('bcrypt');
const { createAdminClient } = require('../supabase/config/supabaseClient');
const { ShopError, fromDatabase } = require('../utils/shopError');
const twoStep = require('../utils/twoStep');

const ROLES = ['owner', 'staff'];
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MIN_PASSWORD = 10;
// bcrypt ignores everything after 72 bytes.
const MAX_PASSWORD_BYTES = 72;
const SESSION_CACHE_MS = 15 * 1000;
const PUBLIC_FIELDS = 'id, email, role, created_at, two_step_on';
const TWO_STEP_OFF = { two_step_on: false, two_step_secret: null, recovery_codes: [] };
// Compared when the email does not exist, so both answers take equally long.
const NO_PASSWORD = bcrypt.hashSync('no such login', 10);

const refuse = (message, status = 400) => {
  throw new ShopError(message, { status, code: 'admin' });
};
const readEmail = (value) => {
  const email = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (!EMAIL.test(email) || email.length > 200) refuse('Please enter a valid email address');
  return email;
};
const hashPassword = (value) => {
  if (typeof value !== 'string' || value.length < MIN_PASSWORD) refuse(`The new password needs at least ${MIN_PASSWORD} characters`);
  if (Buffer.byteLength(value) > MAX_PASSWORD_BYTES) refuse('The new password is too long');
  return bcrypt.hash(value, 10);
};
const readRole = (value) => (ROLES.includes(value) ? value : refuse('Choose owner or staff'));

const table = () => createAdminClient().from('admins');
const read = async (query) => {
  const { data, error } = await query;
  if (error?.code === '23505') refuse('Email is already in use');
  if (error) throw fromDatabase(error);
  return data;
};

const sessions = new Map();

class AdminsService {
  static async checkLogin(email, password) {
    const admin = await read(table().select('*').eq('email', String(email).trim().toLowerCase()).maybeSingle());
    const isRight = await bcrypt.compare(String(password), admin?.password_hash || NO_PASSWORD);
    return admin && isRight ? admin : null;
  }

  // Every code works once: the update only succeeds for the first of two requests with the same code.
  static async checkCode(admin, code) {
    const step = twoStep.findStep(twoStep.decrypt(admin.two_step_secret), code, Number(admin.two_step_last));
    if (step) {
      return (await read(table().update({ two_step_last: step }).eq('id', admin.id).lt('two_step_last', step).select('id'))).length > 0;
    }
    const left = admin.recovery_codes.filter((hash) => hash !== twoStep.hashRecoveryCode(code));
    if (left.length === admin.recovery_codes.length) return false;
    const used = await read(table().update({ recovery_codes: left }).eq('id', admin.id).eq('recovery_codes', JSON.stringify(admin.recovery_codes)).select('id'));
    return used.length > 0;
  }

  static async startTwoStep(id, currentPassword) {
    const admin = await AdminsService.checkOwnPassword(id, currentPassword);
    if (admin.two_step_on) refuse('Two-step login is already on');
    const secret = twoStep.createSecret();
    await read(table().update({ two_step_secret: twoStep.encrypt(secret) }).eq('id', id));
    const label = encodeURIComponent(`Tulsi Admin:${admin.email}`);
    return { secret, address: `otpauth://totp/${label}?secret=${secret}&issuer=${encodeURIComponent('Tulsi Admin')}` };
  }

  // Two-step login goes on only after a right code, so nobody locks themself out by a wrong scan.
  static async confirmTwoStep(id, code) {
    const admin = await read(table().select('*').eq('id', id).maybeSingle());
    if (!admin?.two_step_secret || admin.two_step_on) refuse('Start again');
    const step = twoStep.findStep(twoStep.decrypt(admin.two_step_secret), code);
    if (!step) refuse('This code is not right. Check the time on your phone and try the next code.');
    const codes = twoStep.createRecoveryCodes();
    await read(table().update({ two_step_on: true, two_step_last: step, recovery_codes: codes.map(twoStep.hashRecoveryCode) }).eq('id', id));
    return { recoveryCodes: codes };
  }

  static async stopTwoStep(id, currentPassword) {
    await AdminsService.checkOwnPassword(id, currentPassword);
    await read(table().update(TWO_STEP_OFF).eq('id', id));
  }

  static async checkOwnPassword(id, password) {
    const admin = await read(table().select('*').eq('id', id).maybeSingle());
    const isRight = await bcrypt.compare(String(password || ''), admin?.password_hash || NO_PASSWORD);
    if (!admin || !isRight) refuse('Current password is incorrect', 401);
    return admin;
  }

  // A signed token is not enough: the login must still exist and its password and role must be unchanged.
  static async findSession({ id, version }) {
    const hit = sessions.get(id);
    let admin = hit?.expiresAt > Date.now() ? hit.admin : undefined;
    if (admin === undefined) {
      admin = await read(table().select('id, email, role, session_version, two_step_on').eq('id', id).maybeSingle());
      sessions.set(id, { admin, expiresAt: Date.now() + SESSION_CACHE_MS });
    }
    return admin && admin.session_version === version ? { id: admin.id, email: admin.email, role: admin.role, twoStep: admin.two_step_on } : null;
  }

  static forgetSessions() {
    sessions.clear();
  }

  static list() {
    return read(table().select(PUBLIC_FIELDS).order('id', { ascending: true }));
  }

  static async create({ email, password, role } = {}) {
    const row = { email: readEmail(email), role: readRole(role), password_hash: await hashPassword(password) };
    return read(table().insert(row).select(PUBLIC_FIELDS).single());
  }

  // Every change here ends the sessions of that login.
  static async save(id, changes) {
    const current = await read(table().select('session_version').eq('id', id).maybeSingle());
    if (!current) refuse('Login not found', 404);
    const saved = await read(
      table().update({ ...changes, session_version: current.session_version + 1 }).eq('id', id).select(PUBLIC_FIELDS).single()
    );
    AdminsService.forgetSessions();
    return saved;
  }

  static async update(id, { role, password, twoStepOff } = {}, actingId) {
    if (Number(id) === Number(actingId)) refuse('Change your own password with "My login". You cannot change your own role.');
    const changes = {
      ...(role === undefined ? {} : { role: readRole(role) }),
      ...(password === undefined ? {} : { password_hash: await hashPassword(password) }),
      ...(twoStepOff === true ? TWO_STEP_OFF : {})
    };
    if (!Object.keys(changes).length) refuse('Nothing to change');
    return AdminsService.save(id, changes);
  }

  static async changeOwn(id, { currentPassword, newEmail, newPassword }) {
    await AdminsService.checkOwnPassword(id, currentPassword);
    return AdminsService.save(id, {
      password_hash: await hashPassword(newPassword),
      ...(newEmail === undefined ? {} : { email: readEmail(newEmail) })
    });
  }

  static async remove(id, actingId) {
    if (Number(id) === Number(actingId)) refuse('You cannot remove your own login');
    const removed = await read(table().delete().eq('id', id).select('id'));
    AdminsService.forgetSessions();
    if (!removed.length) refuse('Login not found', 404);
  }
}

module.exports = { AdminsService };
