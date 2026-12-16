const parsePositiveInt = (value, fallback) => {
  const parsed = Number.parseInt(value, 10);

  if (Number.isNaN(parsed) || parsed <= 0) {
    return fallback;
  }

  return parsed;
};

const parseLimit = (rawLimit, fallback, maxLimit = null) => {
  if (String(rawLimit || '').trim().toLowerCase() === 'all' && maxLimit) {
    return maxLimit;
  }

  const parsed = parsePositiveInt(rawLimit, fallback);
  return maxLimit ? Math.min(parsed, maxLimit) : parsed;
};

module.exports = {
  parsePositiveInt,
  parseLimit
};
