// cloudflare/src/accountsDb.js
// 帳號資料與戰績，存在 Durable Object 內建的 SQLite。免費方案每天只能寫 100,000 列，超過時整個伺服器當天無法啟動，
// 所以帳號功能有自己的每日上限。帳號編號與 sub 不可進任何紀錄。

export const DAILY_WRITE_LIMIT = 20_000; // 以 rowsWritten 計，含索引；重新啟動會重新計算，只是防止異常
export const MAX_ACCOUNTS = 5000;
export const RENAMES_PER_DAY = 30; // 每個帳號；否則一個人連續改名就能用完全站的額度
export const PROFILE_READS_PER_DAY = 200; // 每個帳號；讀取額度用完和寫入一樣，整個伺服器當天無法啟動
export const RECENT_GAMES = 20; // 每個帳號保留的場數，之後循環覆寫
const CREATE_ROWS = 2; // 資料列與 sub 的唯一索引
const RENAME_ROWS = 1;
const RECORD_ROWS = 4; // 兩人的總計與結果各一列
const TAIPEI_MS = 8 * 3_600_000;

/**
 * 所有失敗都只記錄、不丟出例外：資料庫出錯不可影響比賽。
 * @param {object} options
 * @param {{ exec: Function }} options.sql ctx.storage.sql
 * @param {(run: () => any) => any} options.transaction ctx.storage.transactionSync；丟出例外時全部復原
 * @param {(line: string) => void} options.log
 * @param {() => Date} [options.now]
 * @param {number} [options.dailyWriteLimit]
 * @param {number} [options.maxAccounts]
 */
