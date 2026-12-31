import { Body, Controller, Get, Injectable, Module, Query, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { SalaryStatus } from '@prisma/client';
import * as ExcelJS from 'exceljs';
import { Response } from 'express';
import PDFDocument from 'pdfkit';
import { monthRange, zonedDate, zonedDay } from '../../common/dates';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { userTimeZone } from '../../common/user-timezone';
import { PrismaService } from '../../prisma/prisma.service';

@Injectable()
export class ReportsService {
  constructor(private readonly prisma: PrismaService) {}

  /** Without dates, a report covers this calendar year so far in the user's timezone. */
  async resolveRange(userId: string, startDate?: string, endDate?: string) {
    const timeZone = await userTimeZone(this.prisma, userId);
    const now = new Date();
    return {
      start: startDate ? new Date(startDate) : monthRange(zonedDate(now, timeZone).year, 1, timeZone).start,
      end: endDate ? new Date(endDate) : now,
    };
  }

  async getReportData(userId: string, startDate: Date, endDate: Date) {
    const [salaries, incomes, expenses, borrowed, lent, settings] = await Promise.all([
      this.prisma.salaryRecord.findMany({
        where: { userId, deletedAt: null, expectedDate: { gte: startDate, lte: endDate } },
        orderBy: { expectedDate: 'asc' },
      }),
      this.prisma.incomeRecord.findMany({
        where: { userId, deletedAt: null, receivedDate: { gte: startDate, lte: endDate } },
      }),
      this.prisma.expense.findMany({
        where: { userId, deletedAt: null, transactionDate: { gte: startDate, lte: endDate } },
        include: { category: true },
        orderBy: { transactionDate: 'asc' },
      }),
      this.prisma.borrowedLoan.findMany({
        where: { userId, deletedAt: null },
        include: { repayments: true },
      }),
      this.prisma.lentRecord.findMany({
        where: { userId, deletedAt: null },
        include: { collections: true },
      }),
      this.prisma.userSetting.findUnique({ where: { userId } }),
    ]);

    const totalSalary = salaries
      .filter((s) => s.status === SalaryStatus.RECEIVED)
      .reduce((sum, s) => sum + Number(s.receivedAmount ?? s.expectedAmount), 0);
    const totalAdditionalIncome = incomes.reduce((sum, i) => sum + Number(i.amount), 0);
    const totalIncome = totalSalary + totalAdditionalIncome;
    const totalExpenses = expenses.reduce((sum, e) => sum + Number(e.amount), 0);
    const outstandingBorrowed = borrowed.reduce((sum, b) => sum + Number(b.outstandingBalance), 0);
    const outstandingLent = lent.reduce((sum, l) => sum + Number(l.remainingBalance), 0);

    return {
      currencySymbol: settings?.currencySymbol ?? '₹',
      summary: {
        totalIncome,
        totalExpenses,
        netBalance: totalIncome - totalExpenses,
        outstandingBorrowed,
        outstandingLent,
      },
      salaries,
      incomes,
      expenses,
      borrowed,
      lent,
    };
  }

  async generatePdfBuffer(
    userId: string,
    reportType: string,
    startDate: Date,
    endDate: Date,
  ): Promise<Buffer> {
    const data = await this.getReportData(userId, startDate, endDate);
    const timeZone = await userTimeZone(this.prisma, userId);
    const fileName = `fintrack_${reportType}_${Date.now()}.pdf`;

    await this.prisma.reportGenerationHistory.create({
      data: { userId, reportType, format: 'PDF', startDate, endDate, fileName },
    });

    return new Promise((resolve, reject) => {
      const doc = new PDFDocument({ margin: 40 });
      const chunks: Buffer[] = [];
      doc.on('data', (chunk: Buffer) => chunks.push(chunk));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);

      doc.fontSize(20).fillColor('#0F766E').text('FinTrack Personal Finance Report');
      doc.fontSize(10).fillColor('#475569').text(`Report Type: ${reportType}`);
      doc.text(`Generated: ${zonedDay(new Date(), timeZone)}`);
      doc.text(`Period: ${zonedDay(startDate, timeZone)} to ${zonedDay(endDate, timeZone)}`);
      doc.moveDown();

      doc.fontSize(14).fillColor('#0F172A').text('Financial Summary');
      doc.fontSize(11);
      doc.text(`Total Income: ${data.currencySymbol}${data.summary.totalIncome.toFixed(2)}`);
      doc.text(`Total Expenses: ${data.currencySymbol}${data.summary.totalExpenses.toFixed(2)}`);
      doc.text(`Net Balance: ${data.currencySymbol}${data.summary.netBalance.toFixed(2)}`);
      doc.text(`Outstanding Borrowed: ${data.currencySymbol}${data.summary.outstandingBorrowed.toFixed(2)}`);
      doc.text(`Outstanding Lent: ${data.currencySymbol}${data.summary.outstandingLent.toFixed(2)}`);
      doc.moveDown();

      doc.fontSize(14).text('Expenses');
      doc.fontSize(10);
      for (const exp of data.expenses.slice(0, 50)) {
        doc.text(
          `${zonedDay(exp.transactionDate, timeZone)} | ${exp.category.name} | ${exp.description} | ${data.currencySymbol}${Number(exp.amount).toFixed(2)}`,
        );
      }

      doc.end();
    });
  }

  async generateExcelBuffer(
    userId: string,
    reportType: string,
    startDate: Date,
    endDate: Date,
  ): Promise<Buffer> {
    const data = await this.getReportData(userId, startDate, endDate);
    const timeZone = await userTimeZone(this.prisma, userId);
    const fileName = `fintrack_${reportType}_${Date.now()}.xlsx`;

    await this.prisma.reportGenerationHistory.create({
      data: { userId, reportType, format: 'EXCEL', startDate, endDate, fileName },
    });

    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'FinTrack';

    const summarySheet = workbook.addWorksheet('Summary');
    summarySheet.columns = [
      { header: 'Metric', key: 'metric', width: 28 },
      { header: 'Amount', key: 'amount', width: 20 },
    ];
    summarySheet.addRows([
      { metric: 'Total Income', amount: data.summary.totalIncome },
      { metric: 'Total Expenses', amount: data.summary.totalExpenses },
      { metric: 'Net Balance', amount: data.summary.netBalance },
      { metric: 'Outstanding Borrowed', amount: data.summary.outstandingBorrowed },
      { metric: 'Outstanding Lent', amount: data.summary.outstandingLent },
    ]);

    const expSheet = workbook.addWorksheet('Expenses');
    expSheet.columns = [
      { header: 'Date', key: 'date', width: 15 },
      { header: 'Category', key: 'category', width: 20 },
      { header: 'Description', key: 'description', width: 35 },
      { header: 'Amount', key: 'amount', width: 15 },
    ];
    for (const exp of data.expenses) {
      expSheet.addRow({
        date: zonedDay(exp.transactionDate, timeZone),
        category: exp.category.name,
        description: exp.description,
        amount: Number(exp.amount),
      });
    }
    expSheet.autoFilter = 'A1:D1';

    const borrowedSheet = workbook.addWorksheet('Borrowed');
    borrowedSheet.columns = [
      { header: 'Person', key: 'person', width: 22 },
      { header: 'Original', key: 'original', width: 15 },
      { header: 'Repaid', key: 'repaid', width: 15 },
      { header: 'Outstanding', key: 'outstanding', width: 15 },
      { header: 'Status', key: 'status', width: 18 },
    ];
    for (const b of data.borrowed) {
      borrowedSheet.addRow({
        person: b.personName,
        original: Number(b.originalAmount),
        repaid: Number(b.totalRepaid),
        outstanding: Number(b.outstandingBalance),
        status: b.status,
      });
    }

    const lentSheet = workbook.addWorksheet('Lent');
    lentSheet.columns = [
      { header: 'Person', key: 'person', width: 22 },
      { header: 'Original', key: 'original', width: 15 },
      { header: 'Collected', key: 'collected', width: 15 },
      { header: 'Remaining', key: 'remaining', width: 15 },
      { header: 'Status', key: 'status', width: 18 },
    ];
    for (const l of data.lent) {
      lentSheet.addRow({
        person: l.personName,
        original: Number(l.originalAmount),
        collected: Number(l.totalCollected),
        remaining: Number(l.remainingBalance),
        status: l.status,
      });
    }

    const arrayBuffer = await workbook.xlsx.writeBuffer();
    return Buffer.from(arrayBuffer);
  }

  async getAnnualTaxSummary(userId: string, financialYear?: number) {
    const timeZone = await userTimeZone(this.prisma, userId);
    const today = zonedDate(new Date(), timeZone);
    const financialYearStart = financialYear || (today.month >= 4 ? today.year : today.year - 1);
    const { start, end } = monthRange(financialYearStart, 4, timeZone, 12); // April 1 to March 31

    const [salaries, expenses] = await Promise.all([
      this.prisma.salaryRecord.findMany({
        where: { userId, deletedAt: null, expectedDate: { gte: start, lte: end } },
      }),
      this.prisma.expense.findMany({
        where: { userId, deletedAt: null, transactionDate: { gte: start, lte: end } },
        include: { category: true },
      }),
    ]);

    const grossSalary = salaries.reduce((s, r) => s + Number(r.grossAmount ?? r.expectedAmount), 0);
    const tdsDeducted = salaries.reduce((s, r) => s + Number(r.taxDeduction ?? 0), 0);
    const pf80C = salaries.reduce((s, r) => s + Number(r.pfDeduction ?? 0), 0);
    const medical80D = expenses
      .filter((e) => e.category.name.toLowerCase() === 'medical')
      .reduce((s, e) => s + Number(e.amount), 0);
    const education = expenses
      .filter((e) => e.category.name.toLowerCase() === 'education')
      .reduce((s, e) => s + Number(e.amount), 0);
    const rentHra = expenses
      .filter((e) => e.category.name.toLowerCase() === 'rent')
      .reduce((s, e) => s + Number(e.amount), 0);

    return {
      financialYear: `FY ${financialYearStart}-${financialYearStart + 1}`,
      grossSalary,
      tdsDeducted,
      pf80C,
      medical80D,
      education,
      rentHra,
    };
  }
}

