import {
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
  Put,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiProperty, ApiTags } from '@nestjs/swagger';
import { LoanStatus, Prisma, SplitParticipant } from '@prisma/client';
import { Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsDateString,
  IsNumber,
  IsPositive,
  IsString,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { PrismaService } from '../../prisma/prisma.service';
import { BorrowedModule } from '../borrowed/borrowed.module';
import { BorrowedService } from '../borrowed/borrowed.service';
import { LentModule } from '../lent/lent.module';
import { LentService } from '../lent/lent.service';

const splitReason = (title: string) => `Split expense: ${title.trim()}`;

export class SplitParticipantDto {
  @ApiProperty({ example: 'Alex' })
  @IsString()
  @MaxLength(120)
  personName!: string;

  @ApiProperty({ example: 600 })
  @IsNumber()
  @IsPositive()
  shareAmount!: number;
}

export class CreateSplitExpenseDto {
  @ApiProperty({ example: 'Team Dinner' })
  @IsString()
  @MaxLength(160)
  title!: string;

  @ApiProperty({ example: 1800 })
  @IsNumber()
  @IsPositive()
  totalAmount!: number;

  @ApiProperty({ default: true })
  @IsBoolean()
  paidByUser!: boolean;

  @ApiProperty({ example: '2026-12-30T19:00:00.000Z' })
  @IsDateString()
  splitDate!: string;

  @ApiProperty({ type: [SplitParticipantDto] })
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => SplitParticipantDto)
  participants!: SplitParticipantDto[];
}

interface LinkedLoan {
  id: string;
  /** What is still owed; 0 when the linked record was deleted. */
  remaining: number;
  paid: number;
}

