import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Injectable,
  Module,
  NotFoundException,
  Param,
  Post,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { IsDateString, IsNumber, IsOptional, IsPositive, IsString, IsUUID } from 'class-validator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { assertCategories } from '../../common/assert-category';
import { PrismaService } from '../../prisma/prisma.service';

export class CreateTransactionDraftDto {
  @ApiProperty({ example: 'SMS' })
  @IsString()
  source!: string;

  @ApiProperty({ example: 'EXPENSE' })
  @IsString()
  draftType!: string;

  @ApiProperty({ example: 450 })
  @IsNumber()
  @IsPositive()
  amount!: number;

  @ApiProperty({ example: 'Zomato UPI' })
  @IsString()
  merchantOrTitle!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  suggestedCategoryId?: string;

  @ApiProperty({ example: '2026-12-30T14:00:00.000Z' })
  @IsDateString()
  transactionDate!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  rawMaskedSnippet?: string;
}

@Injectable()
export class DraftsService {
  constructor(private readonly prisma: PrismaService) {}

  async listPending(userId: string) {
    return this.prisma.transactionDraft.findMany({
      where: { userId, status: 'PENDING' },
      orderBy: { transactionDate: 'desc' },
    });
  }

  async create(userId: string, dto: CreateTransactionDraftDto) {
    return this.prisma.transactionDraft.create({
      data: {
        userId,
        source: dto.source,
        draftType: dto.draftType,
        amount: dto.amount,
        merchantOrTitle: dto.merchantOrTitle.trim(),
        suggestedCategoryId: dto.suggestedCategoryId ?? null,
        transactionDate: new Date(dto.transactionDate),
        rawMaskedSnippet: dto.rawMaskedSnippet ?? null,
        status: 'PENDING',
      },
    });
  }

  async approve(userId: string, id: string, categoryIdOverride?: string) {
    const draft = await this.prisma.transactionDraft.findFirst({ where: { id, userId } });
    if (!draft) throw new NotFoundException('Draft not found');
    if (draft.status !== 'PENDING') throw new BadRequestException('Draft already processed');
    const chosen = categoryIdOverride || draft.suggestedCategoryId;
    if (chosen) await assertCategories(this.prisma, userId, [chosen]);

    return this.prisma.$transaction(async (tx) => {
      let createdExpense = null;
      if (draft.draftType === 'EXPENSE') {
        let catId = chosen;
        if (!catId) {
          const fallback = await tx.expenseCategory.findFirst({
            where: { deletedAt: null, OR: [{ userId: null }, { userId }] },
          });
          catId = fallback?.id ?? null;
        }
        if (!catId) throw new BadRequestException('No expense category available');

        createdExpense = await tx.expense.create({
          data: {
            userId,
            categoryId: catId,
            amount: draft.amount,
            transactionDate: draft.transactionDate,
            description: draft.merchantOrTitle,
            notes: `Auto-drafted from ${draft.source}`,
          },
        });
      }

      const updatedDraft = await tx.transactionDraft.update({
        where: { id, status: 'PENDING' },
        data: { status: 'APPROVED' },
      });
      return { draft: updatedDraft, expense: createdExpense };
    });
  }

  async dismiss(userId: string, id: string) {
    const draft = await this.prisma.transactionDraft.findFirst({ where: { id, userId } });
    if (!draft) throw new NotFoundException('Draft not found');
    return this.prisma.transactionDraft.update({ where: { id }, data: { status: 'DISMISSED' } });
  }
}

@ApiTags('Transaction Auto-Drafts')
@ApiBearerAuth()
@Controller('drafts')
export class DraftsController {
  constructor(private readonly draftsService: DraftsService) {}

  @Get()
  @ApiOperation({ summary: 'List pending SMS/Notification transaction drafts' })
  listPending(@CurrentUser('userId') userId: string) {
    return this.draftsService.listPending(userId);
  }

  @Post()
  @ApiOperation({ summary: 'Create a pending draft from on-device SMS/notification parser' })
  create(@CurrentUser('userId') userId: string, @Body() dto: CreateTransactionDraftDto) {
    return this.draftsService.create(userId, dto);
  }

  @Post(':id/approve')
  @ApiOperation({ summary: 'Approve draft and commit it as an expense' })
  approve(
    @CurrentUser('userId') userId: string,
    @Param('id') id: string,
    @Body('categoryId') categoryId?: string,
  ) {
    return this.draftsService.approve(userId, id, categoryId);
  }

  @Post(':id/dismiss')
  @ApiOperation({ summary: 'Dismiss a pending draft' })
  dismiss(@CurrentUser('userId') userId: string, @Param('id') id: string) {
    return this.draftsService.dismiss(userId, id);
  }
}

@Module({
  controllers: [DraftsController],
  providers: [DraftsService],
})
export class DraftsModule {}
