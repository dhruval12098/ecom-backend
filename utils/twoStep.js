// Six-digit codes of an authenticator app (RFC 6238), and the one-time recovery codes.
const crypto = require('crypto');

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const STEP_SECONDS = 30;
const RECOVERY_CODES = 8;

const key = () => crypto.createHmac('sha256', process.env.JWT_SECRET || '').update('two-step-v1').digest();
const encrypt = (text) => {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key(), iv);
  return Buffer.concat([iv, cipher.update(text, 'utf8'), cipher.final(), cipher.getAuthTag()]).toString('base64');
};
const decrypt = (saved) => {
  const data = Buffer.from(saved, 'base64');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key(), data.subarray(0, 12));
  decipher.setAuthTag(data.subarray(-16));
  return decipher.update(data.subarray(12, -16), undefined, 'utf8') + decipher.final('utf8');
};

const createSecret = () => Array.from(crypto.randomBytes(32), (byte) => LETTERS[byte % 32]).join('');
const readSecret = (secret) => {
  const bits = Array.from(secret, (letter) => LETTERS.indexOf(letter).toString(2).padStart(5, '0')).join('');
  return Buffer.from(bits.match(/.{8}/g).map((byte) => parseInt(byte, 2)));
};

const codeAt = (secret, step) => {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const hash = crypto.createHmac('sha1', readSecret(secret)).update(counter).digest();
  const number = hash.readUInt32BE(hash.at(-1) & 15) & 0x7fffffff;
  return String(number % 1e6).padStart(6, '0');
};
const currentStep = () => Math.floor(Date.now() / 1000 / STEP_SECONDS);

// Gives the time step of a right code, or null. One step early or late is fine, for a clock that is off.
const findStep = (secret, code, after = 0) => {
  const now = currentStep();
  const text = String(code || '').replace(/\s/g, '');
  return [now, now - 1, now + 1].find((step) => step > after && codeAt(secret, step) === text) ?? null;
};

const plain = (code) => String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const hashRecoveryCode = (code) => crypto.createHmac('sha256', key()).update(plain(code)).digest('hex');
const createRecoveryCodes = () =>
  Array.from({ length: RECOVERY_CODES }, () => createSecret().slice(0, 10).replace(/^(.{5})/, '$1-'));

module.exports = { codeAt, createRecoveryCodes, createSecret, currentStep, decrypt, encrypt, findStep, hashRecoveryCode };
