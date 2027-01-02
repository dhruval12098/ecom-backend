const express = require('express');
const { readId } = require('../../../utils/readId');
const { imageUpload } = require('../../../middleware/imageUpload');
const { CategoriesService } = require('../../../services/categoriesService');
const { CatalogService } = require('../../../services/catalogService');
const router = express.Router();

const buildCategoriesVersion = (categories) => {
  if (!Array.isArray(categories) || categories.length === 0) {
    return 'empty';
  }
  const signature = categories
    .map((cat) => {
      const subcats = Array.isArray(cat.subcategories) ? cat.subcategories : [];
      const subSignature = subcats
        .map((sub) => `${sub.id || ''}:${sub.slug || ''}:${sub.image || ''}`)
        .join(',');
      return `${cat.id || ''}:${cat.slug || ''}:${cat.image || ''}:${subSignature}`;
    })
    .join('|');
  let hash = 0;
  for (let i = 0; i < signature.length; i += 1) {
    hash = (hash * 31 + signature.charCodeAt(i)) | 0;
  }
  return `h:${hash}`;
};

// GET /api/categories/tree (admin)
router.get('/tree', async (req, res) => {
  try {
    res.json({ success: true, data: await CatalogService.getTree() });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message, message: 'Failed to fetch categories' });
  }
});

// GET /api/categories - nested catalog
router.get('/', async (req, res) => {
  try {
    const includeInactive = Boolean(req.admin) && String(req.query.includeInactive || '').toLowerCase() === 'true';
    const includeEmpty = String(req.query.includeEmpty || '').toLowerCase() === 'true';
    const isForCards = req.query.for === 'cards';
    const data = await CatalogService.getCatalog({ includeInactive, includeEmpty, isForCards });
    const version = buildCategoriesVersion(data);
    res.json({
      success: true,
      data,
      meta: { version },
      message: 'Categories fetched successfully'
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: error.message || 'Internal server error',
      message: 'Failed to fetch categories'
    });
  }
});

// GET /api/categories/meta - get catalog version
router.get('/meta', async (req, res) => {
  try {
    const includeInactive = Boolean(req.admin) && String(req.query.includeInactive || '').toLowerCase() === 'true';
    const includeEmpty = String(req.query.includeEmpty || '').toLowerCase() === 'true';
    const isForCards = req.query.for === 'cards';
    const data = await CatalogService.getCatalog({ includeInactive, includeEmpty, isForCards });
    const version = buildCategoriesVersion(data);
    res.json({
      success: true,
      data: { version },
      message: 'Categories version fetched successfully'
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: error.message || 'Internal server error',
      message: 'Failed to fetch categories version'
    });
  }
});

// POST /api/categories - create category
router.post('/', async (req, res) => {
  try {
    const created = await CategoriesService.createCategory(req.body);
    res.status(201).json({
      success: true,
      data: created,
      message: 'Category created successfully'
    });
  } catch (error) {
    res.status(400).json({
      success: false,
      error: error.message || 'Internal server error',
      message: 'Failed to create category'
    });
  }
});

// PUT /api/categories/:id - update category
router.put('/:id', async (req, res) => {
  try {
    const id = readId(req.params.id);
    if (isNaN(id)) {
      return res.status(400).json({
        success: false,
        error: 'Invalid ID format',
        message: 'ID must be a number'
      });
    }
    const updated = await CategoriesService.updateCategory(id, req.body);
    res.json({
      success: true,
      data: updated,
      message: 'Category updated successfully'
    });
  } catch (error) {
    if (error.message === 'Category not found') {
      return res.status(404).json({
        success: false,
        error: 'Not found',
        message: 'Category not found'
      });
    }
    res.status(400).json({
      success: false,
      error: error.message || 'Internal server error',
      message: 'Failed to update category'
    });
  }
});

// DELETE /api/categories/:id - delete category
router.delete('/:id', async (req, res) => {
  try {
    const id = readId(req.params.id);
    if (isNaN(id)) {
      return res.status(400).json({
        success: false,
        error: 'Invalid ID format',
        message: 'ID must be a number'
      });
    }
    await CategoriesService.deleteCategory(id);
    res.json({
      success: true,
      message: 'Category deleted successfully'
    });
  } catch (error) {
    res.status(error.status || 500).json({
      success: false,
      error: error.message || 'Internal server error',
      message: 'Failed to delete category'
    });
  }
});

// POST /api/categories/upload - upload category image
router.post('/upload', imageUpload, async (req, res) => {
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
    const uploadResult = await CategoriesService.uploadImage(
      req.file.buffer,
      fileName,
      contentType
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
