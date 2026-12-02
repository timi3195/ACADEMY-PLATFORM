const cors = require('cors');

const isLocalhost = (hostname) => {
  const normalizedHostname = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  return normalizedHostname === 'localhost' ||
    normalizedHostname.endsWith('.localhost') ||
    normalizedHostname === '::1' ||
    /^127(?:\.\d{1,3}){3}$/.test(normalizedHostname);
};

const normalizeOrigin = (value, name, production) => {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`${name} must contain valid absolute origins.`);
  }

  const allowedProtocol = url.protocol === 'https:' ||
    (!production && url.protocol === 'http:');
  if (!allowedProtocol || !url.hostname || url.hostname.includes('*') ||
      url.username || url.password ||
      url.pathname !== '/' || url.search || url.hash ||
      (production && isLocalhost(url.hostname))) {
    throw new Error(`${name} must contain exact${production ? ' HTTPS' : ''} origins only.`);
  }

  return url.origin;
};

const getAllowedOrigins = () => {
  const production = process.env.NODE_ENV === 'production';
  const configuredOrigins = String(process.env.FRONTEND_ORIGINS || "")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);
  const configured = [
    ['FRONTEND_URL', process.env.FRONTEND_URL],
    ['VERCEL_FRONTEND_URL', process.env.VERCEL_FRONTEND_URL],
    ...configuredOrigins.map((origin) => ['FRONTEND_ORIGINS', origin])
  ]
    .filter(([, origin]) => origin)
    .map(([name, origin]) => normalizeOrigin(origin, name, production));
  const productionOrigins = [
    'https://academy-platform-lac-five.vercel.app',
    'https://academy-platform.vercel.app'
  ];
  const developmentOrigins = production ? [] : [
    'http://localhost:5173',
    'http://localhost:5174',
    'http://localhost:3000'
  ];

  return [...new Set([...configured, ...productionOrigins, ...developmentOrigins])];
};

const configureCors = (app) => {
  const allowedOrigins = getAllowedOrigins();

  const corsOptions = {
    origin(origin, callback) {
      if (!origin) {
        return callback(null, true);
      }

      if (allowedOrigins.includes(origin)) {
        return callback(null, true);
      }

      return callback(new Error(`CORS origin not allowed: ${origin}`));
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
    optionsSuccessStatus: 204
  };

  app.use(cors(corsOptions));
  app.options(/.*/, cors(corsOptions));
};

module.exports = {
  getAllowedOrigins,
  configureCors
};
