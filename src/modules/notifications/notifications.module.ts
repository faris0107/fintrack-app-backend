import { Body, Controller, Injectable, Logger, Module, OnModuleInit, Post } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ReminderStatus } from '@prisma/client';
import * as admin from 'firebase-admin';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { PrismaService } from '../../prisma/prisma.service';

export interface PushPayload {
  title: string;
  body: string;
  maskedBody?: string;
  data?: Record<string, string>;
  reminderId?: string;
}

@Injectable()
export class NotificationsService implements OnModuleInit {
  private readonly logger = new Logger(NotificationsService.name);
  private fcmEnabled = false;

  constructor(private readonly prisma: PrismaService) {}

  onModuleInit(): void {
    const projectId = process.env.FCM_PROJECT_ID;
    const clientEmail = process.env.FCM_CLIENT_EMAIL;
    const privateKey = process.env.FCM_PRIVATE_KEY?.replace(/\\n/g, '\n');

    if (projectId && clientEmail && privateKey) {
      if (admin.apps.length === 0) {
        admin.initializeApp({
          credential: admin.credential.cert({ projectId, clientEmail, privateKey }),
        });
      }
      this.fcmEnabled = true;
      this.logger.log('Firebase Cloud Messaging (FCM) initialized.');
    } else {
      this.logger.warn(
        'FCM credentials not configured (FCM_PROJECT_ID / FCM_CLIENT_EMAIL / FCM_PRIVATE_KEY). Push dispatch is in dry-run log mode.',
      );
    }
  }

  async sendPushToUser(userId: string, payload: PushPayload) {
    const [devices, settings] = await Promise.all([
      this.prisma.userDevice.findMany({
        where: { userId, fcmToken: { not: null } },
        select: { id: true, fcmToken: true },
      }),
      this.prisma.userSetting.findUnique({
        where: { userId },
        select: { hideNotificationPreviews: true },
      }),
    ]);

    const tokens = devices.map((d) => d.fcmToken).filter((t): t is string => Boolean(t));
    const effectiveBody =
      settings?.hideNotificationPreviews !== false
        ? payload.maskedBody ?? 'You have a new financial reminder. Open FinTrack to view details.'
        : payload.body;

    if (tokens.length === 0) {
      return { sent: 0, reason: 'No registered FCM device tokens for user' };
    }

    if (!this.fcmEnabled) {
      await this.prisma.notificationLog.create({
        data: {
          userId,
          reminderId: payload.reminderId ?? null,
          channel: 'FCM',
          title: payload.title,
          body: effectiveBody,
          status: 'DRY_RUN',
        },
      });
      return { sent: 0, dryRun: true, tokenCount: tokens.length };
    }

    const response = await admin.messaging().sendEachForMulticast({
      tokens,
      notification: {
        title: payload.title,
        body: effectiveBody,
      },
      data: payload.data ?? {},
      android: {
        priority: 'high',
      },
      apns: {
        payload: {
          aps: { sound: 'default' },
        },
      },
    });

    // Clean up unregistered/invalid FCM tokens
    const invalidTokens: string[] = [];
    response.responses.forEach((resp, idx) => {
      if (!resp.success) {
        const code = resp.error?.code;
        if (
          code === 'messaging/registration-token-not-registered' ||
          code === 'messaging/invalid-registration-token'
        ) {
          invalidTokens.push(tokens[idx]);
        }
      }
    });

    if (invalidTokens.length > 0) {
      await this.prisma.userDevice.updateMany({
        where: { userId, fcmToken: { in: invalidTokens } },
        data: { fcmToken: null },
      });
    }

    await this.prisma.notificationLog.create({
      data: {
        userId,
        reminderId: payload.reminderId ?? null,
        channel: 'FCM',
        title: payload.title,
        body: effectiveBody,
        status: response.successCount > 0 ? 'SENT' : 'FAILED',
      },
    });

    return {
      sent: response.successCount,
      failed: response.failureCount,
    };
  }

  @Cron(CronExpression.EVERY_MINUTE)
  async dispatchDueReminders(): Promise<void> {
    if (process.env.NODE_ENV === 'test') return;

    const dueReminders = await this.prisma.reminder.findMany({
      where: {
        deletedAt: null,
        status: ReminderStatus.PENDING,
        scheduledAt: { lte: new Date() },
      },
      take: 50,
    });

    for (const reminder of dueReminders) {
      await this.sendPushToUser(reminder.userId, {
        title: reminder.title,
        body: reminder.description || reminder.title,
        reminderId: reminder.id,
        data: {
          reminderId: reminder.id,
          reminderType: reminder.reminderType,
          entityType: reminder.entityType ?? '',
          entityId: reminder.entityId ?? '',
        },
      });

      await this.prisma.reminder.update({
        where: { id: reminder.id },
        data: { status: ReminderStatus.SENT },
      });
    }
  }
}

@ApiTags('Notifications (FCM)')
@ApiBearerAuth()
@Controller('notifications')
export class NotificationsController {
  constructor(private readonly notificationsService: NotificationsService) {}

  @Post('test-push')
  @ApiOperation({ summary: 'Send a test Firebase Cloud Messaging push notification to your devices' })
  sendTestPush(
    @CurrentUser('userId') userId: string,
    @Body('title') title = 'FinTrack Test Notification',
    @Body('body') body = 'Firebase push notifications are working!',
  ) {
    return this.notificationsService.sendPushToUser(userId, {
      title,
      body,
      maskedBody: body,
    });
  }
}

@Module({
  controllers: [NotificationsController],
  providers: [NotificationsService],
  exports: [NotificationsService],
})
export class NotificationsModule {}
