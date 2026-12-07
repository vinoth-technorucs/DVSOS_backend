const express = require('express');
const cors = require('cors');
const helmet = require('helmet');

const env = require('./config/env');
const routes = require('./routes');
const { serveSwagger } = require('./docs/swagger');
const { apiResponse } = require('./common/utils/apiResponse');
const notFoundMiddleware = require('./common/middleware/notFound.middleware');
const errorMiddleware = require('./common/middleware/error.middleware');

const app = express();
const helmetMiddleware = helmet();

app.set('trust proxy', 1);
app.use((req, res, next) => {
  if (req.path === '/api-docs' || req.path.startsWith('/api-docs/') || req.path === '/api-docs.json') {
    return next();
  }

  return helmetMiddleware(req, res, next);
});
app.use(cors({ origin: true, credentials: true }));
app.use(express.json({ limit: '25mb' }));
app.use(express.urlencoded({ limit: '25mb', extended: true }));

app.use((req, res, next) => {
  const startedAt = Date.now();

  res.on('finish', () => {
    const duration = Date.now() - startedAt;
    console.info(`${req.method} ${req.originalUrl} ${res.statusCode} ${duration}ms`);
  });

  next();
});

app.get('/', (req, res) => {
  return apiResponse(res, {
    message: 'DVSOS Backend API',
    data: {
      app: env.appName,
      apiPrefix: env.apiPrefix,
      docs: '/api-docs'
    }
  });
});

serveSwagger(app);
app.use(env.apiPrefix, routes);

app.use(notFoundMiddleware);
app.use(errorMiddleware);

module.exports = app;
