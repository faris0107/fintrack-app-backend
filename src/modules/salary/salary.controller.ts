import { Body, Controller, Delete, Get, Headers, Param, Post, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import {
  ConfirmSalaryDto,
  CreateIncomeDto,
  CreateSalaryDto,
  UpdateIncomeDto,
  UpdateSalaryDto,
} from './dto/salary.dto';
import { SalaryService } from './salary.service';

@ApiTags('Salary & Income')
@ApiBearerAuth()
@Controller('salary')
export class SalaryController {
  constructor(private readonly salaryService: SalaryService) {}

  @Get()
  @ApiOperation({ summary: 'List salary records and additional income' })
  list(@CurrentUser('userId') userId: string) {
    return this.salaryService.list(userId);
  }

  @Post()
  @ApiOperation({ summary: 'Create expected salary record (requires manual confirmation when received)' })
  create(
    @CurrentUser('userId') userId: string,
    @Body() dto: CreateSalaryDto,
    @Headers('x-idempotency-key') idempotencyKey?: string,
  ) {
    return this.salaryService.create(userId, dto, idempotencyKey);
  }

  @Put(':id')
  @ApiOperation({ summary: 'Update salary record' })
  update(@CurrentUser('userId') userId: string, @Param('id') id: string, @Body() dto: UpdateSalaryDto) {
    return this.salaryService.update(userId, id, dto);
  }

  @Post(':id/confirm')
  @ApiOperation({ summary: 'Confirm salary received with actual date and optional edited amount' })
  confirm(
    @CurrentUser('userId') userId: string,
    @Param('id') id: string,
    @Body() dto: ConfirmSalaryDto,
  ) {
    return this.salaryService.confirmReceived(userId, id, dto);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Soft delete a salary record' })
  remove(@CurrentUser('userId') userId: string, @Param('id') id: string) {
    return this.salaryService.remove(userId, id);
  }

  @Post('income')
  @ApiOperation({ summary: 'Record bonus, incentive, or additional income' })
  addIncome(
    @CurrentUser('userId') userId: string,
    @Body() dto: CreateIncomeDto,
    @Headers('x-idempotency-key') idempotencyKey?: string,
  ) {
    return this.salaryService.addIncome(userId, dto, idempotencyKey);
  }

  @Put('income/:id')
  @ApiOperation({ summary: 'Update an additional income record' })
  updateIncome(@CurrentUser('userId') userId: string, @Param('id') id: string, @Body() dto: UpdateIncomeDto) {
    return this.salaryService.updateIncome(userId, id, dto);
  }

  @Delete('income/:id')
  @ApiOperation({ summary: 'Soft delete an additional income record' })
  removeIncome(@CurrentUser('userId') userId: string, @Param('id') id: string) {
    return this.salaryService.removeIncome(userId, id);
  }

  @Get('history')
  @ApiOperation({ summary: 'Get salary history' })
  history(@CurrentUser('userId') userId: string) {
    return this.salaryService.history(userId);
  }
}
