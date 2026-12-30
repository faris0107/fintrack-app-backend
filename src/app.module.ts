import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { ScheduleModule } from '@nestjs/schedule';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { JwtAuthGuard } from './common/guards/jwt-auth.guard';
import { RolesGuard } from './common/guards/roles.guard';
import { validateEnv } from './config/env.validation';
import { AttachmentsModule } from './modules/attachments/attachments.module';
import { AuthModule } from './modules/auth/auth.module';
import { BackupsModule } from './modules/backups/backups.module';
import { BorrowedModule } from './modules/borrowed/borrowed.module';
import { BudgetsModule } from './modules/budgets/budgets.module';
import { CalendarModule } from './modules/calendar/calendar.module';
import { CurrencyModule } from './modules/currency/currency.module';
import { DashboardModule } from './modules/dashboard/dashboard.module';
import { DraftsModule } from './modules/drafts/drafts.module';
import { ExpensesModule } from './modules/expenses/expenses.module';
import { HistoryModule } from './modules/history/history.module';
import { InvestmentsModule } from './modules/investments/investments.module';
import { LentModule } from './modules/lent/lent.module';
import { NetWorthModule } from './modules/net-worth/net-worth.module';
import { NotesModule } from './modules/notes/notes.module';
import { NotificationsModule } from './modules/notifications/notifications.module';
import { RecurringModule } from './modules/recurring/recurring.module';
import { RemindersModule } from './modules/reminders/reminders.module';
import { ReportsModule } from './modules/reports/reports.module';
import { SalaryModule } from './modules/salary/salary.module';
import { SavingsModule } from './modules/savings/savings.module';
import { SharedLedgerModule } from './modules/shared-ledger/shared-ledger.module';
import { SplitsModule } from './modules/splits/splits.module';
import { UsersModule } from './modules/users/users.module';
import { PrismaModule } from './prisma/prisma.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      validate: validateEnv,
    }),
    ThrottlerModule.forRoot([
      {
        ttl: Number(process.env.THROTTLE_TTL_MS ?? 60000),
        limit: Number(process.env.THROTTLE_LIMIT ?? 100),
      },
    ]),
    ScheduleModule.forRoot(),
    PrismaModule,
    AuthModule,
    UsersModule,
    SalaryModule,
    ExpensesModule,
    BudgetsModule,
    BorrowedModule,
    LentModule,
    RecurringModule,
    HistoryModule,
    RemindersModule,
    NotificationsModule,
    NotesModule,
    CalendarModule,
    ReportsModule,
    BackupsModule,
    DashboardModule,
    SavingsModule,
    SplitsModule,
    AttachmentsModule,
    DraftsModule,
    NetWorthModule,
    CurrencyModule,
    InvestmentsModule,
    SharedLedgerModule,
  ],
  providers: [
    {
      provide: APP_GUARD,
      useClass: ThrottlerGuard,
    },
    {
      provide: APP_GUARD,
      useClass: JwtAuthGuard,
    },
    {
      provide: APP_GUARD,
      useClass: RolesGuard,
    },
  ],
})
export class AppModule {}
