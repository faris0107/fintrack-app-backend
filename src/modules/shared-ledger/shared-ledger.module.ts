import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Delete,
  Get,
  Injectable,
  Module,
  NotFoundException,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Prisma } from '@prisma/client';
import { IsEmail, IsIn, IsNumber, IsOptional, IsPositive, IsString, IsUUID, MaxLength } from 'class-validator';
import { assertCategories } from '../../common/assert-category';
import { monthRange, zonedDate } from '../../common/dates';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { hashShortCode, newShortCode } from '../../common/short-code';
import { userTimeZone } from '../../common/user-timezone';
import { PrismaService } from '../../prisma/prisma.service';

export class CreateSharedLedgerDto {
  @ApiProperty({ example: 'partner@example.com' })
  @IsEmail()
  sharedWithEmail!: string;

  @ApiProperty({ example: 'Household Groceries' })
  @IsString()
  @MaxLength(120)
  title!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  categoryId?: string;

  @ApiPropertyOptional({ example: 12000 })
  @IsOptional()
  @IsNumber()
  @IsPositive()
  monthlyLimit?: number;

  @ApiPropertyOptional({ example: 'READ_ONLY' })
  @IsOptional()
  @IsIn(['READ_ONLY'])
  permission?: string;
}

export class AcceptInviteDto {
  @ApiProperty({ example: 'K7QM2XRP4T' })
  @IsString()
  @MaxLength(32)
  code!: string;
}

const INVITE_DAYS = 7;

const VIEW = {
  id: true,
  ownerUserId: true,
  memberUserId: true,
  sharedWithEmail: true,
  title: true,
  categoryId: true,
  monthlyLimit: true,
  permission: true,
  status: true,
  inviteExpiresAt: true,
  createdAt: true,
  owner: { select: { fullName: true } },
} satisfies Prisma.SharedLedgerSelect;

type LedgerRow = Prisma.SharedLedgerGetPayload<{ select: typeof VIEW }>;

/**
 * Lets someone see the owner's spending. An email address alone proves nothing, because sign-up
 * doesn't confirm it, so joining takes a one-time code that the owner passes on themselves.
 */
@Injectable()
export class SharedLedgerService {
  constructor(private readonly prisma: PrismaService) {}

  async list(userId: string) {
    const rows = await this.prisma.sharedLedger.findMany({
      where: {
        status: { not: 'REVOKED' },
        OR: [{ ownerUserId: userId }, { memberUserId: userId, owner: { isActive: true, deletedAt: null } }],
      },
      select: VIEW,
      orderBy: { createdAt: 'desc' },
    });
    const categories = await this.prisma.expenseCategory.findMany({
      where: { id: { in: rows.flatMap((r) => r.categoryId ?? []) } },
      select: { id: true, name: true },
    });
    const names = new Map(categories.map((c) => [c.id, c.name]));
    return rows.map((row) => this.view(row, userId, names.get(row.categoryId ?? '')));
  }

  private view(row: LedgerRow, userId: string, categoryName?: string) {
    const isOwner = row.ownerUserId === userId;
    return {
      id: row.id,
      role: isOwner ? 'OWNER' : 'MEMBER',
      title: row.title,
      ownerName: row.owner.fullName,
      sharedWithEmail: row.sharedWithEmail,
      categoryId: row.categoryId,
      categoryName: categoryName ?? null,
      monthlyLimit: row.monthlyLimit,
      permission: row.permission,
      // Invites accepted before codes existed never identified the member, so they count as pending
      status: row.memberUserId ? 'ACCEPTED' : 'PENDING',
      inviteExpiresAt: isOwner && !row.memberUserId ? row.inviteExpiresAt : null,
      createdAt: row.createdAt,
    };
  }

  private newInvite() {
    const code = newShortCode(10);
    return {
      code,
      data: {
        inviteCodeHash: hashShortCode(code),
        inviteExpiresAt: new Date(Date.now() + INVITE_DAYS * 24 * 60 * 60 * 1000),
      },
    };
  }

  /** The invite code is only ever returned here and by `renewInvite`. */
  async create(userId: string, email: string, dto: CreateSharedLedgerDto) {
    const sharedWithEmail = dto.sharedWithEmail.trim().toLowerCase();
    if (sharedWithEmail === email.toLowerCase()) {
      throw new BadRequestException('Enter the email address of the person you want to share with');
    }
    if (dto.categoryId) await assertCategories(this.prisma, userId, [dto.categoryId]);

    const invite = this.newInvite();
    const row = await this.prisma.sharedLedger.create({
      data: {
        ownerUserId: userId,
        sharedWithEmail,
        title: dto.title.trim(),
        categoryId: dto.categoryId ?? null,
        monthlyLimit: dto.monthlyLimit ?? null,
        status: 'PENDING',
        ...invite.data,
      },
      select: VIEW,
    });
    return { ...this.view(row, userId), inviteCode: invite.code };
  }

  async renewInvite(userId: string, id: string) {
    const invite = this.newInvite();
    const { count } = await this.prisma.sharedLedger.updateMany({
      where: { id, ownerUserId: userId, memberUserId: null, status: { not: 'REVOKED' } },
      data: { ...invite.data, status: 'PENDING' },
    });
    if (count === 0) throw new NotFoundException('No open invite found');
    return { inviteCode: invite.code, inviteExpiresAt: invite.data.inviteExpiresAt };
  }

