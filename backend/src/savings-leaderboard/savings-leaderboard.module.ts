import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { SavingsAccount } from '../savings/entities/savings-account.entity';
import { SavingsStreak } from '../savings-streak/entities/savings-streak.entity';
import { User } from '../users/entities/user.entity';
import { UserPreferences } from '../users/entities/user-preferences.entity';
import { SavingsLeaderboardController } from './savings-leaderboard.controller';
import { SavingsLeaderboardService } from './savings-leaderboard.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      SavingsAccount,
      SavingsStreak,
      User,
      UserPreferences,
    ]),
  ],
  controllers: [SavingsLeaderboardController],
  providers: [SavingsLeaderboardService],
})
export class SavingsLeaderboardModule {}
