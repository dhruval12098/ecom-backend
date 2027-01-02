// The newsletter list. Visitors join and leave; the admin sees who is on it and who has a welcome code.
const express = require('express');
const { WelcomeService } = require('../../../services/welcomeService');
const { sendError } = require('../../../utils/shopError');

const router = express.Router();
const answer = (work) => async (req, res) => {
  try {
    res.json({ success: true, data: (await work(req)) ?? null });
  } catch (error) {
    sendError(res, error, 'The newsletter list could not be changed');
  }
};
const readPage = (value, normal, most) => Math.min(most, Math.max(1, Math.floor(Number(value)) || normal));

router.post('/', answer((req) => WelcomeService.join({ email: req.body?.email, source: 'newsletter', wantsNews: true })));
router.post('/leave', answer((req) => WelcomeService.leave(req.body?.token)));

router.get('/', answer(({ query }) => WelcomeService.listPeople({
  search: String(query.search || '').trim().slice(0, 200), onlyNewsletter: query.only === 'newsletter',
  page: readPage(query.page, 1, 100_000), pageSize: readPage(query.pageSize, 25, 1000)
})));
router.post('/remove', answer(async (req) => ({ removed: await WelcomeService.removeSubscribers(req.body?.ids) })));

module.exports = router;
