import { Module } from '@nestjs/common';
import { HistoryController, HistoryService } from './history.controller';

@Module({
  controllers: [HistoryController],
  providers: [HistoryService],
})
export class HistoryModule {}
