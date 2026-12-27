// What admins did, and problems that need attention.
const express = require('express');
const { MonitorService } = require('../../../services/monitorService');
const { sendError } = require('../../../utils/shopError');

const router = express.Router();
const answer = (work) => async (req, res) => {
  try {
    res.json({ success: true, data: (await work(req)) ?? null });
  } catch (error) {
    sendError(res, error, 'Could not load this list');
  }
};
const readNumber = (value, fallback, max) => Math.min(max, Math.max(0, parseInt(value, 10) || fallback));

router.get('/activity', answer((req) =>
  MonitorService.listActivity({ limit: readNumber(req.query.limit, 50, 200) || 50, offset: readNumber(req.query.offset, 0, 1e6) })));
router.get('/problems', answer(() => MonitorService.listProblems()));
router.delete('/problems', answer((req) => MonitorService.closeProblem(String(req.body?.key || ''))));

module.exports = router;
