import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Injectable,
  Module,
  Post,
  Put,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { PrismaService } from '../../prisma/prisma.service';
import { AuthModule } from '../auth/auth.module';
import { AuthService } from '../auth/auth.service';
import { MailService } from '../auth/mail.service';
import { BackupsModule, BackupsService } from '../backups/backups.module';
import { DeleteAccountDto, UpdateUserSettingsDto } from './dto/user-settings.dto';

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly authService: AuthService,
    private readonly mailService: MailService,
    private readonly backupsService: BackupsService,
  ) {}

  async getProfile(userId: string) {
    const profile = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        username: true,
        fullName: true,
        role: true,
        lastLoginAt: true,
        createdAt: true,
        emailVerifiedAt: true,
        settings: true,
      },
    });
    // Confirming needs a code by email, so the app only offers it when the server can send one
    return profile && { ...profile, canVerifyEmail: this.mailService.isConfigured() };
  }

  async updateSettings(userId: string, data: UpdateUserSettingsDto) {
    return this.prisma.userSetting.update({
      where: { userId },
      data,
    });
  }

  async registerDevice(
    userId: string,
    body: { deviceId: string; deviceName?: string; platform: string; fcmToken?: string; isRooted?: boolean },
  ) {
    if (body.fcmToken) {
      // A push token identifies one physical device, which now belongs to this account only
      await this.prisma.userDevice.updateMany({
        where: { fcmToken: body.fcmToken, userId: { not: userId } },
        data: { fcmToken: null },
      });
    }
    return this.prisma.userDevice.upsert({
      where: { userId_deviceId: { userId, deviceId: body.deviceId } },
      create: {
        userId,
        deviceId: body.deviceId,
        deviceName: body.deviceName ?? null,
        platform: body.platform,
        fcmToken: body.fcmToken ?? null,
        isRooted: Boolean(body.isRooted),
      },
      update: {
        deviceName: body.deviceName ?? undefined,
        fcmToken: body.fcmToken ?? undefined,
        isRooted: body.isRooted !== undefined ? Boolean(body.isRooted) : undefined,
        lastSeenAt: new Date(),
      },
    });
  }

  /** Permanently deletes the account and everything stored for it. */
  async deleteAccount(userId: string, password: string) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (!(await this.authService.verifyPassword(user.passwordHash, password))) {
      throw new BadRequestException('Password is incorrect');
    }

    await this.prisma.$transaction(
      async (tx) => {
        const mine = { where: { userId } };
        await tx.sharedLedger.updateMany({ where: { memberUserId: userId }, data: { status: 'REVOKED' } });
        await tx.auditLog.deleteMany(mine);
        // These block the deletion of the categories and loans they point to
        await tx.expense.deleteMany(mine);
        await tx.categoryBudget.deleteMany(mine);
        await tx.recurringExpense.deleteMany(mine);
        await tx.borrowedRepayment.deleteMany(mine);
        await tx.lentCollection.deleteMany(mine);
        // Everything else goes with the user
        await tx.user.delete({ where: { id: userId } });
      },
      { timeout: 60000 },
    );
    await this.backupsService.deleteStoredFiles(userId);
    return { success: true };
  }
}

@ApiTags('Users & Settings')
@ApiBearerAuth()
@Controller('users')
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Get('me')
  @ApiOperation({ summary: 'Get authenticated user profile and settings' })
  getProfile(@CurrentUser('userId') userId: string) {
    return this.usersService.getProfile(userId);
  }

  @Put('settings')
  @ApiOperation({ summary: 'Update currency, timezone, theme, biometric, and privacy settings' })
  updateSettings(@CurrentUser('userId') userId: string, @Body() body: UpdateUserSettingsDto) {
    return this.usersService.updateSettings(userId, body);
  }

  @Post('devices')
  @ApiOperation({ summary: 'Register device FCM token and security status' })
  registerDevice(
    @CurrentUser('userId') userId: string,
    @Body() body: { deviceId: string; deviceName?: string; platform: string; fcmToken?: string; isRooted?: boolean },
  ) {
    return this.usersService.registerDevice(userId, body);
  }

  @Delete('me')
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @ApiOperation({ summary: 'Permanently delete the account and all its data; needs the password' })
  deleteAccount(@CurrentUser('userId') userId: string, @Body() body: DeleteAccountDto) {
    return this.usersService.deleteAccount(userId, body.password);
  }
}

@Module({
  imports: [AuthModule, BackupsModule],
  controllers: [UsersController],
  providers: [UsersService],
})
export class UsersModule {}
