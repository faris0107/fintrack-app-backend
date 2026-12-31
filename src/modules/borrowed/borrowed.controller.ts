import { Body, Controller, Delete, Get, Headers, Param, Post, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { BorrowedService } from './borrowed.service';
import {
  CreateBorrowedLoanDto,
  CreateBorrowedRepaymentDto,
  UpdateBorrowedLoanDto,
} from './dto/borrowed.dto';

@ApiTags('Borrowed Money (Loans Taken)')
@ApiBearerAuth()
@Controller('borrowed')
export class BorrowedController {
  constructor(private readonly borrowedService: BorrowedService) {}

  @Get()
  @ApiOperation({ summary: 'List all borrowed loans with repayment history' })
  list(@CurrentUser('userId') userId: string) {
    return this.borrowedService.list(userId);
  }

  @Post()
  @ApiOperation({ summary: 'Record a new borrowed loan' })
  create(
    @CurrentUser('userId') userId: string,
    @Body() dto: CreateBorrowedLoanDto,
    @Headers('x-idempotency-key') idempotencyKey?: string,
  ) {
    return this.borrowedService.create(userId, dto, idempotencyKey);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Delete a borrowed loan (kept in the audit history)' })
  remove(@CurrentUser('userId') userId: string, @Param('id') id: string) {
    return this.borrowedService.remove(userId, id);
  }

  @Put(':id')
  @ApiOperation({ summary: 'Update borrowed loan (requires changeReason; preserves history)' })
  update(
    @CurrentUser('userId') userId: string,
    @Param('id') id: string,
    @Body() dto: UpdateBorrowedLoanDto,
  ) {
    return this.borrowedService.update(userId, id, dto);
  }

  @Post(':id/repayments')
  @ApiOperation({ summary: 'Record partial or full loan repayment (immutable transaction)' })
  addRepayment(
    @CurrentUser('userId') userId: string,
    @Param('id') id: string,
    @Body() dto: CreateBorrowedRepaymentDto,
    @Headers('x-idempotency-key') idempotencyKey?: string,
  ) {
    return this.borrowedService.addRepayment(userId, id, dto, idempotencyKey);
  }

  @Post(':id/repayments/:repaymentId/reverse')
  @ApiOperation({ summary: 'Create a reversal entry for an incorrect repayment' })
  reverseRepayment(
    @CurrentUser('userId') userId: string,
    @Param('id') id: string,
    @Param('repaymentId') repaymentId: string,
    @Body('reason') reason: string,
  ) {
    return this.borrowedService.reverseRepayment(userId, id, repaymentId, reason || 'Correction reversal');
  }

  @Get(':id/history')
  @ApiOperation({ summary: 'Get complete repayment & change history for a borrowed loan' })
  history(@CurrentUser('userId') userId: string, @Param('id') id: string) {
    return this.borrowedService.getHistory(userId, id);
  }

  @Get(':id/share-summary')
  @ApiOperation({ summary: 'Get WhatsApp-ready shareable repayment summary text' })
  async shareSummary(@CurrentUser('userId') userId: string, @Param('id') id: string) {
    const data = await this.borrowedService.getHistory(userId, id);
    const l = data.loan;
    return {
      shareText: `FinTrack Loan Summary - ${l.personName}\nOriginal: ₹${l.originalAmount}\nRepaid: ₹${l.totalRepaid}\nOutstanding: ₹${l.outstandingBalance}\nDue Date: ${l.expectedRepaymentDate.toISOString().slice(0, 10)}`,
    };
  }
}