@Injectable()
export class SplitsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly lentService: LentService,
    private readonly borrowedService: BorrowedService,
  ) {}

  async list(userId: string) {
    const splits = await this.prisma.splitExpense.findMany({
      where: { userId },
      include: { participants: true },
      orderBy: { splitDate: 'desc' },
    });
    const loans = await this.linkedLoans(
      userId,
      splits.flatMap((s) => s.participants),
    );
    return splits.map((split) => ({
      ...split,
      participants: split.participants.map((p) => {
        // Payments can also be recorded on the Lent and Borrowed screens, so those balances count
        const outstanding = this.outstanding(p, loans);
        return { ...p, outstanding, settled: outstanding === 0 };
      }),
    }));
  }

  /**
   * Creates a split expense and automatically creates corresponding
   * Lent (if user paid) or Borrowed (if someone else paid) records.
   */
  async create(userId: string, dto: CreateSplitExpenseDto) {
    return this.prisma.$transaction(async (tx) => {
      const split = await tx.splitExpense.create({
        data: {
          userId,
          title: dto.title.trim(),
          totalAmount: dto.totalAmount,
          paidByUser: dto.paidByUser,
          splitDate: new Date(dto.splitDate),
        },
      });
      const participants = await this.addParticipants(tx, userId, split.id, dto);
      return { split, participants };
    });
  }

  async update(userId: string, id: string, dto: CreateSplitExpenseDto) {
    const split = await this.findOwn(userId, id);
    const loans = await this.linkedLoans(userId, split.participants);
    const key = (people: Array<{ personName: string; shareAmount: unknown }>) =>
      people
        .map((p) => `${p.personName.trim()}:${Number(p.shareAmount).toFixed(2)}`)
        .sort()
        .join('|');
    const samePeople =
      dto.paidByUser === split.paidByUser && key(dto.participants) === key(split.participants);

    if (!samePeople) {
      const paid = split.participants.some(
        (p) => p.settled || (loans.get(p.linkedRecordId ?? '')?.paid ?? 0) > 0,
      );
      if (paid) {
        throw new ConflictException(
          'Someone has already paid their share, so only the title, total and date can be changed.',
        );
      }
    }

    const linkedIds = split.participants.flatMap((p) => p.linkedRecordId ?? []);
    const splitDate = new Date(dto.splitDate);
    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.splitExpense.update({
        where: { id },
        data: {
          title: dto.title.trim(),
          totalAmount: dto.totalAmount,
          paidByUser: dto.paidByUser,
          splitDate,
        },
      });
      const own = { id: { in: linkedIds }, userId, deletedAt: null };
      if (samePeople) {
        const reason = splitReason(dto.title);
        await tx.lentRecord.updateMany({ where: own, data: { reason, lentDate: splitDate } });
        await tx.borrowedLoan.updateMany({ where: own, data: { reason, borrowedDate: splitDate } });
      } else {
        const deletedAt = new Date();
        // The amounts are part of the condition so a payment made meanwhile is never lost
        const lent = await tx.lentRecord.updateMany({ where: { ...own, totalCollected: 0 }, data: { deletedAt } });
        const borrowed = await tx.borrowedLoan.updateMany({ where: { ...own, totalRepaid: 0 }, data: { deletedAt } });
        if (lent.count + borrowed.count !== loans.size) {
          throw new ConflictException('This split was just updated. Please try again.');
        }
        await tx.financialCalendarEvent.deleteMany({ where: { userId, referenceId: { in: linkedIds } } });
        await tx.splitParticipant.deleteMany({ where: { splitExpenseId: id } });
        await this.addParticipants(tx, userId, id, dto);
      }
      return updated;
    });
  }

  /** Records the rest of one person's share as paid, on the linked Lent or Borrowed record too. */
  async settle(userId: string, id: string, participantId: string) {
    const split = await this.findOwn(userId, id);
    const participant = split.participants.find((p) => p.id === participantId);
    if (!participant) throw new NotFoundException('Person not found in this split');

    const loan = (await this.linkedLoans(userId, [participant])).get(participant.linkedRecordId ?? '');
    if (loan && loan.remaining > 0) {
      const now = new Date().toISOString();
      const notes = `Settled split: ${split.title}`;
      if (participant.direction === 'LENT_TO_PERSON') {
        await this.lentService.addCollection(userId, loan.id, { amount: loan.remaining, collectionDate: now, notes });
      } else {
        await this.borrowedService.addRepayment(userId, loan.id, {
          amount: loan.remaining,
          repaymentDate: now,
          notes,
        });
      }
    }
    await this.prisma.splitParticipant.update({ where: { id: participantId }, data: { settled: true } });
    return { success: true };
  }

  /** Also removes the Lent and Borrowed records the split created. */
  async remove(userId: string, id: string) {
    const split = await this.findOwn(userId, id);
    const linkedIds = split.participants.flatMap((p) => p.linkedRecordId ?? []);
    const own = { id: { in: linkedIds }, userId, deletedAt: null };
    await this.prisma.$transaction(async (tx) => {
      const deletedAt = new Date();
      await tx.lentRecord.updateMany({ where: own, data: { deletedAt } });
      await tx.borrowedLoan.updateMany({ where: own, data: { deletedAt } });
      await tx.financialCalendarEvent.deleteMany({ where: { userId, referenceId: { in: linkedIds } } });
      await tx.financialActivityHistory.create({
        data: {
          userId,
          entityType: 'SPLIT_EXPENSE',
          entityId: id,
          action: 'DELETE',
          previousValue: JSON.stringify({ title: split.title, totalAmount: split.totalAmount }),
          changeReason: 'Deleted by user',
        },
      });
      await tx.splitExpense.delete({ where: { id } });
    });
    return { success: true };
  }

  private async findOwn(userId: string, id: string) {
    const split = await this.prisma.splitExpense.findFirst({
      where: { id, userId },
      include: { participants: true },
    });
    if (!split) throw new NotFoundException('Split expense not found');
    return split;
  }

  private outstanding(participant: SplitParticipant, loans: Map<string, LinkedLoan>): number {
    if (participant.linkedRecordId) return loans.get(participant.linkedRecordId)?.remaining ?? 0;
    return participant.settled ? 0 : Number(participant.shareAmount);
  }

  /** Lent and Borrowed records that still exist for these people, by id. */
  private async linkedLoans(userId: string, participants: SplitParticipant[]): Promise<Map<string, LinkedLoan>> {
    const where = {
      id: { in: participants.flatMap((p) => p.linkedRecordId ?? []) },
      userId,
      deletedAt: null,
    };
    const [lent, borrowed] = await Promise.all([
      this.prisma.lentRecord.findMany({ where, select: { id: true, remainingBalance: true, totalCollected: true } }),
      this.prisma.borrowedLoan.findMany({ where, select: { id: true, outstandingBalance: true, totalRepaid: true } }),
    ]);
    return new Map(
      [
        ...lent.map((l) => ({ id: l.id, remaining: Number(l.remainingBalance), paid: Number(l.totalCollected) })),
        ...borrowed.map((b) => ({ id: b.id, remaining: Number(b.outstandingBalance), paid: Number(b.totalRepaid) })),
      ].map((loan) => [loan.id, loan]),
    );
  }

  private async addParticipants(
    tx: Prisma.TransactionClient,
    userId: string,
    splitExpenseId: string,
    dto: CreateSplitExpenseDto,
  ): Promise<SplitParticipant[]> {
    const splitDate = new Date(dto.splitDate);
    const defaultDue = new Date(splitDate.getTime() + 7 * 24 * 60 * 60 * 1000);
    const created: SplitParticipant[] = [];

    for (const p of dto.participants) {
      const common = {
        userId,
        personName: p.personName.trim(),
        originalAmount: p.shareAmount,
        reason: splitReason(dto.title),
        status: LoanStatus.ACTIVE,
      };
      const linked = dto.paidByUser
        ? await tx.lentRecord.create({
            data: {
              ...common,
              totalCollected: 0,
              remainingBalance: p.shareAmount,
              lentDate: splitDate,
              expectedReturnDate: defaultDue,
            },
          })
        : await tx.borrowedLoan.create({
            data: {
              ...common,
              totalRepaid: 0,
              outstandingBalance: p.shareAmount,
              borrowedDate: splitDate,
              expectedRepaymentDate: defaultDue,
            },
          });

      created.push(
        await tx.splitParticipant.create({
          data: {
            splitExpenseId,
            personName: p.personName.trim(),
            shareAmount: p.shareAmount,
            direction: dto.paidByUser ? 'LENT_TO_PERSON' : 'OWED_TO_PERSON',
            linkedRecordId: linked.id,
          },
        }),
      );
    }
    return created;
  }
}

