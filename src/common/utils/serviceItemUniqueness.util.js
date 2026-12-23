const collapseWhitespace = (value) => {
  if (value === undefined || value === null) return '';
  return String(value).trim().replace(/\s+/g, ' ');
};

const normalizeServiceItemPart = (value) => collapseWhitespace(value).toLowerCase();

const normalizeStoredServiceItemName = (value) => collapseWhitespace(value);

const normalizeStoredServiceItemModel = (value) => {
  const cleaned = collapseWhitespace(value);
  return cleaned || null;
};

const buildServiceItemUniqueKey = (name, model) => (
  `${normalizeServiceItemPart(name)}::${normalizeServiceItemPart(model)}`
);

const buildDuplicateServiceItemMessage = (name, model) => {
  const cleanName = normalizeStoredServiceItemName(name);
  const cleanModel = normalizeStoredServiceItemModel(model);

  if (cleanModel) {
    return `Service item "${cleanName}" for model "${cleanModel}" already exists`;
  }

  return `Service item "${cleanName}" without a model already exists`;
};

const createDuplicateServiceItemError = (name, model) => {
  const error = new Error(buildDuplicateServiceItemMessage(name, model));
  error.statusCode = 409;
  error.data = {
    code: 'DUPLICATE_SERVICE_ITEM',
    fields: ['name', 'model']
  };
  return error;
};

const findDuplicateServiceItem = async (prismaClient, { name, model, excludeId } = {}) => {
  const targetKey = buildServiceItemUniqueKey(name, model);

  const items = await prismaClient.serviceItem.findMany({
    where: excludeId ? { id: { not: excludeId } } : undefined,
    select: { id: true, name: true, model: true, categoryId: true }
  });

  return items.find((item) => buildServiceItemUniqueKey(item.name, item.model) === targetKey) || null;
};

module.exports = {
  normalizeStoredServiceItemName,
  normalizeStoredServiceItemModel,
  buildServiceItemUniqueKey,
  buildDuplicateServiceItemMessage,
  createDuplicateServiceItemError,
  findDuplicateServiceItem
};
