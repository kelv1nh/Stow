import { Injectable } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, IsNull, Repository } from 'typeorm';
import { CacheService } from '../cache/cache.service';
import { SavingsAccount } from '../savings/entities/savings-account.entity';
import { User } from '../users/entities/user.entity';
import { UserPreferences } from '../users/entities/user-preferences.entity';
import {
  SavingsStreak,
  StreakPeriod,
} from '../savings-streak/entities/savings-streak.entity';
import { ContractEventStatus } from '../indexer/entities/contract-event.entity';
import {
  LeaderboardSort,
  LeaderboardTimeframe,
} from './dto/savings-leaderboard-query.dto';

export const LEADERBOARD_PAGE_SIZE = 20;
const CACHE_TTL_SECONDS = 300;
/** Growth is measured over the last month when the timeframe is "all". */
const IMPROVED_FALLBACK_DAYS = 30;
const TIMEFRAME_DAYS: Record<LeaderboardTimeframe, number | null> = {
  week: 7,
  month: 30,
  year: 365,
  all: null,
};
/** Owner address of a balance-changing event, whichever key the emitter used. */
const OWNER_SQL = `COALESCE(e.data->>'owner', e.data->>'user', e.data->>'account')`;

export interface SavingsLeaderboardEntry {
  rank: number;
  user_id: string;
  username: string | null;
  avatar_url: string | null;
  /** Total flexible balance in stroops. */
  total_balance: string;
  current_streak: number;
  longest_streak: number;
  /** Balance growth over the window, in percent. Set only for `improved`. */
  growth_percent: number | null;
}

export interface SavingsLeaderboardPage {
  sort: LeaderboardSort;
  timeframe: LeaderboardTimeframe;
  page: number;
  page_size: number;
  total: number;
  total_pages: number;
  entries: SavingsLeaderboardEntry[];
}

interface Candidate {
  user: User;
  owner: string;
  balance: bigint;
  current_streak: number;
  longest_streak: number;
}

@Injectable()
export class SavingsLeaderboardService {
  constructor(
    @InjectRepository(SavingsAccount)
    private readonly accountRepo: Repository<SavingsAccount>,
    @InjectRepository(User)
    private readonly userRepo: Repository<User>,
    @InjectRepository(UserPreferences)
    private readonly prefsRepo: Repository<UserPreferences>,
    @InjectRepository(SavingsStreak)
    private readonly streakRepo: Repository<SavingsStreak>,
    @InjectDataSource()
    private readonly dataSource: DataSource,
    private readonly cache: CacheService,
  ) {}

  /**
   * Ranked page of savers. Results are cached per sort/timeframe/page for
   * five minutes, so the ranking is recomputed at most once per window.
   */
  async getLeaderboard(
    sort: LeaderboardSort,
    timeframe: LeaderboardTimeframe,
    page: number,
  ): Promise<SavingsLeaderboardPage> {
    return this.cache.wrap(
      `savings-leaderboard:${sort}:${timeframe}:${page}`,
      () => this.compute(sort, timeframe, page),
      CACHE_TTL_SECONDS,
    );
  }

  private async compute(
    sort: LeaderboardSort,
    timeframe: LeaderboardTimeframe,
    page: number,
  ): Promise<SavingsLeaderboardPage> {
    const candidates = await this.loadCandidates();
    const owners = candidates.map((c) => c.owner);

    let ranked: SavingsLeaderboardEntry[];
    if (sort === 'improved') {
      ranked = await this.rankImproved(candidates, owners, timeframe);
    } else {
      const active = await this.filterActive(owners, timeframe);
      const pool = candidates.filter((c) => active.has(c.owner));
      ranked = pool
        .sort((a, b) => compareCandidates(sort, a, b))
        .map((c) => toEntry(c, null));
    }

    ranked.forEach((entry, index) => (entry.rank = index + 1));
    const start = (page - 1) * LEADERBOARD_PAGE_SIZE;
    return {
      sort,
      timeframe,
      page,
      page_size: LEADERBOARD_PAGE_SIZE,
      total: ranked.length,
      total_pages: Math.ceil(ranked.length / LEADERBOARD_PAGE_SIZE),
      entries: ranked.slice(start, start + LEADERBOARD_PAGE_SIZE),
    };
  }

