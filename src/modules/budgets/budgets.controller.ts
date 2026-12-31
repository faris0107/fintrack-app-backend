import { Body, Controller, Delete, Get, Param, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { BudgetsService } from './budgets.service';
import { UpsertMonthlyBudgetDto } from './dto/budget.dto';

@ApiTags('Budgets')
@ApiBearerAuth()
@Controller('budgets')
export class BudgetsController {
  constructor(private readonly budgetsService: BudgetsService) {}

  @Get()
  @ApiOperation({ summary: 'Get monthly & category budget status for given year/month' })
  getMonthBudget(
    @CurrentUser('userId') userId: string,
    @Query('year') year?: string,
    @Query('month') month?: string,
  ) {
    // Without a month, the current one in the user's timezone
    return this.budgetsService.getMonthBudget(
      userId,
      year ? Number(year) : undefined,
      month ? Number(month) : undefined,
    );
  }

  @Post()
  @ApiOperation({ summary: 'Create or update monthly and category budgets' })
  upsert(@CurrentUser('userId') userId: string, @Body() dto: UpsertMonthlyBudgetDto) {
    return this.budgetsService.upsert(userId, dto);
  }

  @Get('history')
  @ApiOperation({ summary: 'List historical monthly budgets' })
  history(@CurrentUser('userId') userId: string) {
    return this.budgetsService.history(userId);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Delete a monthly budget' })
  remove(@CurrentUser('userId') userId: string, @Param('id') id: string) {
    return this.budgetsService.remove(userId, id);
  }
}
