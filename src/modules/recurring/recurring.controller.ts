import { Body, Controller, Delete, Get, Param, Post, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { RecurringStatus } from '@prisma/client';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import {
  CreateRecurringExpenseDto,
  PayRecurringOccurrenceDto,
  UpdateRecurringAmountDto,
} from './dto/recurring.dto';
import { RecurringService } from './recurring.service';

@ApiTags('Recurring Expenses & Subscriptions')
@ApiBearerAuth()
@Controller('recurring')
export class RecurringController {
  constructor(private readonly recurringService: RecurringService) {}

  @Get()
  @ApiOperation({ summary: 'List recurring expenses and subscriptions' })
  list(@CurrentUser('userId') userId: string) {
    return this.recurringService.list(userId);
  }

  @Post()
  @ApiOperation({ summary: 'Create a recurring expense or subscription' })
  create(@CurrentUser('userId') userId: string, @Body() dto: CreateRecurringExpenseDto) {
    return this.recurringService.create(userId, dto);
  }

  @Put(':id/amount')
  @ApiOperation({ summary: 'Update future recurring amount without altering past payments' })
  updateFutureAmount(
    @CurrentUser('userId') userId: string,
    @Param('id') id: string,
    @Body() dto: UpdateRecurringAmountDto,
  ) {
    return this.recurringService.updateFutureAmount(userId, id, dto);
  }

  @Post(':id/pause')
  @ApiOperation({ summary: 'Pause recurring expense' })
  pause(@CurrentUser('userId') userId: string, @Param('id') id: string) {
    return this.recurringService.setStatus(userId, id, RecurringStatus.PAUSED);
  }

  @Post(':id/resume')
  @ApiOperation({ summary: 'Resume recurring expense' })
  resume(@CurrentUser('userId') userId: string, @Param('id') id: string) {
    return this.recurringService.setStatus(userId, id, RecurringStatus.ACTIVE);
  }

  @Post(':id/cancel')
  @ApiOperation({ summary: 'Cancel recurring expense' })
  cancel(@CurrentUser('userId') userId: string, @Param('id') id: string) {
    return this.recurringService.setStatus(userId, id, RecurringStatus.CANCELLED);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Delete a recurring expense; payments already made are kept' })
  remove(@CurrentUser('userId') userId: string, @Param('id') id: string) {
    return this.recurringService.remove(userId, id);
  }

  @Post('occurrences/:occurrenceId/pay')
  @ApiOperation({ summary: 'Mark scheduled recurring occurrence as paid/partially paid' })
  payOccurrence(
    @CurrentUser('userId') userId: string,
    @Param('occurrenceId') occurrenceId: string,
    @Body() dto: PayRecurringOccurrenceDto,
  ) {
    return this.recurringService.payOccurrence(userId, occurrenceId, dto);
  }
}
