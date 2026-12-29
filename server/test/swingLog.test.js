// 揮棒紀錄：內容、大小上限與寫入失敗。
const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createSwingLogFile } = require('../swingLogFile');
const { toSwingRecord } = require('../swingRecord');

const ROOM = {
  id: 'SECRET', matchId: 'm-1', battingSeat: 'guest',
  currentPitch: { type: 'slider', speed: 0.51234, targetX: 0.25, targetY: -0.5 },
};
const TIME = new Date('2027-01-01T00:00:00Z');

describe('toSwingRecord', () => {
  it('換算早晚的毫秒數與左右高低誤差，不含房間代碼', () => {
    const swing = { timing: 0.8, directionX: 0.35, directionY: -0.4, power: 0.5 };
    assert.deepEqual(toSwingRecord(ROOM, swing, { outcome: 'hit', play: {} }, TIME), {
      time: '2027-01-01T00:00:00.000Z', match: 'm-1', batter: 'guest', pitch: 'slider', speed: 0.512,
      targetX: 0.25, targetY: -0.5, swung: true, timingMs: -50, errorX: 0.1, errorY: 0.1, power: 0.5,
      stance: 0, outcome: 'hit', inPlay: true,
    });
  });

  it('沒揮棒也記，誤差為 null', () => {
    const record = toSwingRecord(ROOM, null, { outcome: 'ball' }, TIME);
    assert.equal(record.swung, false);
    assert.equal(record.inPlay, false);
    for (const key of ['timingMs', 'errorX', 'errorY', 'power']) assert.equal(record[key], null, key);
  });

  it('用戶端送來的怪值不會原樣寫入', () => {
    const swing = { timing: 'evil', directionX: { a: 'evil' }, directionY: undefined, power: [1] };
    const record = toSwingRecord(ROOM, swing, { outcome: 'strike' }, TIME);
    assert.equal(record.swung, true);
    assert.ok(!JSON.stringify(record).includes('evil'));
    assert.equal(record.power, null);
  });
});

describe('createSwingLogFile', () => {
  let dir;
  let file;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'swing-log-'));
    file = path.join(dir, 'swings.jsonl');
  });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  const create = (options = {}) => {
    const logs = [];
    return { logs, swingLog: createSwingLogFile({ file, maxBytes: 1000, log: (line) => logs.push(line), ...options }) };
  };

  it('依序寫入，接在既有內容後面', async () => {
    fs.writeFileSync(file, '{"n":0}\n');
    const { swingLog } = create();
    assert.equal(await swingLog.check(), 'ok');
    for (let n = 1; n <= 20; n += 1) swingLog.write({ n });
    await swingLog.close();
    const lines = fs.readFileSync(file, 'utf8').trim().split('\n').map((line) => JSON.parse(line).n);
    assert.deepEqual(lines, Array.from({ length: 21 }, (_, n) => n));
  });

  it('沒設定檔案時不寫', async () => {
    const { swingLog } = create({ file: null });
    swingLog.write({ n: 1 });
    assert.equal(await swingLog.check(), 'off');
    assert.deepEqual(fs.readdirSync(dir), []);
  });

  it('到達大小上限後不再寫，也只記錄一次', async () => {
    const { swingLog, logs } = create({ maxBytes: 20 });
    for (let n = 0; n < 9; n += 1) {
      swingLog.write({ n });
      await swingLog.close();
    }
    assert.ok(fs.statSync(file).size <= 20);
    assert.equal(swingLog.status, 'full');
    assert.equal(logs.length, 1);
  });

  it('寫不進去時只留紀錄、不丟例外；恢復後繼續寫', async () => {
    file = path.join(dir, 'missing', 'swings.jsonl');
    const { swingLog, logs } = create();
    assert.equal(await swingLog.check(), 'error');
    swingLog.write({ n: 1 });
    await swingLog.close();
    assert.match(logs[0], /ENOENT/);
    fs.mkdirSync(path.dirname(file));
    swingLog.write({ n: 2 });
    await swingLog.close();
    assert.equal(swingLog.status, 'ok');
    assert.equal(fs.readFileSync(file, 'utf8'), '{"n":2}\n');
  });

  it('硬碟卡住時不會無限累積', async () => {
    let release;
    const stuck = new Promise((resolve) => { release = resolve; });
    let written = '';
    const fileSystem = { appendFile: async (_, text) => { await stuck; written += text; }, stat: async () => ({ size: 0 }) };
    const { swingLog } = create({ fileSystem, maxBytes: 1e6 });
    for (let n = 0; n < 5000; n += 1) swingLog.write({ n });
    release();
    await swingLog.close();
    assert.ok(written.split('\n').length < 1100);
  });
});
