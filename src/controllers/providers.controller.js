const asyncHandler = require('../utils/asyncHandler');
const providersService = require('../services/providers.service');

const list = asyncHandler(async (req, res) => {
  const result = await providersService.listProviders();
  res.status(200).json(result);
});

const create = asyncHandler(async (req, res) => {
  const provider = await providersService.createProvider(req.validated.body);
  res.status(201).json({ provider });
});

const update = asyncHandler(async (req, res) => {
  const provider = await providersService.updateProvider(
    req.validated.params.id,
    req.validated.body
  );
  res.status(200).json({ provider });
});

const remove = asyncHandler(async (req, res) => {
  await providersService.deleteProvider(req.validated.params.id);
  res.status(204).send();
});

module.exports = { list, create, update, remove };
