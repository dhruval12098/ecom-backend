const express = require('express');
const { imageUpload } = require('../../../middleware/imageUpload');
const { HeroService } = require('../../../services/heroService');
const { MediaService } = require('../../../services/mediaService');
const { requireAdmin } = require('../../../middleware/auth');
const router = express.Router();

const ALLOWED_DELETE_PREFIXES = [
  'hero-folder/',
  'trends/',
  'products/main/',
  'products/gallery/',
  'special-products/main/',
  'special-categories/',
  'special-subcategories/',
  'categories/',
  'subcategories/',
  'about-story/',
  'about/founders/',
  'about/leadership/',
  'homepage-sections/',
  'settings/'
];

const normalizeDeletePath = (value) => {
  if (typeof value !== 'string') return null;
  const path = value.trim().replace(/^\/+/, '');
  if (
    !path ||
    path.includes('..') ||
    path.includes('\\') ||
    !ALLOWED_DELETE_PREFIXES.some((prefix) => path.startsWith(prefix))
  ) {
    return null;
  }
  return path;
};

// GET /api/storage/images - List all images in ecommerce bucket
router.get('/images', async (req, res) => {
  try {
    const prefix = req.query?.prefix ? String(req.query.prefix) : '';
    const images = await HeroService.listImages(prefix);
    
    res.json({
      success: true,
      data: images,
      message: 'Images fetched successfully'
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: error.message || 'Internal server error',
      message: 'Failed to fetch images'
    });
  }
});

// DELETE /api/storage - Move unused images to the recycle bin
router.delete('/', requireAdmin, async (req, res) => {
  try {
    const rawPaths = Array.isArray(req.body?.paths) ? req.body.paths : [];
    const paths = [...new Set(rawPaths.map(normalizeDeletePath).filter(Boolean))];
    if (paths.length === 0) {
      return res.status(400).json({
        success: false,
        error: 'valid paths are required',
        message: 'Provide a list of valid file paths to delete'
      });
    }

    if (paths.length > 100) {
      return res.status(400).json({
        success: false,
        error: 'Too many files requested',
        message: 'Delete at most 100 images at a time'
      });
    }

    const referencedPaths = await MediaService.findUsedPaths(paths);
    if (referencedPaths.length > 0) {
      return res.status(409).json({
        success: false,
        error: `${referencedPaths.length} selected image(s) are still used, so nothing was deleted`,
        data: { referencedPaths },
        message: 'Some images are still used'
      });
    }

    const result = await MediaService.moveToTrash(paths, req.admin.id);
    res.status(result.moved.length ? 200 : 502).json({
      success: result.moved.length > 0,
      data: result,
      ...(result.moved.length ? {} : { error: 'Images could not be moved to the recycle bin' }),
      message: 'Images moved to the recycle bin'
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: error.message || 'Internal server error',
      message: 'Failed to delete images'
    });
  }
});

// GET /api/storage/trash - List the recycle bin
router.get('/trash', requireAdmin, async (req, res) => {
  try {
    res.json({ success: true, data: await MediaService.listTrash(), message: 'Recycle bin fetched' });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message, message: 'Failed to load the recycle bin' });
  }
});

// POST /api/storage/restore - Put images back where they were
router.post('/restore', requireAdmin, async (req, res) => {
  try {
    const names = Array.isArray(req.body?.names) ? [...new Set(req.body.names.map(String))] : [];
    if (names.length === 0 || names.length > 100) {
      return res.status(400).json({
        success: false,
        error: 'Choose between 1 and 100 images to restore',
        message: 'Choose between 1 and 100 images to restore'
      });
    }
    const result = await MediaService.restore(names, req.admin.id);
    res.status(result.restored.length ? 200 : 502).json({
      success: result.restored.length > 0,
      data: result,
      ...(result.restored.length ? {} : { error: 'Images could not be restored' }),
      message: 'Images restored'
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message, message: 'Failed to restore images' });
  }
});

// POST /api/storage - Upload image to ecommerce bucket
router.post('/', imageUpload, async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({
        success: false,
        error: 'No file uploaded',
        message: 'Please select a file to upload'
      });
    }

    const fileName = req.body.fileName || req.file.originalname;
    const contentType = req.body.contentType || req.file.mimetype;
    // Only the folders the shop uses, optionally with one numbered folder inside.
    const folder = String(req.body.folder || 'hero-folder').replace(/^\/+|\/+$/g, '');
    if (!/^[\w-]+(\/[\w-]+)*$/.test(folder) || !normalizeDeletePath(`${folder}/`)) {
      return res.status(400).json({ success: false, error: 'Unknown image folder', message: 'Unknown image folder' });
    }

    const uploadResult = await HeroService.uploadImage(
      req.file.buffer,
      fileName,
      contentType,
      folder
    );
    
    res.json({
      success: true,
      data: uploadResult,
      message: 'Image uploaded successfully'
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: error.message || 'Internal server error',
      message: 'Failed to upload image'
    });
  }
});

module.exports = router;
