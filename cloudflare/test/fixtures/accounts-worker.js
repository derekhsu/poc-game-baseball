// 只供測試：依序執行帳號資料庫的操作，回傳每一步的結果與實際寫入的列數。
import { DurableObject } from 'cloudflare:workers';
import { createAccountsDb } from '../../src/accountsDb.js';

export class AccountsTest extends DurableObject {
  async fetch(request) {
    const { options = {}, steps } = await request.json();
    let rows = 0;
    let reads = 0;
    let writesLeft = Infinity; // 模擬交易中途失敗：再寫這麼多次之後丟出例外
    const sql = {
      exec: (...args) => {
        if (/^\s*(INSERT|UPDATE|DELETE)/.test(args[0]) && (writesLeft -= 1) < 0) throw new Error('模擬的寫入失敗');
        const cursor = this.ctx.storage.sql.exec(...args);
        const result = cursor.toArray();
        rows += cursor.rowsWritten;
        reads += cursor.rowsRead;
        return { toArray: () => result, one: () => result[0], rowsWritten: cursor.rowsWritten };
      },
    };
    let time = Date.parse('2026-12-29T23:00:00Z');
    const logs = [];
    const db = createAccountsDb({ sql, transaction: (run) => this.ctx.storage.transactionSync(run), log: (line) => logs.push(line), now: () => new Date(time), ...options });
    db.find('nobody'); // 先建表，不算進第一步
    const ids = {};
    const results = steps.map(([name, ...args]) => {
      rows = 0;
      reads = 0;
      let value;
      if (name === 'signIn') value = ids[args[0]] = db.signIn(args[0]);
      else if (name === 'advanceHours') time += args[0] * 3_600_000;
      else if (name === 'failAfterWrites') writesLeft = args[0];
      else if (name === 'record') {
        // [帳號甲, 帳號乙, 甲的分數, 乙的分數]
        const [a, b, mine, theirs] = args;
        const winner = mine === theirs ? 'draw' : mine > theirs ? 'host' : 'guest';
        value = db.record({ accounts: { host: ids[a] ?? a, guest: ids[b] ?? b }, score: { host: mine, guest: theirs }, winner });
      }
      else if (name === 'breakTable') this.ctx.storage.sql.exec('DROP TABLE accounts');
      else value = db[name](ids[args[0]] ?? args[0], ...args.slice(1));
      return { value: value ?? null, rows, reads };
    });
    return Response.json({ results, logs });
  }
}

export default {
  fetch: (request, env) => env.DB.getByName(new URL(request.url).pathname).fetch(request),
};
