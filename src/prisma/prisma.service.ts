import { ConflictException, Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';

const MAX_ATTEMPTS = 4;

/** Another transaction touched the same rows first; the database rolled this one back. */
export function isWriteConflict(err: unknown): boolean {
  if (err instanceof Prisma.PrismaClientKnownRequestError) return err.code === 'P2034';
  // MariaDB 1020 (row changed since read) and 1213 (deadlock), when Prisma has no code for them
  return err instanceof Prisma.PrismaClientUnknownRequestError && /code: (1020|1213)\b/.test(err.message);
}

/**
 * Runs a transaction again after a write conflict. An update whose `where` includes the values it
 * was calculated from finds nothing if they changed meanwhile, which becomes a 409.
 */
export async function withConflictRetry<T>(run: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await run();
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2025') {
        throw new ConflictException('This record was just updated. Please try again.');
      }
      if (!isWriteConflict(err) || attempt >= MAX_ATTEMPTS) throw err;
      await new Promise((resolve) => setTimeout(resolve, attempt * 20 + Math.random() * 30));
    }
  }
}

type TransactionOptions = {
  maxWait?: number;
  timeout?: number;
  isolationLevel?: Prisma.TransactionIsolationLevel;
};

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  /** Callbacks may run more than once, so they must only do database work. */
  override $transaction<P extends Prisma.PrismaPromise<any>[]>(
    arg: [...P],
    options?: { isolationLevel?: Prisma.TransactionIsolationLevel },
  ): Promise<any>;
  override $transaction<R>(
    fn: (tx: Prisma.TransactionClient) => Promise<R>,
    options?: TransactionOptions,
  ): Promise<R>;
  override $transaction(arg: any, options?: any): Promise<any> {
    if (typeof arg !== 'function') return super.$transaction(arg, options);
    return withConflictRetry(() => super.$transaction(arg, options));
  }

  async onModuleInit(): Promise<void> {
    if (process.env.NODE_ENV !== 'test') {
      await this.$connect();
    }
  }

  async onModuleDestroy(): Promise<void> {
    if (process.env.NODE_ENV !== 'test') {
      await this.$disconnect();
    }
  }
}
