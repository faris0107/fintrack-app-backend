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
  return config;
}
