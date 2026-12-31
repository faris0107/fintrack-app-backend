import { Body, Controller, Delete, Get, Injectable, Module, Post, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { PrismaService } from '../../prisma/prisma.service';
import { UpdateUserSettingsDto } from './dto/user-settings.dto';

@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService) {}

  async getProfile(userId: string) {
    return this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        username: true,
        fullName: true,
        role: true,
        lastLoginAt: true,
        createdAt: true,
        settings: true,
      },
    });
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

  async deleteAccount(userId: string) {
    await this.prisma.$transaction(async (tx) => {
      await tx.refreshToken.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await tx.userDevice.updateMany({ where: { userId }, data: { fcmToken: null } });
      await tx.user.update({
        where: { id: userId },
        data: { isActive: false, deletedAt: new Date() },
      });
    });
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
  @ApiOperation({ summary: 'Soft-delete user account and revoke all sessions' })
  deleteAccount(@CurrentUser('userId') userId: string) {
    return this.usersService.deleteAccount(userId);
  }
}

@Module({
  controllers: [UsersController],
  providers: [UsersService],
})
export class UsersModule {}
