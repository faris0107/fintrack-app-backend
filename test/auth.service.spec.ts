import { Prisma } from '@prisma/client';
import { ConflictException, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { createHash } from 'crypto';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { AuthService } from '../src/modules/auth/auth.service';
import { PrismaService } from '../src/prisma/prisma.service';

describe('AuthService', () => {
  let service: AuthService;
  let prisma: any;
  let jwtService: JwtService;
  let configService: ConfigService;
  let mail: { isConfigured: jest.Mock; sendPasswordResetCode: jest.Mock; sendEmailVerificationCode: jest.Mock };

  beforeEach(() => {
    prisma = {
      user: {
        findFirst: jest.fn(),
        findUnique: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
      },
      userSetting: { create: jest.fn() },
      notificationPreference: { create: jest.fn() },
      backupConfiguration: { create: jest.fn() },
      userDevice: { upsert: jest.fn(), updateMany: jest.fn() },
      refreshToken: {
        create: jest.fn(),
        findFirst: jest.fn(),
        update: jest.fn(),
        updateMany: jest.fn(),
        findMany: jest.fn(),
      },
      auditLog: { create: jest.fn() },
      $transaction: jest.fn(async (cb: (tx: any) => Promise<any>) => cb(prisma)),
    };

    jwtService = new JwtService({ secret: 'test-secret' });
    configService = {
      get: jest.fn((key: string) => {
        if (key === 'JWT_ACCESS_EXPIRES_IN') return '15m';
        if (key === 'JWT_ACCESS_SECRET') return 'test-secret';
        return undefined;
      }),
    } as unknown as ConfigService;

    mail = {
      isConfigured: jest.fn(() => true),
      sendPasswordResetCode: jest.fn().mockResolvedValue(undefined),
      sendEmailVerificationCode: jest.fn().mockResolvedValue(undefined),
    };
    service = new AuthService(prisma as PrismaService, jwtService, configService, mail as any);
  });

  it('stops notifications only for the device that logs out', async () => {
    await service.logout('u1', { refreshToken: 'r', fcmToken: 'phone-token' });
    expect(prisma.userDevice.updateMany).toHaveBeenCalledWith({
      where: { userId: 'u1', fcmToken: 'phone-token' },
      data: { fcmToken: null },
    });
    prisma.userDevice.updateMany.mockClear();
    await service.logout('u1', { refreshToken: 'r' });
    expect(prisma.userDevice.updateMany).not.toHaveBeenCalled();
  });

  it('emails a reset code and stores only its hash', async () => {
    prisma.user.findUnique.mockResolvedValue({ id: 'u1', email: 'alex@example.com', isActive: true });
    await service.forgotPassword({ email: 'alex@example.com' });
    const [to, code] = mail.sendPasswordResetCode.mock.calls[0];
    const stored = prisma.user.update.mock.calls[0][0].data.passwordResetToken;
    expect(to).toBe('alex@example.com');
    expect(stored).not.toBe(code);
    expect(stored).toBe(createHash('sha256').update(code).digest('hex'));
  });

  it('answers the same for unknown emails and failed sends', async () => {
    prisma.user.findUnique.mockResolvedValueOnce(null);
    const unknown = await service.forgotPassword({ email: 'nobody@example.com' });
    expect(mail.sendPasswordResetCode).not.toHaveBeenCalled();
    prisma.user.findUnique.mockResolvedValueOnce({ id: 'u1', email: 'a@example.com', isActive: true });
    mail.sendPasswordResetCode.mockRejectedValueOnce(new Error('smtp down'));
    await expect(service.forgotPassword({ email: 'a@example.com' })).resolves.toEqual(unknown);
  });

  it('reports password reset as unavailable when email is not configured', async () => {
    mail.isConfigured.mockReturnValue(false);
    await expect(service.forgotPassword({ email: 'a@example.com' })).rejects.toThrow(ServiceUnavailableException);
    expect(prisma.user.findUnique).not.toHaveBeenCalled();
  });

  it('hashes and verifies passwords with Argon2id', async () => {
    const hash = await service.hashPassword('StrongP@ss123');
    expect(hash).toMatch(/^\$argon2id\$/);
    await expect(service.verifyPassword(hash, 'StrongP@ss123')).resolves.toBe(true);
    await expect(service.verifyPassword(hash, 'WrongPassword')).resolves.toBe(false);
  });

  it('rejects duplicate registration', async () => {
    prisma.user.findFirst.mockResolvedValue({ id: 'u1' });
    await expect(
      service.register({
        email: 'alex@example.com',
        username: 'alex',
        password: 'StrongP@ss123',
        fullName: 'Alex',
      }),
    ).rejects.toThrow(ConflictException);
  });

  it('reports a conflict when two sign-ups with the same email arrive together', async () => {
    prisma.user.findFirst.mockResolvedValue(null);
    prisma.user.create.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError('x', { code: 'P2002', clientVersion: 'x' }),
    );
    await expect(
      service.register({
        email: 'alex@example.com',
        username: 'alex',
        password: 'StrongP@ss123',
        fullName: 'Alex',
      }),
    ).rejects.toThrow(ConflictException);
  });

  it('registers a new user with default settings and returns tokens', async () => {
    prisma.user.findFirst.mockResolvedValue(null);
    prisma.user.create.mockResolvedValue({
      id: 'u1',
      email: 'alex@example.com',
      username: 'alex',
      fullName: 'Alex',
      role: 'USER',
    });
    prisma.refreshToken.create.mockResolvedValue({ id: 'rt1' });

    const res = await service.register({
      email: 'Alex@Example.com',
      username: 'Alex',
      password: 'StrongP@ss123',
      fullName: 'Alex',
    });

    expect(res.user.email).toBe('alex@example.com');
    expect(res.accessToken).toBeDefined();
    expect(res.refreshToken).toBeDefined();
    expect(prisma.userSetting.create).toHaveBeenCalled();
    expect(prisma.notificationPreference.create).toHaveBeenCalled();
    expect(prisma.backupConfiguration.create).toHaveBeenCalled();
  });

  it('detects refresh token reuse and revokes the entire token family', async () => {
    prisma.refreshToken.findFirst.mockResolvedValue({
      id: 'rt1',
      userId: 'u1',
      familyId: 'fam-1',
      revokedAt: new Date(),
      expiresAt: new Date(Date.now() + 100000),
      user: { id: 'u1', isActive: true, deletedAt: null },
    });

    await expect(service.refresh({ refreshToken: 'replayed-token-value-1234567890' })).rejects.toThrow(
      UnauthorizedException,
    );

    expect(prisma.refreshToken.updateMany).toHaveBeenCalledWith({
      where: { familyId: 'fam-1', revokedAt: null },
      data: { revokedAt: expect.any(Date) },
    });
  });
});
