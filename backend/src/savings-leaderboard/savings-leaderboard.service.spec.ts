import { SavingsLeaderboardService } from './savings-leaderboard.service';

describe('SavingsLeaderboardService', () => {
  const users = Array.from({ length: 25 }, (_, i) => ({
    id: `user-${String(i).padStart(2, '0')}`,
    stellar_address: `G${i}`,
    username: `saver${i}`,
    avatar_url: null,
    is_banned: false,
  }));
  // Balance of user i is (i + 1) * 1000 stroops, so user-24 is first.
  const accounts = users.map((u, i) => ({
    owner: u.stellar_address,
    balance: String((i + 1) * 1000),
    archived_at: null,
  }));

  let optedOut: string[];
  let activeOwners: string[];
  let service: SavingsLeaderboardService;

  beforeEach(() => {
    optedOut = [];
    activeOwners = users.map((u) => u.stellar_address);

    const accountRepo = { find: jest.fn().mockResolvedValue(accounts) };
    // Every fixture user is funded and not banned, so all of them match.
    const userRepo = { find: jest.fn().mockResolvedValue(users) };
    const prefsRepo = {
      find: jest
        .fn()
        .mockImplementation(async () => optedOut.map((id) => ({ userId: id }))),
    };
    const streakRepo = { find: jest.fn().mockResolvedValue([]) };
    const dataSource = {
      query: jest.fn().mockImplementation(async (sql: string) => {
        if (sql.includes('DISTINCT ') && !sql.includes('DISTINCT ON')) {
          return activeOwners.map((owner) => ({ owner }));
        }
        return [];
      }),
    };
    const cache = {
      wrap: jest.fn((_k: string, f: () => Promise<unknown>) => f()),
    };

    service = new SavingsLeaderboardService(
      accountRepo as never,
      userRepo as never,
      prefsRepo as never,
      streakRepo as never,
      dataSource as never,
      cache as never,
    );
  });

  it('ranks savers by total balance, highest first, with 20 per page', async () => {
    const page1 = await service.getLeaderboard('balance', 'all', 1);

    expect(page1.total).toBe(25);
    expect(page1.total_pages).toBe(2);
    expect(page1.entries).toHaveLength(20);
    expect(page1.entries[0]).toMatchObject({
      rank: 1,
      user_id: 'user-24',
      total_balance: '25000',
    });
    expect(page1.entries[19].rank).toBe(20);

    const page2 = await service.getLeaderboard('balance', 'all', 2);
    expect(page2.entries).toHaveLength(5);
    expect(page2.entries[0].rank).toBe(21);
  });

  it('leaves out users who opted out of the leaderboard', async () => {
    optedOut = ['user-24'];

    const page = await service.getLeaderboard('balance', 'all', 1);

    expect(page.total).toBe(24);
    expect(page.entries[0].user_id).toBe('user-23');
  });

  it('only includes savers active in the timeframe when a window is set', async () => {
    activeOwners = ['G0', 'G5'];

    const page = await service.getLeaderboard('balance', 'week', 1);

    expect(page.total).toBe(2);
    expect(page.entries.map((e) => e.user_id)).toEqual(['user-05', 'user-00']);
  });
});
