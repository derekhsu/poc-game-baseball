// 帳號資料庫：寫入列數以 Cloudflare 本機模擬的 rowsWritten 實測，還有每日與總數上限。
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { ROOT, startWrangler } from './helpers/wrangler.js';

describe('帳號資料庫', { timeout: 60000 }, () => {
  let server;
  let count = 0;

  before(async () => {
    server = await startWrangler(['dev', '-c', join(ROOT, 'test/fixtures/wrangler.jsonc')]);
  });
  after(() => server.stop());

  // 每次用一個全新的資料庫
  const run = async (steps, options) => {
    count += 1;
    const response = await fetch(`http://127.0.0.1:${server.port}/${count}`, { method: 'POST', body: JSON.stringify({ steps, options }) });
    return response.json();
  };
  const rowsOf = ({ results }) => results.map((result) => result.rows);
  const valuesOf = ({ results }) => results.map((result) => result.value);

  it('寫入的列數：建立 2、改名 1、沒有變動 0、刪除沒有戰績的帳號 1；再次登入不寫', async () => {
    const report = await run([['signIn', 's1'], ['signIn', 's1'], ['rename', 's1', '阿德'], ['rename', 's1', '阿德'], ['find', 's1'], ['remove', 's1'], ['find', 's1']]);
    assert.deepEqual(rowsOf(report), [2, 0, 1, 0, 0, 1, 0]);
    const [id, again, , , found, removed, gone] = valuesOf(report);
    assert.equal(again, id);
    assert.deepEqual(found, { id, name: '阿德', named: true });
    assert.equal(removed, true);
    assert.equal(gone, null);
  });

  it('到每日上限時不建立帳號也不改名，刪除不受限但計入；UTC 換日後歸零', async () => {
    const report = await run(
      [['signIn', 'a'], ['signIn', 'b'], ['rename', 'a', '甲'], ['find', 'a'], ['signIn', 'a'], ['remove', 'a'], ['signIn', 'c'], ['advanceHours', 1], ['signIn', 'c']],
      { dailyWriteLimit: 2 },
    );
    const [a, b, renamed, found, again, removed, c, , next] = valuesOf(report);
    assert.ok(a);
    assert.equal(b, null);
    assert.equal(renamed, false);
    assert.deepEqual(found, { id: a, name: null, named: false });
    assert.equal(again, a); // 已經有帳號的人照常登入
    assert.equal(removed, true);
    assert.equal(c, null);
    assert.ok(next); // 23:00 加一小時是隔天
    assert.equal(report.logs.filter((line) => line.includes('上限')).length, 1);
  });

  it('帳號總數到上限後不再建立，刪掉一個才有空位', async () => {
    const report = await run([['signIn', 'a'], ['signIn', 'b'], ['signIn', 'c'], ['remove', 'a'], ['signIn', 'c']], { maxAccounts: 2 });
    const [a, b, c, , next] = valuesOf(report);
    assert.ok(a && b && next);
    assert.equal(c, null);
  });

  it('改名每個帳號每天最多寫 30 次，不影響別人，UTC 換日後歸零', async () => {
    const renames = Array.from({ length: 31 }, (_, i) => ['rename', 'a', `名字${i}`]);
    const report = await run([
      ['signIn', 'a'], ['signIn', 'b'], ['rename', 'a', '名字0'], ['rename', 'a', '名字0'], ...renames.slice(1),
      ['find', 'a'], ['rename', 'b', '乙'], ['advanceHours', 1], ['rename', 'a', '隔天'],
    ]);
    const writes = rowsOf(report).slice(2, -4);
    assert.equal(writes.filter((rows) => rows === 1).length, 30); // 沒有變動的那次不算
    assert.equal(writes.at(-1), 0);
    const [found, other, , next] = valuesOf(report).slice(-4);
    assert.equal(found.name, '名字29');
    assert.equal(other, true);
    assert.equal(next, true);
    assert.equal(rowsOf(report).at(-1), 1);
  });

  const summary = ({ wins, losses, draws, runsFor, runsAgainst }) => [wins, losses, draws, runsFor, runsAgainst];

  it('打完一場寫 4 列，兩人的勝敗相反、比分對調；改名後顯示目前的名字，沒取名的另外標示', async () => {
    const report = await run([
      ['signIn', 'a'], ['signIn', 'b'], ['rename', 'a', '阿德'],
      ['record', 'a', 'b', 3, 1], ['profile', 'a'], ['profile', 'b'], ['rename', 'b', '小明'], ['profile', 'a'],
    ]);
    assert.equal(rowsOf(report)[3], 4);
    const [, , , recorded, a, b, , renamed] = valuesOf(report);
    assert.equal(recorded, true);
    assert.equal(a.since, '2026-12');
    assert.deepEqual(summary(a), [1, 0, 0, 3, 1]);
    assert.deepEqual(summary(b), [0, 1, 0, 1, 3]);
    assert.deepEqual(a.recent, [{ day: '2026-12-30', score: 3, opponentScore: 1, opponent: null, unnamed: true }]); // 台灣時間
    assert.deepEqual(b.recent, [{ day: '2026-12-30', score: 1, opponentScore: 3, opponent: '阿德' }]);
    assert.equal(renamed.recent[0].opponent, '小明');
  });

  it('只留最近 20 場，第 21、41 場覆寫最舊的，順序由新到舊', async () => {
    const games = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => ['record', 'a', 'b', from + i, 0]);
    const report = await run([
      ['signIn', 'a'], ['signIn', 'b'],
      ...games(1, 20), ['profile', 'a'], ...games(21, 21), ['profile', 'a'], ...games(22, 41), ['profile', 'a'],
    ]);
    const profiles = valuesOf(report).filter((value) => value?.recent);
    const scores = profiles.map((profile) => profile.recent.map((game) => game.score));
    const down = (from, to) => Array.from({ length: from - to + 1 }, (_, i) => from - i);
    assert.deepEqual(scores, [down(20, 1), down(21, 2), down(41, 22)]);
    assert.equal(profiles[2].wins, 41);
    // 第 21 場起覆寫舊列，寫入列數不可比第一場多
    const writes = rowsOf(report).filter((rows, i) => valuesOf(report)[i] === true);
    assert.deepEqual(writes, Array(41).fill(4));
  });

  it('任一個帳號不在、同一個帳號、或達到每日上限時，整場都不記', async () => {
    const report = await run([['signIn', 'a'], ['signIn', 'b'], ['signIn', 'c'], ['remove', 'c'], ['record', 'a', 'c', 1, 0], ['record', 'c', 'a', 1, 0], ['record', 'a', 'a', 1, 0], ['profile', 'a']]);
    const values = valuesOf(report);
    assert.deepEqual(values.slice(4, 7), [false, false, false]);
    assert.deepEqual(rowsOf(report).slice(4, 7), [0, 0, 0]);
    assert.deepEqual(values[7].recent, []);

    // 建立兩個帳號用掉 4 列，只剩 3 列，一場要 4 列
    const limited = await run([['signIn', 'a'], ['signIn', 'b'], ['record', 'a', 'b', 1, 0], ['profile', 'a']], { dailyWriteLimit: 7 });
    assert.equal(valuesOf(limited)[2], false);
    assert.equal(valuesOf(limited)[3].wins, 0);
  });

  it('寫到一半失敗時兩邊都沒有寫入', async () => {
    for (const writes of [1, 2, 3]) {
      const report = await run([['signIn', 'a'], ['signIn', 'b'], ['failAfterWrites', writes], ['record', 'a', 'b', 1, 0], ['profile', 'a'], ['profile', 'b']]);
      const [, , , recorded, a, b] = valuesOf(report);
      assert.equal(recorded, false);
      for (const profile of [a, b]) {
        assert.deepEqual(summary(profile), [0, 0, 0, 0, 0], `第 ${writes + 1} 次寫入失敗`);
        assert.deepEqual(profile.recent, []);
      }
    }
  });

  it('刪除帳號連同自己的 20 場一起刪；對手的紀錄留著，顯示已刪除', async () => {
    const report = await run([
      ['signIn', 'a'], ['signIn', 'b'], ...Array.from({ length: 20 }, () => ['record', 'a', 'b', 1, 0]),
      ['remove', 'a'], ['profile', 'a'], ['profile', 'b'],
    ]);
    assert.equal(rowsOf(report).at(-3), 21);
    const [removed, gone, other] = valuesOf(report).slice(-3);
    assert.equal(removed, true);
    assert.equal(gone, null);
    assert.equal(other.recent.length, 20);
    assert.deepEqual(other.recent[0], { day: '2026-12-30', score: 0, opponentScore: 1, opponent: null });
  });

  it('刪除到一半失敗時帳號與紀錄都還在', async () => {
    const report = await run([['signIn', 'a'], ['signIn', 'b'], ['record', 'a', 'b', 1, 0], ['failAfterWrites', 1], ['remove', 'a'], ['profile', 'a']]);
    assert.equal(valuesOf(report)[4], false);
    assert.equal(valuesOf(report)[5].recent.length, 1);
  });

  it('清空暱稱記成清空過，對外仍是 null；取名、清空各寫 1 列，重複清空不寫', async () => {
    const report = await run([
      ['signIn', 'a'], ['find', 'a'], ['rename', 'a', '阿德'], ['rename', 'a', null], ['rename', 'a', null], ['find', 'a'], ['rename', 'a', '新名'],
      ['signIn', 'b'], ['rename', 'a', null], ['record', 'a', 'b', 1, 0], ['profile', 'b'],
    ]);
    assert.deepEqual(rowsOf(report).slice(2, 7), [1, 1, 0, 0, 1]);
    const values = valuesOf(report);
    assert.equal(values[1].named, false);
    assert.deepEqual([values[5].name, values[5].named], [null, true]);
    // 清空暱稱的對手算沒取暱稱，不是空白也不是已刪除
    assert.deepEqual([values.at(-1).recent[0].opponent, values.at(-1).recent[0].unnamed], [null, true]);
  });

  it('讀個人頁面的列數：滿 20 場讀一次最多 42 列', async () => {
    const games = Array.from({ length: 21 }, () => ['record', 'a', 'b', 1, 0]);
    const report = await run([['signIn', 'a'], ['signIn', 'b'], ['profile', 'a'], ...games, ['profile', 'a']]);
    assert.equal(report.results[2].reads, 1);
    // 自己 1 列、結果 20 列、每一列查一次對手；自己的結果後面還有別人的列時多讀 1 列（看隨機編號的順序）
    assert.ok([41, 42].includes(report.results.at(-1).reads), `讀了 ${report.results.at(-1).reads} 列`);
  });

  it('個人頁面每個帳號每天最多讀 200 次，超過回傳 null 且不讀資料庫，UTC 換日後歸零', async () => {
    const reads = Array.from({ length: 201 }, () => ['profile', 'a']);
    const report = await run([['signIn', 'a'], ['signIn', 'b'], ...reads, ['profile', 'b'], ['advanceHours', 1], ['profile', 'a']]);
    const profiles = report.results.slice(2, 203);
    assert.equal(profiles.filter((result) => result.value !== null).length, 200);
    assert.deepEqual([profiles.at(-1).value, profiles.at(-1).reads], [null, 0]);
    const [other, , next] = valuesOf(report).slice(-3);
    assert.ok(other && next);
  });

  it('資料庫失敗只記錄，紀錄裡沒有帳號編號與 sub', async () => {
    const report = await run([['signIn', 'secret-sub'], ['breakTable'], ['find', 'secret-sub'], ['signIn', 'secret-sub-2'], ['rename', 'secret-sub', 'x'], ['remove', 'secret-sub']]);
    const [id, , found, created, renamed, removed] = valuesOf(report);
    assert.deepEqual([found, created, renamed, removed], [null, null, false, false]);
    assert.equal(report.logs.length, 4);
    assert.ok(!report.logs.join().includes('secret-sub') && !report.logs.join().includes(id));
  });
});