export function createAccountsDb({ sql, transaction, log, now = () => new Date(), dailyWriteLimit = DAILY_WRITE_LIMIT, maxAccounts = MAX_ACCOUNTS }) {
  let total = null; // 帳號數；null 表示還沒建表。只在啟動後數一次，之後自己加減
  let day = '';
  let written = 0;
  let hasWarned = false;
  const renames = new Map(); // 帳號編號 → 今天寫入過幾次改名
  const reads = new Map(); // 帳號編號 → 今天讀過幾次個人頁面

  const prepare = () => {
    if (total !== null) return;
    sql.exec(`CREATE TABLE IF NOT EXISTS accounts (
      id TEXT PRIMARY KEY, sub TEXT NOT NULL UNIQUE, name TEXT, created_day TEXT NOT NULL,
      wins INTEGER NOT NULL DEFAULT 0, losses INTEGER NOT NULL DEFAULT 0, draws INTEGER NOT NULL DEFAULT 0,
      runs_for INTEGER NOT NULL DEFAULT 0, runs_against INTEGER NOT NULL DEFAULT 0
    ) WITHOUT ROWID`);
    // 對手只存帳號編號，暱稱讀取時查：對手刪除帳號時不必改別人的資料
    sql.exec(`CREATE TABLE IF NOT EXISTS results (
      account_id TEXT NOT NULL, slot INTEGER NOT NULL, day TEXT NOT NULL,
      score INTEGER NOT NULL, opponent_score INTEGER NOT NULL, opponent_id TEXT NOT NULL,
      PRIMARY KEY (account_id, slot)
    ) WITHOUT ROWID`);
    total = sql.exec('SELECT COUNT(*) AS total FROM accounts').one().total;
  };

  // 每日上限以 UTC 換日，與 Cloudflare 的額度一致
  const rollDay = () => {
    const today = now().toISOString().slice(0, 10);
    if (today === day) return;
    day = today;
    written = 0;
    hasWarned = false;
    renames.clear();
    reads.clear();
  };
  const canWrite = (rows) => {
    rollDay();
    if (written + rows <= dailyWriteLimit) return true;
    if (!hasWarned) log('帳號功能已達每日寫入上限');
    hasWarned = true;
    return false;
  };
  const write = (query, ...values) => {
    rollDay();
    written += sql.exec(query, ...values).rowsWritten;
  };

  // 日期只存到日，以台灣時間為準
  const today = () => new Date(now().getTime() + TAIPEI_MS).toISOString().slice(0, 10);

  const attempt = (fallback, action) => {
    try {
      prepare();
      return action();
    } catch (err) {
      log(`帳號資料庫失敗：${err.message}`);
      return fallback;
    }
  };

  return {
    /** 取得或建立帳號，回傳帳號編號；到上限或失敗時回傳 null */
    signIn: (sub) => attempt(null, () => {
      const [row] = sql.exec('SELECT id FROM accounts WHERE sub = ?', sub).toArray();
      if (row) return row.id;
      if (total >= maxAccounts) {
        log('帳號數已達上限');
        return null;
      }
      if (!canWrite(CREATE_ROWS)) return null;
      const id = crypto.randomUUID();
      write('INSERT INTO accounts (id, sub, created_day) VALUES (?, ?, ?)', id, sub, today());
      total += 1;
      return id;
    }),

    // 資料庫裡 name 是 NULL 表示從沒取過，空字串表示清空過；空字串只留在這個檔案裡，對外都是 null
    /** @returns {{ id: string, name: string | null, named: boolean } | null} 已刪除時為 null */
    find: (id) => attempt(null, () => {
      const [row] = sql.exec('SELECT id, name FROM accounts WHERE id = ?', id).toArray();
      return row ? { id: row.id, name: row.name || null, named: row.name !== null } : null;
    }),

    rename: (id, name) => attempt(false, () => {
      if (!canWrite(RENAME_ROWS)) return false;
      const count = renames.get(id) ?? 0;
      if (count >= RENAMES_PER_DAY) return false;
      const before = written;
      write('UPDATE accounts SET name = ?1 WHERE id = ?2 AND name IS NOT ?1', name ?? '', id);
      if (written > before) renames.set(id, count + 1);
      return true;
    }),

    /**
     * 記一場比賽。兩邊在同一個交易內寫入；任一個帳號不在就整場不記。
     * @param {{ accounts: { host: string, guest: string }, score: { host: number, guest: number }, winner: string }} result
     */
    record: ({ accounts, score, winner }) => attempt(false, () => {
      if (accounts.host === accounts.guest || !canWrite(RECORD_ROWS)) return false;
      return transaction(() => {
        const players = ['host', 'guest'].map((seat) => {
          const [row] = sql.exec('SELECT wins + losses + draws AS games FROM accounts WHERE id = ?', accounts[seat]).toArray();
          return row && { seat, opponent: seat === 'host' ? 'guest' : 'host', games: row.games };
        });
        if (!players.every(Boolean)) return false;
        const day = today();
        for (const { seat, opponent, games } of players) {
          const [mine, theirs] = [score[seat], score[opponent]];
          write(
            'INSERT OR REPLACE INTO results (account_id, slot, day, score, opponent_score, opponent_id) VALUES (?, ?, ?, ?, ?, ?)',
            accounts[seat], games % RECENT_GAMES, day, mine, theirs, accounts[opponent],
          );
          write(
            `UPDATE accounts SET wins = wins + ?, losses = losses + ?, draws = draws + ?,
              runs_for = runs_for + ?, runs_against = runs_against + ? WHERE id = ?`,
            Number(winner === seat), Number(winner === opponent), Number(winner === 'draw'), mine, theirs, accounts[seat],
          );
        }
        return true;
      });
    }),

    /** 個人頁面的內容，不含任何帳號編號；帳號不在或讀取失敗時為 null */
    profile: (id) => attempt(null, () => {
      rollDay();
      const count = reads.get(id) ?? 0;
      if (count >= PROFILE_READS_PER_DAY) return null; // 不回覆，畫面顯示讀不到
      reads.set(id, count + 1);
      const [account] = sql
        .exec('SELECT created_day, wins, losses, draws, runs_for, runs_against FROM accounts WHERE id = ?', id)
        .toArray();
      if (!account) return null;
      const { wins, losses, draws } = account;
      const rows = sql.exec(
        `SELECT r.slot, r.day, r.score, r.opponent_score, a.id IS NOT NULL AS exists_now, a.name
          FROM results r LEFT JOIN accounts a ON a.id = r.opponent_id WHERE r.account_id = ?`,
        id,
      ).toArray();
      const games = wins + losses + draws;
      // 越大越舊：最後一場的 slot 是 (場次 - 1) % 20
      const age = ({ slot }) => (games - 1 - slot + RECENT_GAMES * RECENT_GAMES) % RECENT_GAMES;
      return {
        since: account.created_day.slice(0, 7),
        wins,
        losses,
        draws,
        runsFor: account.runs_for,
        runsAgainst: account.runs_against,
        recent: rows.sort((a, b) => age(a) - age(b)).map((row) => ({
          day: row.day,
          score: row.score,
          opponentScore: row.opponent_score,
          opponent: row.name || null,
          ...(row.exists_now && !row.name && { unnamed: true }), // 已刪除的帳號只有 opponent: null
        })),
      };
    }),

    /** 連同戰績一起刪。不受每日上限限制，但計入數量 */
    remove: (id) => attempt(false, () => {
      const [row] = sql.exec('SELECT id FROM accounts WHERE id = ?', id).toArray();
      if (!row) return true;
      transaction(() => {
        write('DELETE FROM results WHERE account_id = ?', id);
        write('DELETE FROM accounts WHERE id = ?', id);
      });
      total -= 1;
      return true;
    }),
  };
}