  async accept(userId: string, email: string, code: string) {
    const ledger = await this.prisma.sharedLedger.findFirst({
      where: {
        inviteCodeHash: hashShortCode(code),
        inviteExpiresAt: { gt: new Date() },
        status: 'PENDING',
        memberUserId: null,
        owner: { isActive: true, deletedAt: null },
      },
    });
    if (!ledger) throw new BadRequestException('This invite code is wrong or has expired');
    if (ledger.sharedWithEmail !== email.toLowerCase()) {
      throw new BadRequestException(
        'This invite is for a different email address. Ask for a new invite to the one you use here.',
      );
    }
    // Claimed in one step so the code works only once
    const { count } = await this.prisma.sharedLedger.updateMany({
      where: { id: ledger.id, inviteCodeHash: ledger.inviteCodeHash, memberUserId: null, status: 'PENDING' },
      data: { memberUserId: userId, status: 'ACCEPTED', inviteCodeHash: null, inviteExpiresAt: null },
    });
    if (count === 0) throw new ConflictException('This invite was just used');
    return { success: true, id: ledger.id };
  }

  /** The owner's spending for one month: only what the shared category covers, without notes. */
  async expenses(userId: string, id: string, forYear?: number, forMonth?: number) {
    const ledger = await this.prisma.sharedLedger.findFirst({
      where: {
        id,
        status: { not: 'REVOKED' },
        OR: [{ ownerUserId: userId }, { memberUserId: userId, status: 'ACCEPTED' }],
        owner: { isActive: true, deletedAt: null },
      },
    });
    if (!ledger) throw new NotFoundException('Shared ledger not found');

    const timeZone = await userTimeZone(this.prisma, ledger.ownerUserId);
    const today = zonedDate(new Date(), timeZone);
    const year = forYear ?? today.year;
    const month = forMonth ?? today.month;
    const { start, end } = monthRange(year, month, timeZone);
    const expenses = await this.prisma.expense.findMany({
      where: {
        userId: ledger.ownerUserId,
        deletedAt: null,
        transactionDate: { gte: start, lte: end },
        ...(ledger.categoryId ? { categoryId: ledger.categoryId } : {}),
      },
      select: {
        id: true,
        amount: true,
        description: true,
        transactionDate: true,
        category: { select: { name: true } },
      },
      orderBy: [{ transactionDate: 'desc' }, { id: 'desc' }],
    });
    const cents = expenses.reduce((sum, e) => sum + Math.round(Number(e.amount) * 100), 0);
    return {
      year,
      month,
      totalSpent: cents / 100,
      monthlyLimit: ledger.monthlyLimit,
      items: expenses.map(({ category, ...e }) => ({ ...e, categoryName: category.name })),
    };
  }

  /** The owner stops sharing, or the member leaves. */
  async revoke(userId: string, id: string) {
    const { count } = await this.prisma.sharedLedger.updateMany({
      where: { id, status: { not: 'REVOKED' }, OR: [{ ownerUserId: userId }, { memberUserId: userId }] },
      data: { status: 'REVOKED', memberUserId: null, inviteCodeHash: null, inviteExpiresAt: null },
    });
    if (count === 0) throw new NotFoundException('Shared ledger not found');
    return { success: true };
  }
}

@ApiTags('Family Shared Ledger')
@ApiBearerAuth()
@Controller('shared-ledger')
export class SharedLedgerController {
  constructor(private readonly sharedLedgerService: SharedLedgerService) {}

  @Get()
  @ApiOperation({ summary: 'List ledgers the user shares or has joined' })
  list(@CurrentUser('userId') userId: string) {
    return this.sharedLedgerService.list(userId);
  }

  @Post()
  @ApiOperation({ summary: 'Share spending with a family member; returns the invite code once' })
  create(
    @CurrentUser('userId') userId: string,
    @CurrentUser('email') email: string,
    @Body() dto: CreateSharedLedgerDto,
  ) {
    return this.sharedLedgerService.create(userId, email, dto);
  }

  @Post('accept')
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @ApiOperation({ summary: 'Join a shared ledger with an invite code' })
  accept(
    @CurrentUser('userId') userId: string,
    @CurrentUser('email') email: string,
    @Body() dto: AcceptInviteDto,
  ) {
    return this.sharedLedgerService.accept(userId, email, dto.code);
  }

  @Post(':id/invite-code')
  @ApiOperation({ summary: 'Replace the invite code of a pending invite' })
  renewInvite(@CurrentUser('userId') userId: string, @Param('id') id: string) {
    return this.sharedLedgerService.renewInvite(userId, id);
  }

  @Get(':id/expenses')
  @ApiOperation({ summary: "The owner's spending covered by this ledger for one month" })
  expenses(
    @CurrentUser('userId') userId: string,
    @Param('id') id: string,
    @Query('year') year?: string,
    @Query('month') month?: string,
  ) {
    return this.sharedLedgerService.expenses(
      userId,
      id,
      year ? Number(year) : undefined,
      month ? Number(month) : undefined,
    );
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Stop sharing (owner) or leave (member)' })
  revoke(@CurrentUser('userId') userId: string, @Param('id') id: string) {
    return this.sharedLedgerService.revoke(userId, id);
  }
}

@Module({
  controllers: [SharedLedgerController],
  providers: [SharedLedgerService],
})
export class SharedLedgerModule {}
