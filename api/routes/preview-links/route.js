// Private links to look at the closed shop. The owner makes and closes them; the shop itself opens and checks them.
const express = require('express');
const { PreviewLinksService } = require('../../../services/previewLinksService');
const { sendError } = require('../../../utils/shopError');

const router = express.Router();

const answer = (work, status = 200) => async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    res.status(status).json({ success: true, data: (await work(req)) ?? null });
  } catch (error) {
    sendError(res, error, 'The private link did not work');
  }
};

router.post('/', answer((req) => PreviewLinksService.create(req.admin.id), 201));
router.delete('/', answer(() => PreviewLinksService.closeAll()));
router.post('/open', answer((req) => PreviewLinksService.open(String(req.body?.code || ''))));
router.get('/check', answer(async (req) => ({ isValid: await PreviewLinksService.isValid(String(req.headers['x-preview-pass'] || '')) })));

module.exports = router;
