const swaggerUi = require('swagger-ui-express');

const env = require('../config/env');
const routes = require('../routes');
const { collectRoutes } = require('./collectRoutes');

const toOpenApiPath = (path) => path.replace(/:([A-Za-z0-9_]+)/g, '{$1}');

const tagFor = (path) => {
  const parts = path.split('/').filter(Boolean);

  if (['mobile', 'crm', 'admin'].includes(parts[0]) && parts[1]) {
    return `${parts[0]}/${parts[1]}`;
  }

  return parts[0] || 'general';
};

const pathParameters = (openApiPath) => {
  const names = [];
  const pattern = /\{([A-Za-z0-9_]+)\}/g;
  let match = pattern.exec(openApiPath);

  while (match) {
    names.push(match[1]);
    match = pattern.exec(openApiPath);
  }

  return names.map((name) => ({
    name,
    in: 'path',
    required: true,
    schema: {
      type: name === 'id' || /Id$/.test(name) ? 'integer' : 'string'
    }
  }));
};

const jsonBody = (schema) => ({
  required: true,
  content: {
    'application/json': { schema }
  }
});

const operationDetails = {
  'post /auth/login': {
    summary: 'Log in and receive a bearer token',
    parameters: [
      {
        name: 'x-client-platform',
        in: 'header',
        required: false,
        schema: {
          type: 'string',
          enum: ['web', 'mobile', 'mobile-gate', 'mobile-crm', 'mobile-advisor', 'mobile-manager', 'mobile-supervisor'],
          default: 'web'
        },
        description: 'Client application. Defaults to web.'
      }
    ],
    requestBody: jsonBody({
      type: 'object',
      required: ['emailId', 'password'],
      properties: {
        emailId: { type: 'string', example: 'advisor@example.com' },
        password: { type: 'string', format: 'password' }
      }
    }),
    responses: {
      200: {
        description: 'Login successful. Copy data.token into Authorize.',
        content: {
          'application/json': {
            schema: {
              allOf: [
                { $ref: '#/components/schemas/ApiResponse' },
                {
                  type: 'object',
                  properties: {
                    data: {
                      type: 'object',
                      properties: {
                        token: { type: 'string' },
                        user: { type: 'object' },
                        menus: { type: 'array', items: { type: 'object' } }
                      }
                    }
                  }
                }
              ]
            }
          }
        }
      }
    }
  },
  'post /auth/forgot-password': {
    summary: 'Send a password reset email',
    requestBody: jsonBody({
      type: 'object',
      required: ['emailId'],
      properties: {
        emailId: { type: 'string' }
      }
    })
  },
  'post /auth/reset-password': {
    summary: 'Reset a password with the emailed token',
    requestBody: jsonBody({
      type: 'object',
      required: ['token', 'password', 'confirmPassword'],
      properties: {
        token: { type: 'string' },
        password: { type: 'string', format: 'password' },
        confirmPassword: { type: 'string', format: 'password' }
      }
    })
  },
  'put /auth/profile': {
    summary: 'Update the logged-in user profile',
    requestBody: jsonBody({
      type: 'object',
      required: ['fullName', 'emailId', 'mobileNo'],
      properties: {
        fullName: { type: 'string' },
        emailId: { type: 'string' },
        mobileNo: { type: 'string' }
      }
    })
  },
  'get /mobile/gate-entry/check-vehicle': {
    summary: 'Look up a vehicle before creating a gate entry',
    parameters: [
      {
        name: 'registrationNumber',
        in: 'query',
        required: true,
        schema: { type: 'string', example: 'KA01AB1234' }
      }
    ]
  },
  'get /mobile/gate-entry/active': {
    summary: 'Get the active gate entry for a vehicle',
    parameters: [
      {
        name: 'registrationNumber',
        in: 'query',
        required: true,
        schema: { type: 'string' }
      }
    ]
  },
  'post /mobile/gate-entry': {
    summary: 'Create a gate entry and notify the assigned advisor',
    requestBody: jsonBody({
      type: 'object',
      required: ['registrationNumber', 'entryType'],
      properties: {
        registrationNumber: { type: 'string', example: 'KA01AB1234' },
        entryType: { type: 'string', enum: ['service', 'pickup', 'enquiry'] },
        whatsappNumber: {
          type: 'string',
          description: 'Required when the vehicle is new. 10-digit India mobile number.',
          example: '9876543210'
        },
        remarks: { type: 'string', maxLength: 200 },
        locationId: { type: 'integer', description: 'Optional. Admins may send a location id.' }
      }
    })
  },
  'put /gate-entries/{id}/assign-advisor': {
    summary: 'Assign or reassign an advisor and send a notification',
    requestBody: jsonBody({
      type: 'object',
      required: ['advisorId'],
      properties: {
        advisorId: { type: 'integer' }
      }
    })
  },
  'post /device-token': {
    summary: 'Register the current device FCM token',
    requestBody: jsonBody({
      type: 'object',
      required: ['token'],
      properties: {
        token: { type: 'string' },
        platform: { type: 'string', enum: ['android', 'ios', 'web'] },
        deviceId: { type: 'string' }
      }
    })
  },
  'post /admin/service-items/import': {
    summary: 'Import service items from a spreadsheet',
    requestBody: {
      required: true,
      content: {
        'multipart/form-data': {
          schema: {
            type: 'object',
            required: ['file'],
            properties: {
              file: { type: 'string', format: 'binary' }
            }
          }
        }
      }
    }
  },
  'put /device-token': {
    summary: 'Deactivate a device FCM token',
    requestBody: jsonBody({
      type: 'object',
      properties: {
        token: { type: 'string' },
        deviceId: { type: 'string' }
      }
    })
  },
  'get /kiosk/tv': {
    summary: 'TV kiosk dashboard',
    parameters: [
      {
        name: 'kioskKey',
        in: 'query',
        required: false,
        schema: { type: 'string' },
        description: 'Location kiosk key. A bearer token is used when this is omitted.'
      },
      {
        name: 'x-kiosk-key',
        in: 'header',
        required: false,
        schema: { type: 'string' }
      }
    ]
  }
};

