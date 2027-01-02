// The pop-up in the shop, for the admin. The shop itself reads the offer with the menu.
const express = require('express');
const { WelcomeService } = require('../../../services/welcomeService');
const { sendError } = require('../../../utils/shopError');

const router = express.Router();
const answer = (work) => async (req, res) => {
  try {
    res.json({ success: true, data: await work(req) });
  } catch (error) {
    sendError(res, error, 'The welcome offer could not be changed');
  }
};

router.get('/', answer(() => WelcomeService.getOffer()));
router.put('/', answer((req) => WelcomeService.saveOffer(req.body)));

module.exports = router;