@ApiTags('Split Expenses')
@ApiBearerAuth()
@Controller('splits')
export class SplitsController {
  constructor(private readonly splitsService: SplitsService) {}

  @Get()
  @ApiOperation({ summary: 'List split expenses and participant balances' })
  list(@CurrentUser('userId') userId: string) {
    return this.splitsService.list(userId);
  }

  @Post()
  @ApiOperation({ summary: 'Create a split expense and auto-link Lent/Borrowed records' })
  create(@CurrentUser('userId') userId: string, @Body() dto: CreateSplitExpenseDto) {
    return this.splitsService.create(userId, dto);
  }

  @Put(':id')
  @ApiOperation({ summary: 'Update a split; people and shares only while nobody has paid' })
  update(@CurrentUser('userId') userId: string, @Param('id') id: string, @Body() dto: CreateSplitExpenseDto) {
    return this.splitsService.update(userId, id, dto);
  }

  @Post(':id/participants/:participantId/settle')
  @ApiOperation({ summary: "Mark one person's share as paid" })
  settle(
    @CurrentUser('userId') userId: string,
    @Param('id') id: string,
    @Param('participantId') participantId: string,
  ) {
    return this.splitsService.settle(userId, id, participantId);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Delete a split and the Lent/Borrowed records it created' })
  remove(@CurrentUser('userId') userId: string, @Param('id') id: string) {
    return this.splitsService.remove(userId, id);
  }
}

@Module({
  imports: [LentModule, BorrowedModule],
  controllers: [SplitsController],
  providers: [SplitsService],
})
export class SplitsModule {}
