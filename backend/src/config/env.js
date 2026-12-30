import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const configDir = path.dirname(fileURLToPath(import.meta.url));
const backendRoot = path.resolve(configDir, '../..');
const repoRoot = path.resolve(backendRoot, '..');

dotenv.config({ path: path.join(repoRoot, '.env') });
dotenv.config({ path: path.join(backendRoot, '.env') });

function required(name) {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required environment variable ${name}`);
  }
  return value;
}

function requireSecret(name, minLength) {
  const value = required(name);
  if (value.length < minLength) {
    throw new Error(`${name} must be at least ${minLength} characters`);
  }
  return value;
}

function parseOrigins(raw) {
  const list = String(raw || 'http://localhost:5173')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  if (list.includes('*')) {
    throw new Error('CLIENT_ORIGIN cannot contain "*" when credentials are enabled');
  }

  return list;
}

function parseBoolean(value, fallback) {
  if (value === undefined || value === '') {
    return fallback;
  }
  return value === 'true' || value === '1';
}

function parsePositiveInt(value, fallback) {
  const parsed = Number.parseInt(value ?? '', 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function parseSameSite(value) {
  const normalized = String(value || 'lax').toLowerCase();
  if (normalized === 'strict' || normalized === 'lax' || normalized === 'none') {
    return normalized;
  }
  throw new Error(`Invalid COOKIE_SAMESITE value: ${value}`);
}

const nodeEnv = process.env.NODE_ENV || 'development';
const clientOrigins = parseOrigins(process.env.CLIENT_ORIGIN);
const jwtAccessSecret = requireSecret('JWT_ACCESS_SECRET', 32);
const jwtRefreshSecret = requireSecret('JWT_REFRESH_SECRET', 32);

if (jwtAccessSecret === jwtRefreshSecret) {
  throw new Error('JWT_ACCESS_SECRET and JWT_REFRESH_SECRET must be different');
}

const cookieSameSite = parseSameSite(process.env.COOKIE_SAMESITE);
const cookieSecure = parseBoolean(process.env.COOKIE_SECURE, nodeEnv === 'production');

if (cookieSameSite === 'none' && !cookieSecure) {
  throw new Error('COOKIE_SECURE must be true when COOKIE_SAMESITE is "none"');
}

export const env = {
  nodeEnv,
  isProduction: nodeEnv === 'production',
  host: process.env.HOST || '0.0.0.0',
  port: Number(process.env.PORT || 4000),
  serviceVersion: process.env.SERVICE_VERSION || '0.1.0',
  clientOrigin: clientOrigins[0],
  clientOrigins,
  mongodbUri: required('MONGODB_URI'),
  redisUrl: required('REDIS_URL'),
  aiServiceUrl: required('AI_SERVICE_URL').replace(/\/$/, ''),
  internalServiceToken: requireSecret('INTERNAL_SERVICE_TOKEN', 24),
  jwt: {
    accessSecret: jwtAccessSecret,
    refreshSecret: jwtRefreshSecret,
    accessExpiresIn: process.env.JWT_ACCESS_EXPIRES_IN || '15m',
    refreshExpiresIn: process.env.JWT_REFRESH_EXPIRES_IN || '14d',
  },
  bcryptRounds: parsePositiveInt(process.env.BCRYPT_ROUNDS, 12),
  cookie: {
    refreshName: 'collabora_refresh',
    secure: cookieSecure,
    sameSite: cookieSameSite,
    path: '/api/v1/auth',
  },
  rateLimit: {
    windowMs: parsePositiveInt(process.env.AUTH_RATE_LIMIT_WINDOW_MS, 15 * 60 * 1000),
    authMax: parsePositiveInt(process.env.AUTH_RATE_LIMIT_MAX, 20),
    sensitiveMax: parsePositiveInt(process.env.SENSITIVE_RATE_LIMIT_MAX, 10),
  },
  email: {
    transport: (process.env.EMAIL_TRANSPORT || 'console').toLowerCase(),
    from: process.env.EMAIL_FROM || 'COLLABORA AI <no-reply@collabora.local>',
    smtp: {
      host: process.env.SMTP_HOST || '',
      port: parsePositiveInt(process.env.SMTP_PORT, 587),
      secure: parseBoolean(process.env.SMTP_SECURE, false),
      user: process.env.SMTP_USER || '',
      pass: process.env.SMTP_PASS || '',
    },
  },
  uploads: {
    dir: path.resolve(backendRoot, process.env.UPLOAD_DIR || 'uploads'),
    maxBytes: parsePositiveInt(process.env.MAX_UPLOAD_BYTES, 10 * 1024 * 1024),
  },
  realtime: {
    redisAdapter: parseBoolean(process.env.SOCKET_REDIS_ADAPTER, nodeEnv !== 'test'),
  },
};
