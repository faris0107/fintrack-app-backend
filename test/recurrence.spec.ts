import { RecurringService } from '../src/modules/recurring/recurring.service';
import { SalaryService } from '../src/modules/salary/salary.service';
import { PrismaService } from '../src/prisma/prisma.service';

const day = (value: string) => new Date(`${value}T12:00:00.000Z`);

/** Accepts every call; individual tests replace the methods whose results matter. */
const mockPrisma = () => {
  const model = () => ({
    findFirst: jest.fn().mockResolvedValue(null),
    findUnique: jest.fn().mockResolvedValue(null),
    findMany: jest.fn().mockResolvedValue([]),
    create: jest.fn(async ({ data }: any) => ({ id: 'new', ...data })),
    update: jest.fn(async ({ data }: any) => ({ id: 'updated', ...data })),
    updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
  });
  const models: Record<string, any> = {};
  const prisma: any = new Proxy(models, {
    get: (target, name: string) => {
      if (name === '$transaction') {
        return (arg: any) => (typeof arg === 'function' ? arg(prisma) : Promise.all(arg));
      }
      return (target[name] ??= model());
    },
  });
  return prisma;
};

describe('recurring expenses', () => {
  const rent = {
    id: 'rent',
    userId: 'u1',
    title: 'Rent',
    amount: 1000,
    categoryId: 'c1',
    frequency: 'MONTHLY',
    status: 'ACTIVE',
    startDate: day('2027-01-31'),
    nextDueDate: day('2027-01-31'),
    endDate: null as Date | null,
    deletedAt: null,
    subscription: null,
  };

  const setup = (overrides: Partial<typeof rent> = {}) => {
    const prisma = mockPrisma();
    const row: any = { ...rent, ...overrides };
    prisma.recurringExpense.findFirst.mockResolvedValue(row);
    prisma.recurringExpense.findUnique.mockImplementation(async () => ({ ...row }));
    prisma.recurringExpense.update.mockImplementation(async ({ data }: any) => Object.assign(row, data));
    prisma.recurringExpenseOccurrence.findFirst.mockResolvedValueOnce({
      id: 'occ',
      userId: 'u1',
      recurringExpenseId: 'rent',
      scheduledAmount: 1000,
      paidAmount: 0,
      dueDate: day('2027-01-31'),
      status: 'SCHEDULED',
      recurringExpense: row,
    });
    return { prisma, service: new RecurringService(prisma as PrismaService) };
  };
  const pay = (service: RecurringService, amount: number) =>
    service.payOccurrence('u1', 'occ', { paidAmount: amount, paidDate: '2027-01-31T12:00:00.000Z' });

  it('adds the next payment, keeping month-end days, once one is fully paid', async () => {
    const { prisma, service } = setup();
    await pay(service, 1000);
    expect(prisma.recurringExpenseOccurrence.create).toHaveBeenCalledTimes(1);
    expect(prisma.recurringExpenseOccurrence.create.mock.calls[0][0].data).toMatchObject({
      dueDate: day('2027-02-28'),
      status: 'SCHEDULED',
    });
    expect(prisma.financialCalendarEvent.create).toHaveBeenCalledTimes(1);
  });

  it('links only the first part payment, and refuses one that raced with another', async () => {
    const { prisma, service } = setup();
    prisma.expense.findUnique.mockResolvedValue({ id: 'first' });
    await pay(service, 1000);
    expect(prisma.expense.create.mock.calls[0][0].data.recurringOccurrenceId).toBeNull();

    const raced = setup();
    raced.prisma.recurringExpenseOccurrence.updateMany.mockResolvedValue({ count: 0 });
    await expect(pay(raced.service, 1000)).rejects.toThrow('just updated');
    expect(raced.prisma.expense.create).not.toHaveBeenCalled();
  });

  it('adds nothing after a part payment or past the end date', async () => {
    const partial = setup();
    await pay(partial.service, 400);
    expect(partial.prisma.recurringExpenseOccurrence.create).not.toHaveBeenCalled();

    const ended = setup({ endDate: day('2027-02-01') });
    await pay(ended.service, 1000);
    expect(ended.prisma.recurringExpenseOccurrence.create).not.toHaveBeenCalled();
  });
});

describe('monthly salary', () => {
  const salary = {
    id: 's1',
    userId: 'u1',
    title: 'Salary',
    expectedAmount: 5000,
    expectedDate: day('2027-01-31'),
    recurringDay: 31,
    isRecurring: true,
    status: 'PENDING',
  };
  const confirm = async (row: any, planned: any = null) => {
    const prisma = mockPrisma();
    prisma.salaryRecord.findFirst.mockResolvedValueOnce(row).mockResolvedValueOnce(planned);
    await new SalaryService(prisma as PrismaService).confirmReceived('u1', 's1', {
      receivedAmount: 5000,
      receivedDate: '2027-01-31T12:00:00.000Z',
    });
    return prisma.salaryRecord.create;
  };

  it('adds next month once received', async () => {
    const create = await confirm(salary);
    expect(create).toHaveBeenCalledTimes(1);
    expect(create.mock.calls[0][0].data).toMatchObject({ expectedDate: day('2027-02-28'), status: 'PENDING' });
  });

  it('adds nothing when it does not repeat or next month already exists', async () => {
    expect(await confirm({ ...salary, isRecurring: false })).not.toHaveBeenCalled();
    expect(await confirm(salary, { id: 's2' })).not.toHaveBeenCalled();
  });
});
