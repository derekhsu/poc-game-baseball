// 設定、限量紀錄。
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { DEFAULTS, readConfig } = require('../config');
const { createLimitedLog, LINES_PER_WINDOW, WINDOW_MS } = require('../limitedLog');

describe('readConfig', () => {
  it('沒設定時用預設值，且不寫揮棒紀錄', () => {
    const config = readConfig({});
    assert.equal(config.port, DEFAULTS.PORT);
    assert.equal(config.maxRooms, DEFAULTS.MAX_ROOMS);
    assert.equal(config.swingLogFile, null);
  });

  it('可用環境變數覆寫，不是正整數就拒絕啟動', () => {
    assert.equal(readConfig({ MAX_ROOMS: '3' }).maxRooms, 3);
    for (const bad of ['0', '-1', '1.5', 'abc']) {
      assert.throws(() => readConfig({ MAX_ROOMS: bad }), /MAX_ROOMS/);
    }
  });
});

it('限量紀錄：每分鐘只寫固定行數，下一分鐘補上略過的筆數', () => {
  const lines = [];
  let time = 0;
  const log = createLimitedLog({ write: (line) => lines.push(line), now: () => time });
  for (let i = 0; i < LINES_PER_WINDOW + 500; i += 1) log('x');
  assert.equal(lines.length, LINES_PER_WINDOW);
  time = WINDOW_MS;
  log('y');
  assert.deepEqual(lines.slice(LINES_PER_WINDOW), ['（前一段時間略過 500 筆紀錄）', 'y']);
});
