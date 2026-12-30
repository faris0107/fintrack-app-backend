import { Controller, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { DashboardPeriod, DashboardService } from './dashboard.service';

@ApiTags('Dashboard')
@ApiBearerAuth()
@Controller('dashboard')
export class DashboardController {
  constructor(private readonly dashboardService: DashboardService) {}

  @Get('summary')
  @ApiOperation({ summary: 'Get financial dashboard summary with period filtering' })
  @ApiQuery({ name: 'period', required: false })
  @ApiQuery({ name: 'startDate', required: false })
  @ApiQuery({ name: 'endDate', required: false })
  getSummary(
    @CurrentUser('userId') userId: string,
    @Query('period') period: DashboardPeriod = 'this_month',
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
  ) {
    return this.dashboardService.getSummary(userId, period, startDate, endDate);
  }

  @Get('widget-snapshot')
  @ApiOperation({ summary: 'Lightweight snapshot for Home Screen Widget & Quick-Add' })
  async getWidgetSnapshot(@CurrentUser('userId') userId: string) {
    const summary = await this.dashboardService.getSummary(userId, 'this_month');
    return {
      remainingSalaryBalance: summary.metrics.remainingSalaryBalance,
      totalMonthlyExpenses: summary.metrics.totalMonthlyExpenses,
      nextReminder: summary.upcomingReminders[0] ?? null,
      updatedAt: new Date().toISOString(),
    };
  }

  @Get('cashflow-forecast')
  @ApiOperation({ summary: 'Calculate Safe-to-Spend Today before next salary' })
  async getCashflowForecast(@CurrentUser('userId') userId: string) {
    const summary = await this.dashboardService.getSummary(userId, 'this_month');
    const now = new Date();
    const targetDate = summary.upcomingSalaryDate
      ? new Date(summary.upcomingSalaryDate)
      : new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0, 23, 59, 59));
    const daysRemaining = Math.max(
      1,
      Math.ceil((targetDate.getTime() - now.getTime()) / (24 * 60 * 60 * 1000)),
    );
    const upcomingLoansTotal = (summary.upcomingRepaymentPayments ?? []).reduce(
      (sum: number, l: any) =>
        new Date(l.expectedRepaymentDate) <= targetDate ? sum + Number(l.outstandingBalance) : sum,
      0,
    );
    const disposable = Math.max(0, summary.metrics.remainingSalaryBalance - upcomingLoansTotal);
    return {
      remainingSalaryBalance: summary.metrics.remainingSalaryBalance,
      upcomingLoansTotal,
      daysRemaining,
      safeToSpendToday: Math.round((disposable / daysRemaining) * 100) / 100,
    };
  }
}
