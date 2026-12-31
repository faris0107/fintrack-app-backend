import { ReminderType } from '@prisma/client';
import { createHash } from 'crypto';
import { zonedHourToUtc } from '../../common/dates';

export interface DueItem {
  userId: string;
  timeZone: string;
  enabledOffsets?: Record<string, boolean> | null;
  reminderType: ReminderType;
  entityType: string;
  entityId: string;
  title: string;
  amount: string;
  dueDate: Date;
  createdAt: Date;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const REMINDER_HOUR = 9;
/** How late a reminder may still go out, for example after the server was down. */
const CATCH_UP_MS = 12 * 60 * 60 * 1000;

/** Days before the due date; -1 is the day after it. */
const OFFSETS: Array<{ days: number; setting: string; label: string }> = [
  { days: 7, setting: '7', label: 'due in 7 days' },
  { days: 3, setting: '3', label: 'due in 3 days' },
  { days: 2, setting: '2', label: 'due in 2 days' },
  { days: 1, setting: '1', label: 'due tomorrow' },
  { days: 0, setting: '0', label: 'due today' },
  { days: -1, setting: 'overdue', label: 'overdue' },
];

/** The same item, offset and due day always give the same id, so a reminder is stored only once. */
function reminderId(item: DueItem, days: number, dueDay: string): string {
  const hex = createHash('sha256').update(`${item.entityType}|${item.entityId}|${days}|${dueDay}`).digest('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

/** Reminders for this item whose 9 AM slot, in the user's timezone, has just arrived. */
export function remindersDueNow(item: DueItem, now: Date) {
  return OFFSETS.flatMap(({ days, setting, label }) => {
    if (item.enabledOffsets && item.enabledOffsets[setting] === false) return [];
    const day = new Date(item.dueDate.getTime() - days * DAY_MS);
    const scheduledAt = zonedHourToUtc(day, REMINDER_HOUR, item.timeZone);
    const age = now.getTime() - scheduledAt.getTime();
    // Items added after today's slot would otherwise trigger a reminder the moment they are saved
    if (age < 0 || age > CATCH_UP_MS || scheduledAt < item.createdAt) return [];
    return [
      {
        id: reminderId(item, days, item.dueDate.toISOString().slice(0, 10)),
        userId: item.userId,
        reminderType: days < 0 ? ReminderType.OVERDUE : item.reminderType,
        entityType: item.entityType,
        entityId: item.entityId,
        title: `${item.title} - ${label}`.slice(0, 160),
        description: item.amount,
        scheduledAt,
        offsetDays: days,
      },
    ];
  });
}
