import { ConflictException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { AuthService } from '../src/modules/auth/auth.service';
import { PrismaService } from '../src/prisma/prisma.service';

describe('AuthService', () => {
  let service: AuthService;
  let prisma: any;
  let jwtService: JwtService;
  let configService: ConfigService;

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
      userDevice: { upsert: jest.fn() },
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

    service = new AuthService(prisma as PrismaService, jwtService, configService);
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
