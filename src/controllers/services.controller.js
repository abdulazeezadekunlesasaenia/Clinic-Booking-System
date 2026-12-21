const asyncHandler = require('../utils/asyncHandler');
const servicesService = require('../services/services.service');

const list = asyncHandler(async (req, res) => {
  const result = await servicesService.listServices(req.validated.query);
  res.status(200).json(result);
});

const create = asyncHandler(async (req, res) => {
  const service = await servicesService.createService(req.user, req.validated.body);
  res.status(201).json({ service });
});

const update = asyncHandler(async (req, res) => {
  const service = await servicesService.updateService(
    req.user,
    req.validated.params.id,
    req.validated.body
  );
  res.status(200).json({ service });
});

const remove = asyncHandler(async (req, res) => {
  await servicesService.deleteService(req.user, req.validated.params.id);
  res.status(204).send();
});

module.exports = { list, create, update, remove };
