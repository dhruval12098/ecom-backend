// Logins for the admin. Only an owner reaches these routes (middleware/accessPolicy.js).
const express = require('express');
const { AdminsService } = require('../../../services/adminsService');
const { sendError } = require('../../../utils/shopError');

const router = express.Router();

const answer = (work, status = 200) => async (req, res) => {
  try {
    res.status(status).json({ success: true, data: (await work(req)) ?? null });
  } catch (error) {
    sendError(res, error, 'Failed to save the login');
  }
};

router.get('/', answer(() => AdminsService.list()));
router.post('/', answer((req) => AdminsService.create(req.body), 201));
router.put('/:id(\\d+)', answer((req) => AdminsService.update(Number(req.params.id), req.body, req.admin.id)));
router.delete('/:id(\\d+)', answer((req) => AdminsService.remove(Number(req.params.id), req.admin.id)));

module.exports = router;
