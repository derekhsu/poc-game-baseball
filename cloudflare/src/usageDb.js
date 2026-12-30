// 每日用量存在 Durable Object 內建的 SQLite，重新部署或物件重新啟動後才不會歸零。內容由 server/dailyUsage.js 決定。
// 只有一列，每次覆寫：寫入量也算在每日額度內。失敗時丟出例外，由 dailyUsage.js 記錄。

/** @param {{ sql: { exec: Function } }} options sql 是 ctx.storage.sql */
export function createUsageDb({ sql }) {
  let isReady = false;
  const prepare = () => {
    if (isReady) return;
    sql.exec(`CREATE TABLE IF NOT EXISTS usage (
      id INTEGER PRIMARY KEY, day TEXT NOT NULL, connections INTEGER NOT NULL, messages INTEGER NOT NULL
    )`);
    isReady = true;
  };

  return {
    load() {
      prepare();
      return sql.exec('SELECT day, connections, messages FROM usage WHERE id = 1').toArray()[0] ?? null;
    },
    save({ day, connections, messages }) {
      prepare();
      sql.exec('INSERT OR REPLACE INTO usage (id, day, connections, messages) VALUES (1, ?, ?, ?)', day, connections, messages);
    },
  };
}
