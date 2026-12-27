// One uploaded image. The file's own bytes decide what it is, not its name or what the browser says.
const crypto = require('crypto');
const multer = require('multer');

// Vercel refuses requests above 4.5 MB before they reach this code.
const MAX_MB = 4;
const receive = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_MB * 1024 * 1024, files: 1, fields: 10, fieldSize: 2000, parts: 12 }
});

const startsWith = (buffer, bytes, at = 0) => buffer.subarray(at, at + bytes.length).equals(Buffer.from(bytes));
const TYPES = [
  ['image/jpeg', 'jpg', (b) => startsWith(b, [0xff, 0xd8, 0xff])],
  ['image/png', 'png', (b) => startsWith(b, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])],
  ['image/gif', 'gif', (b) => startsWith(b, Buffer.from('GIF87a')) || startsWith(b, Buffer.from('GIF89a'))],
  ['image/webp', 'webp', (b) => startsWith(b, Buffer.from('RIFF')) && startsWith(b, Buffer.from('WEBP'), 8)],
  ['image/avif', 'avif', (b) => startsWith(b, Buffer.from('ftyp'), 4) && /avi[fs]/.test(b.subarray(8, 40).toString('latin1'))]
];
const readType = (buffer) => TYPES.find(([, , matches]) => matches(buffer)) || null;

// Keeps the name readable, but drops everything that could change the address or the file type.
const safeName = (name, extension) => {
  const base = String(name || '')
    .replace(/\.[^.]*$/, '')
    .normalize('NFKD')
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .slice(0, 60)
    .replace(/^-+|-+$/g, '')
    .toLowerCase();
  return `${base || 'image'}-${crypto.randomBytes(4).toString('hex')}.${extension}`;
};

const refuse = (res, status, error) => res.status(status).json({ success: false, error, message: error });

const imageUpload = (req, res, next) =>
  receive.single('file')(req, res, (error) => {
    if (error) {
      return error.code === 'LIMIT_FILE_SIZE'
        ? refuse(res, 413, `This image is too large. The limit is ${MAX_MB} MB.`)
        : refuse(res, 400, 'The upload could not be read. Please send one image.');
    }
    if (!req.file) return next();
    const type = readType(req.file.buffer);
    if (!type) return refuse(res, 415, 'This file is not a usable image. Please use JPG, PNG, WebP, GIF or AVIF.');
    const [mime, extension] = type;
    const name = safeName(req.body.fileName || req.file.originalname, extension);
    Object.assign(req.file, { mimetype: mime, originalname: name });
    Object.assign(req.body, { contentType: mime, fileName: name });
    return next();
  });

module.exports = { imageUpload };
