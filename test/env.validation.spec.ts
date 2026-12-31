import { DEVELOPMENT_BACKUP_KEY, validateEnv } from '../src/config/env.validation';

const production = {
  NODE_ENV: 'production',
  JWT_ACCESS_SECRET: 'a',
  JWT_REFRESH_SECRET: 'b',
  DATABASE_URL: 'mysql://localhost/db',
};
const ownKey = 'ab'.repeat(32);

describe('Backup key at startup', () => {
  it('accepts a private key in production', () => {
    expect(() => validateEnv({ ...production, BACKUP_ENCRYPTION_KEY: ownKey })).not.toThrow();
  });

  it('refuses production without a key', () => {
    expect(() => validateEnv(production)).toThrow('Missing required environment variable: BACKUP_ENCRYPTION_KEY');
  });

  it('refuses the public example key in production', () => {
    expect(() => validateEnv({ ...production, BACKUP_ENCRYPTION_KEY: DEVELOPMENT_BACKUP_KEY })).toThrow('public example key');
  });

  it.each(['abc', 'z'.repeat(64), ownKey + 'ab'])('refuses a malformed key (%s)', (key) => {
    expect(() => validateEnv({ ...production, NODE_ENV: 'development', BACKUP_ENCRYPTION_KEY: key })).toThrow('64 hex characters');
  });

  it('lets a development server start without a key', () => {
    expect(() => validateEnv({ ...production, NODE_ENV: 'development' })).not.toThrow();
  });
});