const defaultResponses = {
  200: {
    description: 'Success',
    content: {
      'application/json': {
        schema: { $ref: '#/components/schemas/ApiResponse' }
      }
    }
  },
  400: { description: 'Validation error' },
  401: { description: 'Authentication required or token invalid' },
  403: { description: 'Not allowed for this role or location' }
};

const buildSpec = () => {
  const collected = collectRoutes(routes);
  const paths = {};
  const tags = new Set();

  collected.forEach((route) => {
    const openApiPath = toOpenApiPath(route.path);
    const method = route.method;
    const tag = tagFor(route.path);
    const detailKey = `${method} ${openApiPath}`;
    const detail = operationDetails[detailKey] || {};

    tags.add(tag);

    if (!paths[openApiPath]) {
      paths[openApiPath] = {};
    }

    const parameters = [
      ...pathParameters(openApiPath),
      ...(detail.parameters || [])
    ];

    paths[openApiPath][method] = {
      tags: [tag],
      summary: detail.summary || `${method.toUpperCase()} ${openApiPath}`,
      operationId: `${method}_${openApiPath.replace(/[{}]/g, '').replace(/[^A-Za-z0-9]+/g, '_')}`,
      ...(route.secured ? { security: [{ bearerAuth: [] }] } : {}),
      ...(parameters.length > 0 ? { parameters } : {}),
      ...(detail.requestBody ? { requestBody: detail.requestBody } : {}),
      responses: {
        ...defaultResponses,
        ...(detail.responses || {})
      }
    };
  });

  return {
    openapi: '3.0.3',
    info: {
      title: env.appName,
      version: '1.0.0',
      description: 'Call POST /auth/login, copy data.token, then choose Authorize and paste the token. Swagger adds the Bearer prefix.'
    },
    servers: [
      { url: env.apiPrefix }
    ],
    tags: [...tags].sort().map((name) => ({ name })),
    components: {
      securitySchemes: {
        bearerAuth: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'JWT'
        }
      },
      schemas: {
        ApiResponse: {
          type: 'object',
          properties: {
            success: { type: 'boolean' },
            message: { type: 'string' },
            data: {},
            meta: {}
          }
        }
      }
    },
    paths
  };
};

const spec = buildSpec();

const serveSwagger = (app) => {
  app.get('/api-docs.json', (req, res) => {
    res.json(spec);
  });

  app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(spec, {
    customSiteTitle: `${env.appName} API`,
    swaggerOptions: {
      persistAuthorization: true,
      displayRequestDuration: true,
      docExpansion: 'none',
      tagsSorter: 'alpha',
      operationsSorter: 'alpha'
    }
  }));
};

module.exports = {
  spec,
  serveSwagger
};
