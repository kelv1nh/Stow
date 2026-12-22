import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, Min } from 'class-validator';

export const LEADERBOARD_SORTS = ['balance', 'streak', 'improved'] as const;
export type LeaderboardSort = (typeof LEADERBOARD_SORTS)[number];

export const LEADERBOARD_TIMEFRAMES = ['week', 'month', 'year', 'all'] as const;
export type LeaderboardTimeframe = (typeof LEADERBOARD_TIMEFRAMES)[number];

export class SavingsLeaderboardQueryDto {
  @ApiPropertyOptional({
    enum: LEADERBOARD_SORTS,
    default: 'balance',
    description:
      'balance: total balance; streak: deposit consistency (longest streak); improved: balance growth',
  })
  @IsOptional()
  @IsIn(LEADERBOARD_SORTS)
  sort?: LeaderboardSort = 'balance';

  @ApiPropertyOptional({
    enum: LEADERBOARD_TIMEFRAMES,
    default: 'all',
    description:
      'week, month or year limit the ranking to savers active in that window (for improved, the growth window). all = no limit.',
  })
  @IsOptional()
  @IsIn(LEADERBOARD_TIMEFRAMES)
  timeframe?: LeaderboardTimeframe = 'all';

  @ApiPropertyOptional({ default: 1, minimum: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number = 1;
}
