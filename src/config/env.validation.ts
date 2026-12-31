/** Used only when a development server has no key of its own. It is public, so it protects nothing. */
export const DEVELOPMENT_BACKUP_KEY = '0123456789abcdef'.repeat(4);

export function validateEnv(config: Record<string, unknown>): Record<string, unknown> {
  const required = ['JWT_ACCESS_SECRET', 'JWT_REFRESH_SECRET'];
  if (config.NODE_ENV === 'production') {
    required.push('DATABASE_URL', 'BACKUP_ENCRYPTION_KEY');
  }
  for (const key of required) {
    if (!config[key] && config.NODE_ENV !== 'test') {
      throw new Error(`Missing required environment variable: ${key}`);
    }
  }

  const backupKey = config.BACKUP_ENCRYPTION_KEY;
  if (backupKey && !/^[0-9a-f]{64}$/i.test(String(backupKey))) {
    throw new Error('BACKUP_ENCRYPTION_KEY must be 64 hex characters');
  }
  if (config.NODE_ENV === 'production' && String(backupKey).toLowerCase() === DEVELOPMENT_BACKUP_KEY) {
    throw new Error('BACKUP_ENCRYPTION_KEY is the public example key. Set your own.');
  }
  return config;
}
