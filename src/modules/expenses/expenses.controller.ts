import { Body, Controller, Delete, Get, Headers, Param, Post, Put, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { CreateCategoryDto, CreateExpenseDto, UpdateExpenseDto } from './dto/expense.dto';
import { ExpensesService } from './expenses.service';

@ApiTags('Expenses')
@ApiBearerAuth()
@Controller('expenses')
export class ExpensesController {
  constructor(private readonly expensesService: ExpensesService) {}

  @Get()
  @ApiOperation({ summary: 'List expenses with optional filters; pass limit to get them in pages' })
  list(
    @CurrentUser('userId') userId: string,
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
    @Query('categoryId') categoryId?: string,
    @Query('search') search?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.expensesService.list(userId, {
      startDate,
      endDate,
      categoryId,
      search,
      page: Number(page) || 1,
      limit: Number(limit) || undefined,
    });
  }

  @Post()
  @ApiOperation({ summary: 'Add daily expense and evaluate monthly/category budget alerts' })
  create(
    @CurrentUser('userId') userId: string,
    @Body() dto: CreateExpenseDto,
    @Headers('x-idempotency-key') idempotencyKey?: string,
  ) {
    return this.expensesService.create(userId, dto, idempotencyKey);
  }

  @Put(':id')
  @ApiOperation({ summary: 'Update expense' })
  update(@CurrentUser('userId') userId: string, @Param('id') id: string, @Body() dto: UpdateExpenseDto) {
    return this.expensesService.update(userId, id, dto);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Soft delete expense' })
  remove(@CurrentUser('userId') userId: string, @Param('id') id: string) {
    return this.expensesService.remove(userId, id);
  }

  @Get('categories')
  @ApiOperation({ summary: 'List default and custom expense categories' })
  listCategories(@CurrentUser('userId') userId: string) {
    return this.expensesService.listCategories(userId);
  }

  @Get('check-warnings')
  @ApiOperation({ summary: 'Check duplicate & anomaly spend warnings before saving' })
  checkWarnings(
    @CurrentUser('userId') userId: string,
    @Query('categoryId') categoryId: string,
    @Query('amount') amount: number,
  ) {
    return this.expensesService.checkWarnings(userId, categoryId, Number(amount));
  }

  @Post('categories')
  @ApiOperation({ summary: 'Create a custom expense category' })
  createCategory(@CurrentUser('userId') userId: string, @Body() dto: CreateCategoryDto) {
    return this.expensesService.createCategory(userId, dto);
  }
}
