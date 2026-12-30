import { Module } from '@nestjs/common';
import { LentController } from './lent.controller';
import { LentService } from './lent.service';

@Module({
  controllers: [LentController],
  providers: [LentService],
  exports: [LentService],
})
export class LentModule {}
