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

function requireToken(name) {
  const value = required(name);
  if (value.length < 24) {
    throw new Error(`${name} must be at least 24 characters`);
  }
  return value;
}

export const env = {
  nodeEnv: process.env.NODE_ENV || 'development',
  host: process.env.HOST || '0.0.0.0',
  port: Number(process.env.PORT || 4000),
  serviceVersion: process.env.SERVICE_VERSION || '0.1.0',
  clientOrigin: process.env.CLIENT_ORIGIN || 'http://localhost:5173',
  mongodbUri: required('MONGODB_URI'),
  redisUrl: required('REDIS_URL'),
  aiServiceUrl: required('AI_SERVICE_URL').replace(/\/$/, ''),
  internalServiceToken: requireToken('INTERNAL_SERVICE_TOKEN'),
};
