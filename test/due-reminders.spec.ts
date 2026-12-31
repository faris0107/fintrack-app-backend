import { ReminderStatus, ReminderType } from '@prisma/client';
import { addMonthsUtc, zonedHourToUtc } from '../src/common/dates';
import { DueItem, remindersDueNow } from '../src/modules/notifications/due-reminders';
import { NotificationsService } from '../src/modules/notifications/notifications.module';

const item: DueItem = {
  userId: 'u1',
  timeZone: 'Asia/Kolkata',
  reminderType: ReminderType.RECURRING_EXPENSE,
  entityType: 'RECURRING_OCCURRENCE',
  entityId: 'o1',
  title: 'Rent',
  amount: 'Amount: ₹15000.00',
  dueDate: new Date('2027-01-10T12:00:00Z'),
  createdAt: new Date('2026-12-01T00:00:00Z'),
};
// 09:00 in India is 03:30 UTC
const at = (day: string, time = '03:30') => new Date(`${day}T${time}:00Z`);
const offsets = (now: Date, over: Partial<DueItem> = {}) =>
  remindersDueNow({ ...item, ...over }, now).map((r) => r.offsetDays);

describe('due-date reminders', () => {
  it.each([
    ['2027-01-03', 7],
    ['2027-01-07', 3],
    ['2027-01-08', 2],
    ['2027-01-09', 1],
    ['2027-01-10', 0],
    ['2027-01-11', -1],
  ])('on %s sends the %i-day reminder', (day, offset) => {
    expect(offsets(at(day))).toEqual([offset]);
  });

  it('waits for 9 AM local time and stays quiet on other days', () => {
    expect(offsets(at('2027-01-09', '03:29'))).toEqual([]);
    expect(offsets(at('2027-01-05'))).toEqual([]);
    expect(offsets(at('2027-01-09', '03:30'), { timeZone: 'America/New_York' })).toEqual([]);
  });

  it('respects switched-off reminders and ignores slots before the item existed', () => {
    expect(offsets(at('2027-01-09'), { enabledOffsets: { '1': false } })).toEqual([]);
    expect(offsets(at('2027-01-09', '08:00'), { createdAt: at('2027-01-09', '07:00') })).toEqual([]);
  });

  it('gives a repeat run the same id, and a moved due date a new one', () => {
    const id = (due: string, now: Date) => remindersDueNow({ ...item, dueDate: new Date(due) }, now)[0].id;
    const first = id('2027-01-10T12:00:00Z', at('2027-01-09'));
    expect(id('2027-01-10T12:00:00Z', at('2027-01-09', '05:00'))).toBe(first);
    expect(id('2027-01-11T12:00:00Z', at('2027-01-10'))).not.toBe(first);
    expect(first).toMatch(/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);
  });
});

describe('dates', () => {
  it('keeps month-end days without drifting', () => {
    const feb = addMonthsUtc(new Date('2027-01-31T12:00:00Z'), 1, 31);
    expect(feb.toISOString()).toBe('2027-02-28T12:00:00.000Z');
    expect(addMonthsUtc(feb, 1, 31).toISOString()).toBe('2027-03-31T12:00:00.000Z');
  });

  it('handles daylight saving', () => {
    expect(zonedHourToUtc(new Date('2027-01-15'), 9, 'America/New_York').toISOString()).toBe('2027-01-15T14:00:00.000Z');
    expect(zonedHourToUtc(new Date('2027-07-15'), 9, 'America/New_York').toISOString()).toBe('2027-07-15T13:00:00.000Z');
  });
});

describe('sending reminders', () => {
  const reminder = { id: 'r1', userId: 'u1', title: 't', status: ReminderStatus.SNOOZED, scheduledAt: new Date(0) };
  const setup = (claimed: number) => {
    const prisma: any = {
      reminder: {
        findMany: jest.fn().mockResolvedValue([reminder]),
        updateMany: jest.fn().mockResolvedValue({ count: claimed }),
      },
    };
    const service = new NotificationsService(prisma);
    const push = jest.spyOn(service, 'sendPushToUser').mockResolvedValue({ sent: 1, failed: 0 });
    return { prisma, service, push };
  };

  it('includes snoozed reminders', async () => {
    const { prisma, service, push } = setup(1);
    await service.sendDueReminders();
    expect(prisma.reminder.findMany.mock.calls[0][0].where.status.in).toContain(ReminderStatus.SNOOZED);
    expect(push).toHaveBeenCalledTimes(1);
  });

  it('does not send one that another server already claimed', async () => {
    const { service, push } = setup(0);
    await service.sendDueReminders();
    expect(push).not.toHaveBeenCalled();
  });

  it('puts a failed reminder back for the next run', async () => {
    const { prisma, service, push } = setup(1);
    push.mockRejectedValueOnce(new Error('network'));
    (service as any).logger.error = jest.fn();
    await service.sendDueReminders();
    expect(prisma.reminder.updateMany).toHaveBeenLastCalledWith({
      where: { id: 'r1', status: ReminderStatus.SENT },
      data: { status: ReminderStatus.SNOOZED },
    });
  });
});
