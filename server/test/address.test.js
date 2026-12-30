// 同一位址的連線上限（規格第 7 節）。server/ 只把位址當成計數用的鍵。
const { describe, it, beforeEach, afterEach, mock } = require('node:test');
const assert = require('node:assert/strict');
const { setupGame } = require('./helpers/game');

let env;
beforeEach(() => mock.timers.enable({ apis: ['setInterval', 'setTimeout', 'Date'] }));
afterEach(() => {
  env.game.close();
  mock.timers.reset();
});

const join = (address) => env.connect({ address });

describe('同一位址的上限', () => {
  it('超過上限以 4006 拒絕，別的位址不受影響；離線後數字減回來', () => {
    env = setupGame({ MAX_CONNECTIONS_PER_ADDRESS: '2' });
    const [a, b] = [join('key-a'), join('key-a')];
    const c = join('key-a');
    assert.deepEqual(c.closed, [4006, 'too_many_connections']);
    assert.equal(c.all('heartbeat').length, 0);
    assert.equal(join('key-b').closed, null);
    a.leave();
    assert.equal(join('key-a').closed, null);
    assert.deepEqual(join('key-a').closed, [4006, 'too_many_connections']);
    assert.equal(b.closed, null);
    c.leave(); // 被拒絕的連線關閉時不可多扣
    assert.deepEqual(join('key-a').closed, [4006, 'too_many_connections']);
  });

  it('伺服器主動斷線（壞掉的訊息、心跳逾時）後，數字也要減回來', () => {
    env = setupGame({ MAX_CONNECTIONS_PER_ADDRESS: '1' });
    const bad = join('key-a');
    env.game.receive(bad, 'not json');
    assert.deepEqual(bad.closed, [4000, 'bad_message']);
    const silent = join('key-a');
    assert.equal(silent.closed, null);
    mock.timers.tick(60_000); // 不回任何心跳
    assert.notEqual(silent.closed, null);
    assert.equal(join('key-a').closed, null);
  });

  it('沒有位址時不限制', () => {
    env = setupGame({ MAX_CONNECTIONS_PER_ADDRESS: '1' });
    for (let i = 0; i < 5; i += 1) assert.equal(join(undefined).closed, null);
  });

  it('位址不出現在任何訊息與紀錄', () => {
    env = setupGame({ MAX_CONNECTIONS_PER_ADDRESS: '1' });
    const first = join('secret-key');
    const second = join('secret-key');
    assert.doesNotMatch(JSON.stringify([first.sent, second.sent, second.closed, env.logs]), /secret-key/);
  });
});
