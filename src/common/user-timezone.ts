import { PrismaService } from '../prisma/prisma.service';
import { DEFAULT_TIME_ZONE } from './dates';

/** The user's saved timezone, or the default when none (or an invalid one) is stored. */
export async function userTimeZone(prisma: PrismaService, userId: string): Promise<string> {
  const settings = await prisma.userSetting.findUnique({ where: { userId }, select: { timezone: true } });
  try {
    if (settings?.timezone) {
      new Intl.DateTimeFormat('en-US', { timeZone: settings.timezone });
      return settings.timezone;
    }
  } catch {
    // saved before settings were validated
  }
  return DEFAULT_TIME_ZONE;
}