@ApiTags('Reports')
@ApiBearerAuth()
@Controller('reports')
export class ReportsController {
  constructor(private readonly reportsService: ReportsService) {}

  @Get('preview')
  @ApiOperation({ summary: 'Preview calculated financial report data' })
  async preview(
    @CurrentUser('userId') userId: string,
    @Query('startDate') startDate: string,
    @Query('endDate') endDate: string,
  ) {
    const { start, end } = await this.reportsService.resolveRange(userId, startDate, endDate);
    return this.reportsService.getReportData(userId, start, end);
  }

  @Get('export/pdf')
  @ApiOperation({ summary: 'Generate and download PDF financial report' })
  async exportPdf(
    @CurrentUser('userId') userId: string,
    @Query('reportType') reportType = 'complete_statement',
    @Query('startDate') startDate: string,
    @Query('endDate') endDate: string,
    @Res() res: Response,
  ) {
    const { start, end } = await this.reportsService.resolveRange(userId, startDate, endDate);
    const buffer = await this.reportsService.generatePdfBuffer(userId, reportType, start, end);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="fintrack_${reportType}.pdf"`);
    res.send(buffer);
  }

  @Get('export/excel')
  @ApiOperation({ summary: 'Generate and download Excel (.xlsx) financial report' })
  async exportExcel(
    @CurrentUser('userId') userId: string,
    @Query('reportType') reportType = 'complete_statement',
    @Query('startDate') startDate: string,
    @Query('endDate') endDate: string,
    @Res() res: Response,
  ) {
    const { start, end } = await this.reportsService.resolveRange(userId, startDate, endDate);
    const buffer = await this.reportsService.generateExcelBuffer(userId, reportType, start, end);
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    res.setHeader('Content-Disposition', `attachment; filename="fintrack_${reportType}.xlsx"`);
    res.send(buffer);
  }

  @Get('tax-summary')
  @ApiOperation({ summary: 'Get Annual Tax & 80C/80D/HRA deduction summary' })
  taxSummary(
    @CurrentUser('userId') userId: string,
    @Query('financialYear') financialYear?: string,
  ) {
    return this.reportsService.getAnnualTaxSummary(userId, Number(financialYear) || undefined);
  }
}

@Module({
  controllers: [ReportsController],
  providers: [ReportsService],
  exports: [ReportsService],
})
export class ReportsModule {}