  /** Users with a non-zero balance who have not opted out and are not banned. */
  private async loadCandidates(): Promise<Candidate[]> {
    const accounts = await this.accountRepo.find({
      where: { archived_at: IsNull() },
    });
    const funded = accounts.filter((a) => BigInt(a.balance || '0') > 0n);
    if (funded.length === 0) return [];

    const owners = funded.map((a) => a.owner);
    const users = await this.userRepo.find({
      where: { stellar_address: In(owners), is_banned: false },
    });
    if (users.length === 0) return [];
    const userIds = users.map((u) => u.id);
    const optedOut = new Set(
      (
        await this.prefsRepo.find({
          where: { userId: In(userIds), show_on_leaderboard: false },
          select: ['userId'],
        })
      ).map((p) => p.userId),
    );
    const streaks = new Map(
      (
        await this.streakRepo.find({
          where: { user_id: In(userIds), period: StreakPeriod.DAILY },
        })
      ).map((s) => [s.user_id, s]),
    );
    const balances = new Map(funded.map((a) => [a.owner, BigInt(a.balance)]));

    return users
      .filter((u) => !optedOut.has(u.id))
      .map((user) => {
        const streak = streaks.get(user.id);
        return {
          user,
          owner: user.stellar_address,
          balance: balances.get(user.stellar_address) ?? 0n,
          current_streak: streak?.current_streak ?? 0,
          longest_streak: streak?.longest_streak ?? 0,
        };
      });
  }

  /** Owners with a deposit inside the timeframe (all owners for "all"). */
  private async filterActive(
    owners: string[],
    timeframe: LeaderboardTimeframe,
  ): Promise<Set<string>> {
    const days = TIMEFRAME_DAYS[timeframe];
    if (days === null || owners.length === 0) {
      return new Set(owners);
    }
    const rows: { owner: string }[] = await this.dataSource.query(
      `SELECT DISTINCT ${OWNER_SQL} AS owner
         FROM contract_events e
        WHERE e.event_type = 'deposit'
          AND e.status = $1
          AND e.created_at >= $2
          AND ${OWNER_SQL} = ANY($3)`,
      [ContractEventStatus.PROCESSED, since(days), owners],
    );
    return new Set(rows.map((r) => r.owner));
  }

  /**
   * Growth from the balance at the start of the window to the current
   * balance. Savers with no balance at the start have no percentage growth
   * and are not ranked.
   */
  private async rankImproved(
    candidates: Candidate[],
    owners: string[],
    timeframe: LeaderboardTimeframe,
  ): Promise<SavingsLeaderboardEntry[]> {
    const days = TIMEFRAME_DAYS[timeframe] ?? IMPROVED_FALLBACK_DAYS;
    const rows: { owner: string; balance: string }[] =
      owners.length === 0
        ? []
        : await this.dataSource.query(
            `SELECT DISTINCT ON (${OWNER_SQL}) ${OWNER_SQL} AS owner,
                    e.data->>'new_balance' AS balance
               FROM contract_events e
              WHERE e.event_type IN ('deposit', 'withdraw')
                AND e.status = $1
                AND e.created_at < $2
                AND ${OWNER_SQL} = ANY($3)
              ORDER BY ${OWNER_SQL}, e.created_at DESC`,
            [ContractEventStatus.PROCESSED, since(days), owners],
          );
    const baseline = new Map(
      rows.map((r) => [r.owner, BigInt(r.balance ?? '0')]),
    );

    return candidates
      .map((c) => {
        const start = baseline.get(c.owner) ?? 0n;
        if (start <= 0n || c.balance <= start) return null;
        const growth = (Number(c.balance - start) / Number(start)) * 100;
        return toEntry(c, Math.round(growth * 100) / 100);
      })
      .filter((e): e is SavingsLeaderboardEntry => e !== null)
      .sort(
        (a, b) =>
          (b.growth_percent ?? 0) - (a.growth_percent ?? 0) ||
          a.user_id.localeCompare(b.user_id),
      );
  }
}

function since(days: number): Date {
  return new Date(Date.now() - days * 24 * 60 * 60 * 1000);
}

function compareCandidates(
  sort: 'balance' | 'streak',
  a: Candidate,
  b: Candidate,
): number {
  if (sort === 'streak') {
    return (
      b.longest_streak - a.longest_streak ||
      b.current_streak - a.current_streak ||
      (a.balance === b.balance ? 0 : a.balance > b.balance ? -1 : 1) ||
      a.user.id.localeCompare(b.user.id)
    );
  }
  return (
    (a.balance === b.balance ? 0 : a.balance > b.balance ? -1 : 1) ||
    a.user.id.localeCompare(b.user.id)
  );
}

function toEntry(c: Candidate, growth: number | null): SavingsLeaderboardEntry {
  return {
    rank: 0,
    user_id: c.user.id,
    username: c.user.username ?? null,
    avatar_url: c.user.avatar_url ?? null,
    total_balance: c.balance.toString(),
    current_streak: c.current_streak,
    longest_streak: c.longest_streak,
    growth_percent: growth,
  };
}
