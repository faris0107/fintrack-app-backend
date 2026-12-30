import { Body, Controller, Delete, Get, Param, Post, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { CreateReminderDto, UpdateNotificationPreferencesDto } from './dto/reminder.dto';
import { RemindersService } from './reminders.service';

@ApiTags('Reminders & Notification Preferences')
@ApiBearerAuth()
@Controller('reminders')
export class RemindersController {
  constructor(private readonly remindersService: RemindersService) {}

  @Get()
  @ApiOperation({ summary: 'List scheduled reminders' })
  list(@CurrentUser('userId') userId: string) {
    return this.remindersService.list(userId);
  }

  @Post()
  @ApiOperation({ summary: 'Create a custom reminder' })
  create(@CurrentUser('userId') userId: string, @Body() dto: CreateReminderDto) {
    return this.remindersService.create(userId, dto);
  }

  @Post(':id/snooze')
  @ApiOperation({ summary: 'Snooze a reminder' })
  snooze(
    @CurrentUser('userId') userId: string,
    @Param('id') id: string,
    @Body('minutes') minutes?: number,
  ) {
    return this.remindersService.snooze(userId, id, minutes ?? 60);
  }

  @Post(':id/complete')
  @ApiOperation({ summary: 'Mark reminder as completed' })
  complete(@CurrentUser('userId') userId: string, @Param('id') id: string) {
    return this.remindersService.complete(userId, id);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Delete a reminder' })
  remove(@CurrentUser('userId') userId: string, @Param('id') id: string) {
    return this.remindersService.remove(userId, id);
  }

  @Get('preferences')
  @ApiOperation({ summary: 'Get notification & alarm sound preferences' })
  getPreferences(@CurrentUser('userId') userId: string) {
    return this.remindersService.getPreferences(userId);
  }

  @Put('preferences')
  @ApiOperation({ summary: 'Update notification & alarm sound preferences' })
  updatePreferences(
    @CurrentUser('userId') userId: string,
    @Body() dto: UpdateNotificationPreferencesDto,
  ) {
    return this.remindersService.updatePreferences(userId, dto);
  }
}
