import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService, JwtSignOptions } from '@nestjs/jwt';
import { Prisma } from '@prisma/client';
import * as argon2 from 'argon2';
import { createHash, randomBytes } from 'crypto';
import { v4 as uuidv4 } from 'uuid';
import { hashShortCode, newShortCode } from '../../common/short-code';
import { PrismaService } from '../../prisma/prisma.service';
import {
  ChangePasswordDto,
  ForgotPasswordDto,
  LoginDto,
  LogoutDto,
  RefreshTokenDto,
  RegisterDto,
  ResetPasswordDto,
} from './dto/auth.dto';
import { MailService } from './mail.service';

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
  expiresIn: string;
}

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    private readonly mailService: MailService,
  ) {}

  private hashToken(rawToken: string): string {
    return createHash('sha256').update(rawToken).digest('hex');
  }

  async hashPassword(password: string): Promise<string> {
    return argon2.hash(password, {
      type: argon2.argon2id,
      memoryCost: 65536,
      timeCost: 3,
      parallelism: 1,
    });
  }

  async verifyPassword(hash: string, password: string): Promise<boolean> {
    return argon2.verify(hash, password);
  }

  private async generateTokens(
    user: { id: string; email: string; username: string; role: string },
    familyId: string,
    deviceId?: string,
  ): Promise<AuthTokens> {
    const accessExpiresIn = this.configService.get<string>('JWT_ACCESS_EXPIRES_IN') || '15m';
    const accessToken = await this.jwtService.signAsync(
      {
        sub: user.id,
        email: user.email,
        username: user.username,
        role: user.role,
      },
      {
        secret:
          this.configService.get<string>('JWT_ACCESS_SECRET') || 'dev_access_secret_change_me',
        expiresIn: accessExpiresIn as JwtSignOptions['expiresIn'],
      },
    );

    const rawRefresh = `${uuidv4()}.${randomBytes(48).toString('hex')}`;
    const tokenHash = this.hashToken(rawRefresh);
    const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);

    await this.prisma.refreshToken.create({
      data: {
        userId: user.id,
        tokenHash,
        familyId,
        deviceId: deviceId ?? null,
        expiresAt,
      },
    });

    return {
      accessToken,
      refreshToken: rawRefresh,
      expiresIn: accessExpiresIn,
    };
  }

  async register(dto: RegisterDto, ipAddress?: string, userAgent?: string) {
    const emailNormalized = dto.email.trim().toLowerCase();
    const usernameNormalized = dto.username.trim().toLowerCase();

    const existing = await this.prisma.user.findFirst({
      where: {
        OR: [{ email: emailNormalized }, { username: usernameNormalized }],
      },
    });

    if (existing) {
      throw new ConflictException('Email or username is already registered');
    }

    const passwordHash = await this.hashPassword(dto.password);

    const user = await this.prisma.$transaction(async (tx) => {
      const created = await tx.user.create({
        data: {
          email: emailNormalized,
          username: usernameNormalized,
          passwordHash,
          fullName: dto.fullName.trim(),
        },
      });

      await tx.userSetting.create({
        data: {
          userId: created.id,
          timezone: dto.timezone ?? 'Asia/Kolkata',
          currencyCode: dto.currencyCode ?? 'INR',
          currencySymbol: dto.currencySymbol ?? '₹',
        },
      });

      await tx.notificationPreference.create({
        data: {
          userId: created.id,
          enabledOffsetsJson: {
            '7': true,
            '3': true,
            '2': true,
            '1': true,
            '0': true,
            overdue: true,
          },
        },
      });

      await tx.backupConfiguration.create({
        data: { userId: created.id },
      });

      await tx.auditLog.create({
        data: {
          userId: created.id,
          action: 'USER_REGISTERED',
          resource: 'users',
          resourceId: created.id,
          ipAddress,
          userAgent,
        },
      });

      return created;
    }).catch((err: unknown) => {
      // Someone else took the email or username since the check above
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw new ConflictException('Email or username is already registered');
      }
      throw err;
    });

    if (this.mailService.isConfigured()) {
      // Not awaited: signing up must not depend on the mail server
      void this.newEmailCode(user.id)
        .then((code) => this.mailService.sendEmailVerificationCode(user.email, code))
        .catch((err: Error) => this.logger.error(`Email confirmation failed: ${err.message}`));
    }

    const tokens = await this.generateTokens(user, uuidv4());

    return {
      user: {
        id: user.id,
        email: user.email,
        username: user.username,
        fullName: user.fullName,
        role: user.role,
      },
      ...tokens,
    };
  }

  async login(dto: LoginDto, ipAddress?: string, userAgent?: string) {
    const identifier = dto.identifier.trim().toLowerCase();
    const user = await this.prisma.user.findFirst({
      where: {
        OR: [{ email: identifier }, { username: identifier }],
        deletedAt: null,
      },
    });

    if (!user || !user.isActive) {
      throw new UnauthorizedException('Invalid credentials');
    }

    const valid = await this.verifyPassword(user.passwordHash, dto.password);
    if (!valid) {
      await this.prisma.auditLog.create({
        data: {
          userId: user.id,
          action: 'LOGIN_FAILED',
          resource: 'auth',
          ipAddress,
          userAgent,
        },
      });
      throw new UnauthorizedException('Invalid credentials');
    }

    await this.prisma.user.update({
      where: { id: user.id },
      data: { lastLoginAt: new Date() },
    });

    if (dto.deviceId) {
      await this.prisma.userDevice.upsert({
        where: { userId_deviceId: { userId: user.id, deviceId: dto.deviceId } },
        create: {
          userId: user.id,
          deviceId: dto.deviceId,
          deviceName: dto.deviceName ?? null,
          platform: dto.platform ?? 'unknown',
        },
        update: {
          deviceName: dto.deviceName ?? undefined,
          lastSeenAt: new Date(),
        },
      });
    }

    await this.prisma.auditLog.create({
      data: {
        userId: user.id,
        action: 'LOGIN_SUCCESS',
        resource: 'auth',
        ipAddress,
        userAgent,
      },
    });

    const tokens = await this.generateTokens(user, uuidv4(), dto.deviceId);
    return {
      user: {
        id: user.id,
        email: user.email,
        username: user.username,
        fullName: user.fullName,
        role: user.role,
      },
      ...tokens,
    };
  }

  async refresh(dto: RefreshTokenDto, ipAddress?: string, userAgent?: string) {
    const tokenHash = this.hashToken(dto.refreshToken);
    const existing = await this.prisma.refreshToken.findFirst({
      where: { tokenHash },
      include: { user: true },
    });

    if (!existing) {
      throw new UnauthorizedException('Invalid refresh token');
    }

    // Reuse detection: if a previously rotated/revoked token is replayed, revoke entire family
    if (existing.revokedAt) {
      await this.prisma.refreshToken.updateMany({
        where: { familyId: existing.familyId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await this.prisma.auditLog.create({
        data: {
          userId: existing.userId,
          action: 'REFRESH_TOKEN_REUSE_DETECTED',
          resource: 'refresh_tokens',
          resourceId: existing.familyId,
          ipAddress,
          userAgent,
        },
      });
      throw new UnauthorizedException('Refresh token reuse detected. Session revoked.');
    }

    if (existing.expiresAt < new Date() || !existing.user.isActive || existing.user.deletedAt) {
      throw new UnauthorizedException('Refresh token expired or user inactive');
    }

    const tokens = await this.generateTokens(existing.user, existing.familyId, dto.deviceId);
    const newHash = this.hashToken(tokens.refreshToken);
    const newRecord = await this.prisma.refreshToken.findFirst({
      where: { tokenHash: newHash },
      select: { id: true },
    });

    await this.prisma.refreshToken.update({
      where: { id: existing.id },
      data: {
        revokedAt: new Date(),
        replacedBy: newRecord?.id ?? null,
      },
    });

    return tokens;
  }

  async logout(userId: string, dto: LogoutDto, ipAddress?: string, userAgent?: string) {
    if (dto.allDevices) {
      await this.prisma.refreshToken.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    } else if (dto.refreshToken) {
      const tokenHash = this.hashToken(dto.refreshToken);
      await this.prisma.refreshToken.updateMany({
        where: { userId, tokenHash, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }

    // Signed-out devices must not keep receiving this account's notifications
    if (dto.allDevices || dto.fcmToken) {
      await this.prisma.userDevice.updateMany({
        where: dto.allDevices ? { userId } : { userId, fcmToken: dto.fcmToken },
        data: { fcmToken: null },
      });
    }

    await this.prisma.auditLog.create({
      data: {
        userId,
        action: dto.allDevices ? 'LOGOUT_ALL_DEVICES' : 'LOGOUT',
        resource: 'auth',
        ipAddress,
        userAgent,
      },
    });

    return { success: true };
  }

  async sendEmailVerification(userId: string) {
    if (!this.mailService.isConfigured()) {
      throw new ServiceUnavailableException('Email confirmation is not available right now.');
    }
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (user.emailVerifiedAt) return { success: true, alreadyVerified: true };
    try {
      await this.mailService.sendEmailVerificationCode(user.email, await this.newEmailCode(userId));
    } catch (err) {
      this.logger.error(`Email confirmation failed: ${(err as Error).message}`);
      throw new ServiceUnavailableException('The email could not be sent. Please try again later.');
    }
    return { success: true };
  }

  private async newEmailCode(userId: string): Promise<string> {
    const code = newShortCode(8);
    await this.prisma.user.update({
      where: { id: userId },
      data: {
        emailVerifyToken: hashShortCode(code),
        emailVerifyExpiry: new Date(Date.now() + 30 * 60 * 1000),
      },
    });
    return code;
  }

  async verifyEmail(userId: string, code: string) {
    const { count } = await this.prisma.user.updateMany({
      where: {
        id: userId,
        emailVerifyToken: hashShortCode(code),
        emailVerifyExpiry: { gt: new Date() },
      },
      data: { emailVerifiedAt: new Date(), emailVerifyToken: null, emailVerifyExpiry: null },
    });
    if (count === 0) throw new BadRequestException('This code is wrong or has expired');
    return { success: true };
  }

  async changePassword(userId: string, dto: ChangePasswordDto) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) {
      throw new UnauthorizedException('User not found');
    }

    const valid = await this.verifyPassword(user.passwordHash, dto.currentPassword);
    if (!valid) {
      throw new BadRequestException('Current password is incorrect');
    }

    const newHash = await this.hashPassword(dto.newPassword);
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: userId },
        data: { passwordHash: newHash },
      });
      await tx.refreshToken.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await tx.auditLog.create({
        data: {
          userId,
          action: 'PASSWORD_CHANGED',
          resource: 'users',
          resourceId: userId,
        },
      });
    });

    return { success: true, message: 'Password updated. Please sign in again.' };
  }

  async forgotPassword(dto: ForgotPasswordDto) {
    // Checked before the account lookup so the response never reveals whether an email is registered
    if (!this.mailService.isConfigured()) {
      throw new ServiceUnavailableException('Password reset by email is not available right now.');
    }
    const email = dto.email.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({ where: { email } });
    if (user && user.isActive && !user.deletedAt) {
      const rawToken = randomBytes(32).toString('hex');
      const tokenHash = this.hashToken(rawToken);
      const expiry = new Date(Date.now() + 15 * 60 * 1000);
      await this.prisma.user.update({
        where: { id: user.id },
        data: {
          passwordResetToken: tokenHash,
          passwordResetExpiry: expiry,
        },
      });
      // Not awaited: a slower response would reveal that the account exists
      void this.mailService
        .sendPasswordResetCode(user.email, rawToken)
        .catch((err: Error) => this.logger.error(`Password reset email failed: ${err.message}`));
    }
    return {
      success: true,
      message: 'If an account exists for that email, a password reset code has been sent.',
    };
  }

  async resetPassword(dto: ResetPasswordDto) {
    const tokenHash = this.hashToken(dto.token);
    const user = await this.prisma.user.findFirst({
      where: {
        passwordResetToken: tokenHash,
        passwordResetExpiry: { gt: new Date() },
        deletedAt: null,
      },
    });

    if (!user) {
      throw new BadRequestException('Invalid or expired password reset token');
    }

    const newHash = await this.hashPassword(dto.newPassword);
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: user.id },
        data: {
          passwordHash: newHash,
          passwordResetToken: null,
          passwordResetExpiry: null,
          // The code was sent to this address, so it belongs to the user
          emailVerifiedAt: user.emailVerifiedAt ?? new Date(),
        },
      });
      await tx.refreshToken.updateMany({
        where: { userId: user.id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await tx.auditLog.create({
        data: {
          userId: user.id,
          action: 'PASSWORD_RESET',
          resource: 'users',
          resourceId: user.id,
        },
      });
    });

    return { success: true };
  }

  async listActiveSessions(userId: string) {
    return this.prisma.refreshToken.findMany({
      where: {
        userId,
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
      select: {
        id: true,
        familyId: true,
        deviceId: true,
        createdAt: true,
        expiresAt: true,
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async revokeSession(userId: string, familyId: string) {
    await this.prisma.refreshToken.updateMany({
      where: { userId, familyId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    return { success: true };
  }
}
