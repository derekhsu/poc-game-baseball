// 每日用量的儲存：以 node:sqlite 代替 Durable Object 的 ctx.storage.sql。
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createUsageDb } from '../src/usageDb.js';

function createSql() {
  const db = new DatabaseSync(':memory:');
  const exec = (query, ...values) => {
    const rows = db.prepare(query).all(...values).map((row) => ({ ...row }));
    return { toArray: () => rows };
  };
  return { db, exec };
}

describe('usageDb', () => {
  it('沒存過是 null', () => {
    assert.equal(createUsageDb({ sql: createSql() }).load(), null);
  });

  it('只保留一列，重新建立後讀得回最後一次', () => {
    const sql = createSql();
    const usage = createUsageDb({ sql });
    usage.save({ day: '2027-01-01', connections: 3, messages: 40 });
    usage.save({ day: '2027-01-02', connections: 5, messages: 60 });
    assert.deepEqual(createUsageDb({ sql }).load(), { day: '2027-01-02', connections: 5, messages: 60 });
    assert.equal(sql.db.prepare('SELECT COUNT(*) AS n FROM usage').get().n, 1);
  });

  it('資料庫失敗時丟出例外，由 dailyUsage 記錄', () => {
    const usage = createUsageDb({ sql: { exec: () => { throw new Error('額度用完'); } } });
    assert.throws(() => usage.load(), /額度用完/);
  });
});
