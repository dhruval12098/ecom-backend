// The list of VAT rates. Every admin can read it; only the owner changes it.
const express = require('express');
const { VatRatesService } = require('../../../services/vatRatesService');
const { sendError } = require('../../../utils/shopError');

const router = express.Router();
const answer = (work, status = 200) => async (req, res) => {
  try {
    res.status(status).json({ success: true, data: (await work(req)) ?? null });
  } catch (error) {
    sendError(res, error, 'The VAT rates could not be changed');
  }
};

router.get('/', answer(() => VatRatesService.list()));
router.post('/', answer((req) => VatRatesService.save(null, req.body), 201));
router.put('/:id(\\d+)', answer((req) => VatRatesService.save(Number(req.params.id), req.body)));
router.delete('/:id(\\d+)', answer((req) => VatRatesService.remove(Number(req.params.id))));

module.exports = router;
