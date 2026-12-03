/*
 * Purpose: read the local or hosted settings before starting the app.
 */

import 'dotenv/config';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const projectRoot = fileURLToPath(new URL('../', import.meta.url));
export function readConfig(env = process.env) {
  const production = env.NODE_ENV === 'production';
  const volume = env.RAILWAY_VOLUME_MOUNT_PATH;
  if (env.RAILWAY_ENVIRONMENT_ID && !volume) {
    throw new Error('Attach a Railway volume at /data before starting the service.');
  }
  if (production && (!env.SESSION_SECRET || env.SESSION_SECRET.length < 32)) {
    throw new Error('Production requires SESSION_SECRET with at least 32 characters.');
  }
  const dataDirectory = path.resolve(projectRoot, env.DATA_DIRECTORY || volume || 'data');
  const databasePath = path.resolve(
    projectRoot,
    env.DATABASE_PATH || path.join(dataDirectory, 'conference.sqlite'),
  );
  // Keep the existing local uploads location; hosted files live alongside the database.
  const uploadDirectory = path.resolve(
    projectRoot,
    env.UPLOAD_DIRECTORY ||
      (env.DATA_DIRECTORY || volume ? path.join(dataDirectory, 'uploads') : 'uploads'),
  );
  if (volume) {
    for (const location of [databasePath, uploadDirectory]) {
      const relative = path.relative(path.resolve(volume), location);
      if (
        !relative ||
        relative === '..' ||
        relative.startsWith(`..${path.sep}`) ||
        path.isAbsolute(relative)
      ) {
        throw new Error(
          'Database and uploads must be inside the Railway volume. Remove local path overrides.',
        );
      }
    }
  }
  const port = Number(env.PORT || 3000);
  const trustProxy = Number(env.TRUST_PROXY_HOPS || 0);
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    throw new Error('PORT must be an integer from 1 to 65535.');
  if (!Number.isInteger(trustProxy) || trustProxy < 0 || trustProxy > 5)
    throw new Error('TRUST_PROXY_HOPS must be an integer from 0 to 5.');
  return {
    production,
    secureCookie: production,
    trustProxy,
    host: env.HOST || (production ? '0.0.0.0' : '127.0.0.1'),
    port,
    databasePath,
    uploadDirectory,
  };
}

export const config = readConfig();
