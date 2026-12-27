// cloudflare/src/swingLogDb.js
// 把揮棒紀錄寫進 Durable Object 內建的 SQLite，並匯出成 JSON Lines。內容由 server/swingRecord.js 產生。

const EXPORT_PAGE_ROWS = 500;

/**
 * 所有失敗都只記錄、不丟出例外：額度用完或資料庫出錯都不可影響比賽。
 * @param {object} options
 * @param {{ exec: Function }} options.sql ctx.storage.sql
 * @param {number} options.maxRows 筆數上限，到了就不再寫
 * @param {(line: string) => void} options.log
 */
export function createSwingLogDb({ sql, maxRows, log }) {
  let rows = 0;
  let isReady = false;

  const prepare = () => {
    if (isReady) return;
    sql.exec('CREATE TABLE IF NOT EXISTS swings (id INTEGER PRIMARY KEY, record TEXT NOT NULL)');
    // 只會新增、不會刪除，所以最大的 id 就是筆數；用 COUNT(*) 會讀取全部的列，消耗讀取額度
    rows = sql.exec('SELECT MAX(id) AS last FROM swings').one().last ?? 0;
    isReady = true;
  };

  return {
    write(record) {
      try {
        prepare();
        if (rows >= maxRows) return;
        sql.exec('INSERT INTO swings (record) VALUES (?)', JSON.stringify(record));
        rows += 1;
        if (rows === maxRows) log('揮棒紀錄已達筆數上限，不再寫入');
      } catch (err) {
        log(`揮棒紀錄寫入失敗：${err.message}`);
      }
    },

    /** 分批讀出，不必一次把全部放進記憶體 */
    export() {
      prepare();
      let lastId = 0;
      const encoder = new TextEncoder();
      return new ReadableStream({
        pull(controller) {
          const page = sql
            .exec('SELECT id, record FROM swings WHERE id > ? ORDER BY id LIMIT ?', lastId, EXPORT_PAGE_ROWS)
            .toArray();
          if (page.length === 0) {
            controller.close();
            return;
          }
          lastId = page.at(-1).id;
          controller.enqueue(encoder.encode(page.map(({ record }) => `${record}\n`).join('')));
        },
      });
    },
  };
}
