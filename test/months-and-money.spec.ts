import { monthRange, zonedDate, zonedDay } from '../src/common/dates';
import { hashShortCode, newShortCode } from '../src/common/short-code';
import { DashboardService } from '../src/modules/dashboard/dashboard.service';
import { NetWorthService } from '../src/modules/net-worth/net-worth.module';

const INDIA = 'Asia/Kolkata';

describe('Months in the user timezone', () => {
  it('counts 3 AM on 1 January in India as January', () => {
    const early = new Date('2026-12-31T21:30:00Z');
    expect(zonedDate(early, INDIA)).toEqual({ year: 2027, month: 1, day: 1 });
    expect(zonedDay(early, INDIA)).toBe('2027-01-01');
    const january = monthRange(2027, 1, INDIA);
    expect(january.start.toISOString()).toBe('2026-12-31T18:30:00.000Z');
    expect(january.end.toISOString()).toBe('2027-01-31T18:29:59.999Z');
    expect(early >= january.start && early <= january.end).toBe(true);
  });

  it('handles daylight saving and ranges that cross a year', () => {
    const march = monthRange(2026, 3, 'America/New_York');
    expect(march.start.toISOString()).toBe('2026-03-01T05:00:00.000Z');
    expect(march.end.toISOString()).toBe('2026-04-01T03:59:59.999Z');
    expect(monthRange(2026, 4, 'UTC', 12).end.toISOString()).toBe('2027-03-31T23:59:59.999Z');
  });

  it('resolves dashboard periods', () => {
    const range = (period: any, now: string) =>
      Object.values(new DashboardService({} as any).resolveDateRange(period, INDIA, undefined, undefined, new Date(now)))
        .map((d) => zonedDay(d as Date, INDIA))
        .join(' to ');
    const now = '2026-12-31T21:30:00Z';
    expect(range('this_month', now)).toBe('2027-01-01 to 2027-01-31');
    expect(range('last_month', now)).toBe('2026-12-01 to 2026-12-31');
    expect(range('last_3_months', now)).toBe('2026-11-01 to 2027-01-31');
    expect(range('last_6_months', now)).toBe('2026-08-01 to 2027-01-31');
    expect(range('this_year', now)).toBe('2027-01-01 to 2027-01-31');
  });
});

describe('Net worth', () => {
  const summary = (rows: Record<string, any[]>, openingBalance = 0) => {
    const list = (name: string) => ({ findMany: async () => rows[name] ?? [] });
    const prisma: any = {
      userSetting: { findUnique: async () => ({ openingBalance }) },
      ...Object.fromEntries(
        ['salaryRecord', 'incomeRecord', 'expense', 'savingsGoal', 'investment', 'lentRecord', 'borrowedLoan'].map(
          (name) => [name, list(name)],
        ),
      ),
    };
    return new NetWorthService(prisma).getSummary('u1');
  };
  const salaryRecord = [{ receivedAmount: 10000 }];

  it.each([
    ['saving', { savingsGoal: [{ currentAmount: 1000 }] }, 9000],
    ['lending', { lentRecord: [{ remainingBalance: 1000 }] }, 9000],
    ['investing', { investment: [{ investedAmount: 1000, currentValue: 1000 }] }, 9000],
    ['borrowing', { borrowedLoan: [{ outstandingBalance: 1000 }] }, 11000],
  ])('%s moves money without changing the net worth', async (_name, rows, cashBalance) => {
    expect(await summary({ salaryRecord, ...rows })).toMatchObject({ netWorth: 10000, cashBalance });
  });

  it('counts spending, investment gains and the starting balance', async () => {
    const rows = { salaryRecord, expense: [{ amount: 400 }], investment: [{ investedAmount: 1000, currentValue: 1500 }] };
    expect(await summary(rows, 2000)).toMatchObject({ netWorth: 12100, cashBalance: 10600 });
  });
});

describe('Short codes', () => {
  it('match however they are retyped, and avoid look-alike characters', () => {
    const code = newShortCode(10);
    expect(code).toMatch(/^[2-9A-HJKMNP-TV-Z]{10}$/);
    expect(hashShortCode(` ${code.toLowerCase().slice(0, 5)}-${code.slice(5)} `)).toBe(hashShortCode(code));
  });
});
