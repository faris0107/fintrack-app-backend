import { Body, Controller, Get, Injectable, Module, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiProperty, ApiTags } from '@nestjs/swagger';
import { LoanStatus } from '@prisma/client';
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

@Injectable()
export class SplitsService {
  constructor(private readonly prisma: PrismaService) {}

  async list(userId: string) {
    return this.prisma.splitExpense.findMany({
      where: { userId },
      include: { participants: true },
      orderBy: { splitDate: 'desc' },
    });
  }

  /**
   * Creates a split expense and automatically creates corresponding
   * Lent (if user paid) or Borrowed (if someone else paid) records.
   */
  async create(userId: string, dto: CreateSplitExpenseDto) {
    const splitDate = new Date(dto.splitDate);
    const defaultDue = new Date(splitDate.getTime() + 7 * 24 * 60 * 60 * 1000);

    return this.prisma.$transaction(async (tx) => {
      const split = await tx.splitExpense.create({
        data: {
          userId,
          title: dto.title.trim(),
          totalAmount: dto.totalAmount,
          paidByUser: dto.paidByUser,
          splitDate,
        },
      });

      const createdParticipants = [];
      for (const p of dto.participants) {
        let linkedRecordId: string | null = null;
        const direction = dto.paidByUser ? 'LENT_TO_PERSON' : 'OWED_TO_PERSON';

        if (dto.paidByUser) {
          const lent = await tx.lentRecord.create({
            data: {
              userId,
              personName: p.personName.trim(),
              originalAmount: p.shareAmount,
              totalCollected: 0,
              remainingBalance: p.shareAmount,
              lentDate: splitDate,
              expectedReturnDate: defaultDue,
              reason: `Split expense: ${dto.title.trim()}`,
              status: LoanStatus.ACTIVE,
            },
          });
          linkedRecordId = lent.id;
        } else {
          const borrowed = await tx.borrowedLoan.create({
            data: {
              userId,
              personName: p.personName.trim(),
              originalAmount: p.shareAmount,
              totalRepaid: 0,
              outstandingBalance: p.shareAmount,
              borrowedDate: splitDate,
              expectedRepaymentDate: defaultDue,
              reason: `Split expense: ${dto.title.trim()}`,
              status: LoanStatus.ACTIVE,
            },
          });
          linkedRecordId = borrowed.id;
        }

        const participant = await tx.splitParticipant.create({
          data: {
            splitExpenseId: split.id,
            personName: p.personName.trim(),
            shareAmount: p.shareAmount,
            direction,
            linkedRecordId,
          },
        });
        createdParticipants.push(participant);
      }

      return { split, participants: createdParticipants };
    });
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
}

@Module({
  controllers: [SplitsController],
  providers: [SplitsService],
})
export class SplitsModule {}
