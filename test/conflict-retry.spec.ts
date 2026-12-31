import { ConflictException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { withConflictRetry } from '../src/prisma/prisma.service';

const conflict = () =>
  new Prisma.PrismaClientUnknownRequestError('MysqlError { code: 1020, message: "Record has changed" }', {
    clientVersion: 'x',
  });
const known = (code: string) => new Prisma.PrismaClientKnownRequestError('x', { code, clientVersion: 'x' });

describe('withConflictRetry', () => {
  it('runs again after a write conflict', async () => {
    const run = jest.fn().mockRejectedValueOnce(conflict()).mockRejectedValueOnce(known('P2034')).mockResolvedValue(1);
    await expect(withConflictRetry(run)).resolves.toBe(1);
    expect(run).toHaveBeenCalledTimes(3);
  });

  it('gives up after a few attempts', async () => {
    const run = jest.fn().mockImplementation(() => Promise.reject(conflict()));
    await expect(withConflictRetry(run)).rejects.toThrow('1020');
    expect(run).toHaveBeenCalledTimes(4);
  });

  it('reports a changed record as a conflict and does not repeat other errors', async () => {
    const changed = jest.fn().mockRejectedValue(known('P2025'));
    await expect(withConflictRetry(changed)).rejects.toBeInstanceOf(ConflictException);
    const duplicate = jest.fn().mockRejectedValue(known('P2002'));
    await expect(withConflictRetry(duplicate)).rejects.toMatchObject({ code: 'P2002' });
    expect(duplicate).toHaveBeenCalledTimes(1);
  });
});
