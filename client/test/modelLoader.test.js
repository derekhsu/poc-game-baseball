// 模型載入：進度、停滯逾時、失敗後只重試沒成功的。用假的 fetch 與模擬計時器。
import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import { STALL_MS, createModelLoader } from '../src/modelLoader.js';
import { getErrorText, getLoadErrorText } from '../src/components/errorText.js';
import { getServerUrl } from '../src/serverUrl.js';

const settle = () => new Promise((resolve) => { setImmediate(resolve); });

function setup() {
  const requests = [];
  const states = [];
  const loader = createModelLoader({
    urls: { a: '/a.fbx', b: '/b.fbx' },
    fetchFn: (url, { signal }) => new Promise((resolve, reject) => {
      let controller;
      const body = new ReadableStream({ start: (c) => { controller = c; } });
      signal.addEventListener('abort', () => { reject(signal.reason); try { controller.error(signal.reason); } catch { /* 已結束 */ } });
      requests.push({
        url,
        respond: (headers = {}, status = 200) => resolve(new Response(body, { status, headers })),
        push: (n) => controller.enqueue(new Uint8Array(n)),
        end: () => controller.close(),
        fail: () => reject(new TypeError('Failed to fetch')),
      });
    }),
    parse: (data) => {
      if (data.byteLength === 13) throw new Error('格式錯誤');
      return { bytes: data.byteLength };
    },
    onChange: (state) => states.push(state),
  });
  const finish = async (request, bytes) => {
    request.respond({ 'content-length': String(bytes) });
    await settle();
    request.push(bytes);
    request.end();
    await settle();
  };
  return { loader, requests, states, finish };
}

describe('模型載入', () => {
  beforeEach(() => mock.timers.enable({ apis: ['setTimeout'] }));
  afterEach(() => mock.timers.reset());

  it('重複呼叫只載入一次，全部完成才是 ready', async () => {
    const { loader, requests, states, finish } = setup();
    loader.load();
    loader.load();
    assert.equal(requests.length, 2);
    await finish(requests[0], 10);
    assert.equal(states.at(-1).status, 'loading');
    await finish(requests[1], 30);
    await settle();
    assert.deepEqual(states.at(-1), { status: 'ready', progress: 1, error: null });
    assert.deepEqual(loader.get('b'), { bytes: 30 });
    loader.load();
    assert.equal(requests.length, 2);
  });

  it('不知道全部總量時進度為 null（還沒收到標頭，或檔案有壓縮）', async () => {
    const { loader, requests, states } = setup();
    loader.load();
    requests[0].respond({ 'content-length': '100' });
    await settle();
    requests[0].push(50);
    await settle();
    assert.equal(states.at(-1).progress, null);
    requests[1].respond({ 'content-length': '100' });
    await settle();
    requests[1].push(50);
    await settle();
    assert.equal(states.at(-1).progress, 0.5);

    const other = setup();
    other.loader.load();
    for (const request of other.requests) request.respond({ 'content-length': '40', 'content-encoding': 'br' });
    await settle();
    for (const request of other.requests) request.push(50);
    await settle();
    assert.equal(other.states.at(-1).progress, null);
  });

  it('失敗時回報原因，重試只下載沒成功的', async () => {
    const { loader, requests, states, finish } = setup();
    loader.load();
    await finish(requests[0], 10);
    requests[1].fail();
    await settle();
    assert.deepEqual(states.at(-1), { status: 'error', progress: null, error: 'network' });
    loader.load();
    assert.deepEqual(requests.slice(2).map((r) => r.url), ['/b.fbx']);
    requests[2].respond({}, 404);
    await settle();
    assert.equal(states.at(-1).error, 'http');
    loader.load();
    await finish(requests[3], 13);
    assert.equal(states.at(-1).error, 'parse');
    loader.load();
    await finish(requests[4], 20);
    assert.equal(states.at(-1).status, 'ready');
  });

  it('很慢但有進度就繼續等，完全停住才放棄', async () => {
    const { loader, requests, states, finish } = setup();
    loader.load();
    await finish(requests[1], 10);
    requests[0].respond({ 'content-length': '999' });
    await settle();
    for (let i = 0; i < 5; i++) {
      requests[0].push(1);
      await settle();
      mock.timers.tick(STALL_MS - 1);
      await settle();
    }
    assert.equal(states.at(-1).status, 'loading');
    mock.timers.tick(1);
    await settle();
    assert.equal(states.at(-1).error, 'stalled');
  });
});

it('錯誤代碼都有中文說明，不認得的也有', () => {
  for (const code of ['room_not_found', 'room_full', 'room_limit', 'server_full', 'unreachable', 'too_many_messages']) {
    assert.notEqual(getErrorText(code), getErrorText('???'), code);
  }
  assert.match(getErrorText('toString'), /錯誤/);
  assert.match(getLoadErrorText('stalled'), /進度/);
});

it('伺服器位址：有設定就用設定，否則連到同一個網址', () => {
  assert.equal(getServerUrl('ws://localhost:8080', { protocol: 'https:', host: 'x' }), 'ws://localhost:8080');
  assert.equal(getServerUrl(undefined, { protocol: 'https:', host: 'example.com' }), 'wss://example.com/ws');
  assert.equal(getServerUrl('', { protocol: 'http:', host: 'localhost:8293' }), 'ws://localhost:8293/ws');
});
