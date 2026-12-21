const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const env = require('./config/env');
const routes = require('./routes');
const notFoundHandler = require('./middleware/notFound');
const errorHandler = require('./middleware/errorHandler');

const app = express();

// Do not advertise the framework.
app.disable('x-powered-by');

// Secure HTTP headers.
app.use(helmet());

// Browser access policy. "*" allows any origin; set CORS_ORIGIN to a
// comma-separated allowlist in production if the API is called from browsers.
const corsOrigin =
  env.CORS_ORIGIN === '*'
    ? '*'
    : env.CORS_ORIGIN.split(',')
        .map((origin) => origin.trim())
        .filter(Boolean);

app.use(cors({ origin: corsOrigin }));

// JSON body parsing with a small size limit to reduce abuse.
app.use(express.json({ limit: '100kb' }));

// All API routes are mounted at the root so paths match the project brief
// exactly (for example POST /auth/register and GET /bookings).
app.use(routes);

// Unknown routes -> consistent 404 error shape.
app.use(notFoundHandler);

// Central error handler -> consistent error shape for every failure.
app.use(errorHandler);

module.exports = app;
