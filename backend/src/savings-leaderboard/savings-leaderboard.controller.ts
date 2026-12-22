import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import {
  SavingsLeaderboardPage,
  SavingsLeaderboardService,
} from './savings-leaderboard.service';
import { SavingsLeaderboardQueryDto } from './dto/savings-leaderboard-query.dto';

@ApiTags('leaderboard')
@Controller('leaderboard')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
export class SavingsLeaderboardController {
  constructor(private readonly leaderboard: SavingsLeaderboardService) {}

  @Get('savings')
  @ApiOperation({
    summary:
      'Savings leaderboard, 20 per page. Users who opted out (preferences.show_on_leaderboard = false) are excluded.',
  })
  async getSavingsLeaderboard(
    @Query() query: SavingsLeaderboardQueryDto,
  ): Promise<SavingsLeaderboardPage> {
    return this.leaderboard.getLeaderboard(
      query.sort ?? 'balance',
      query.timeframe ?? 'all',
      Number(query.page ?? 1),
    );
  }
}
