import { Module } from '@nestjs/common';
import { AdminController } from './admin/admin.controller';
import { AuthModule } from './auth/auth.module';
import { InfraModule } from './common/infra.module';
import { GameGateway } from './game/game.gateway';
import { GameService } from './game/game.service';
import { PresenceService } from './game/presence.service';
import { RealtimeService } from './game/realtime.service';
import { ResultsService } from './game/results.service';
import { HealthController } from './health.controller';
import { AiReviewService } from './history/ai-review.service';
import { HistoryController } from './history/history.controller';
import { ReviewService } from './history/review.service';
import { QuestionBankService } from './questions/question-bank.service';
import { RoomsController } from './rooms/rooms.controller';
import { SeedService } from './db/seed.service';

@Module({
  imports: [InfraModule, AuthModule],
  controllers: [HealthController, RoomsController, HistoryController, AdminController],
  providers: [SeedService, RealtimeService, PresenceService, ResultsService, QuestionBankService, GameService, GameGateway, ReviewService, AiReviewService],
})
export class AppModule {}
