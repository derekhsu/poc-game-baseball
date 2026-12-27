// 連線管理：心跳、上限與關閉，用假的連線直接呼叫 checkAll，不等真正的時間。
const { describe, it, beforeEach, afterEach, mock } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { createConnections, MAX_MISSED_BEATS } = require('../connections');
const { DEFAULTS } = require('../config');

class FakeSocket extends EventEmitter {
  readyState = 1;
  sent = [];
  closed = null;
  terminated = false;
  send(raw) { this.sent.push(JSON.parse(raw).type); }
  close(code, reason) { this.closed ??= [code, reason]; this.readyState = 2; }
  terminate() { this.terminated = true; this.readyState = 3; }
}

function setup(overrides = {}) {
  const left = [];
  const messages = [];
  const logs = [];
  const connections = createConnections({
    config: { maxConnections: 2, maxMessageBytes: 100, messagesPerSec: DEFAULTS.MESSAGES_PER_SEC, messageBurst: DEFAULTS.MESSAGE_BURST, ...overrides },
    onMessage: (ws, msg) => {
      if (msg.type === 'boom') throw new Error('程式錯誤');
      messages.push(msg);
    },
    onLeave: (ws) => left.push(ws),
    abort: (ws) => ws.terminate(),
    log: (line) => logs.push(line),
  });
  const join = () => {
    const ws = new FakeSocket();
    ws.on('error', (err) => connections.fail(ws, err));
    ws.on('message', (raw) => connections.receive(ws, raw));
    ws.on('close', () => connections.leave(ws));
    connections.accept(ws);
    return ws;
  };
  return { connections, join, left, messages, logs };
}

describe('連線管理', () => {
  beforeEach(() => mock.timers.enable({ apis: ['setTimeout', 'Date'] }));
  afterEach(() => mock.timers.reset());

  it('接受後立刻送一次心跳，之後每次檢查各送一次', () => {
    const { connections, join } = setup();
    const ws = join();
    assert.deepEqual(ws.sent, ['heartbeat']);
    connections.checkAll();
    assert.deepEqual(ws.sent, ['heartbeat', 'heartbeat']);
  });

  it('連續沒有回應才中斷，並且只通知離開一次', () => {
    const { connections, join, left } = setup();
    const ws = join();
    for (let i = 0; i < MAX_MISSED_BEATS; i += 1) connections.checkAll();
    assert.deepEqual(left, []);
    connections.checkAll();
    assert.ok(ws.closed); // 沒有 abort 的執行環境也要關閉
    assert.equal(ws.terminated, true);
    ws.emit('close');
    assert.deepEqual(left, [ws]);
  });

  it('有回覆心跳或送訊息就不會中斷，不論檢查隔了多久', () => {
    const { connections, join, left } = setup();
    const quiet = join();
    const talking = join();
    for (let i = 0; i < 10; i += 1) {
      mock.timers.tick(3600 * 1000); // 伺服器所在的電腦休眠很久後才檢查，也不算沒有回應
      connections.checkAll();
      quiet.emit('message', '{"type":"heartbeat"}');
      talking.emit('message', '{"type":"a"}');
    }
    assert.deepEqual(left, []);
  });

  it('連線數達到上限：告知原因後關閉，有人離開後可以再進來', () => {
    const { join, left } = setup();
    const first = join();
    join();
    const extra = join();
    assert.deepEqual(extra.closed, [4001, 'server_full']);
    assert.deepEqual(extra.sent, []); // 沒有心跳，用戶端不會當成已連上
    extra.emit('message', '{"type":"a"}');
    extra.emit('close');
    assert.deepEqual(left, []);
    mock.timers.tick(2000);
    assert.equal(extra.terminated, true);
    first.emit('close');
    assert.equal(join().closed, null);
  });

  it('訊息過於頻繁就關閉，之後的訊息不再處理', () => {
    const { join, left, messages } = setup({ messageBurst: 5 });
    const ws = join();
    for (let i = 0; i < 20; i += 1) ws.emit('message', '{"type":"a"}');
    assert.equal(messages.length, 5);
    assert.deepEqual(ws.closed, [4002, 'too_many_messages']);
    assert.deepEqual(left, [ws]);
  });

  it('預設的額度容得下連點：每秒 15 下持續 1 分鐘', () => {
    const { join, messages } = setup();
    const ws = join();
    for (let i = 0; i < 900; i += 1) {
      mock.timers.tick(67);
      ws.emit('message', '{"type":"a"}');
    }
    assert.equal(messages.length, 900);
    assert.equal(ws.closed, null);
  });

  it('錯誤與不合法的內容：立刻算離開，紀錄不含內容', () => {
    const { join, left, logs } = setup({ maxConnections: 9 });
    const broken = join();
    broken.emit('error', Object.assign(new Error('secret'), { code: 'WS_ERR_INVALID_OPCODE' }));
    const text = join();
    text.emit('message', 'secret');
    assert.deepEqual(text.closed, [4000, 'bad_message']);
    const big = join();
    big.emit('message', `{"type":"${'secret'.repeat(50)}"}`);
    assert.deepEqual(big.closed, [4000, 'bad_message']);
    assert.deepEqual(left, [broken, text, big]);
    assert.ok(!logs.join('').includes('secret'));
  });

  it('處理訊息時丟出例外：只關閉那條連線，並留下程式位置', () => {
    const { join, left, logs } = setup();
    const ws = join();
    ws.emit('message', '{"type":"boom"}');
    assert.deepEqual(ws.closed, [4003, 'server_error']);
    assert.deepEqual(left, [ws]);
    assert.match(logs[0], /程式錯誤[\s\S]*connections\.test\.js/);
  });

  it('停止服務時關閉所有連線', () => {
    const { connections, join } = setup();
    const sockets = [join(), join()];
    connections.closeAll();
    for (const ws of sockets) assert.deepEqual(ws.closed, [4004, 'server_shutdown']);
    assert.equal(connections.size, 0);
  });
});
