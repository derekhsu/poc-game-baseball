// playtest/disconnect.mjs
// 對手離開時，留下的人多久知道。關分頁應該立刻通知；頁面凍結與斷網靠心跳，約 20 到 30 秒。約 1 分 15 秒。
//   node playtest/disconnect.mjs
// 斷網以 TCP 代理模擬，網頁與 WebSocket 必須是同一個連接埠，所以要用 cloudflare/ 的 npm run dev。

import * as K from './lib.mjs';

const { sleep, check } = K;
const options = K.readOptions({ proxy: { type: 'string', default: '8299' } });
const { url } = options;
const LEFT = `__recv.some((m) => m[1].type === 'opponent:disconnected')`;

const browser = await K.launch(options);
const proxy = await K.startProxy(Number(options.proxy), Number(new URL(url).port || 80));
const proxyUrl = `http://localhost:${options.proxy}/`;

// 開一場並投出一球，確認比賽正常後才讓 guest 出狀況
async function startMatch(guestUrl) {
  const host = await browser.open('留下的人');
  const guest = await browser.open('離開的人');
  const { room } = await K.createRoom(host, url);
  await K.joinRoom(guest, guestUrl, room);
  for (const page of [host, guest]) await K.waitPlaying(page);
  await K.pitch(host);
  await host.waitCount('hit:result', 0);
  return { host, guest };
}

async function measure(label, guestUrl, leave, maxSec) {
  const { host, guest } = await startMatch(guestUrl);
  const start = Date.now();
  await leave(guest);
  await host.until(LEFT, 60000);
  const seconds = (Date.now() - start) / 1000;
  check(seconds <= maxSec, `${label}：${seconds.toFixed(1)} 秒後得知（上限 ${maxSec} 秒）`);
  await sleep(500);
  check((await host.text()).includes('建立房間'), `${label}：留下的人回到大廳`);
  await host.close();
  return guest;
}

await K.run(
  async () => {
    await measure('對手關閉分頁', url, (guest) => guest.close(), 2);
    const frozen = await measure(
      '對手的頁面凍結',
      url,
      async (guest) => {
        await guest.cdp('Debugger.enable');
        guest.cdp('Debugger.pause'); // 不等回應：下一段程式執行時才會停住
        await sleep(100);
        guest.cdp('Runtime.evaluate', { expression: '1' });
      },
      35,
    );
    await frozen.close();
    const offline = await measure('對手斷網', proxyUrl, () => proxy.stall(), 35);
    await offline.has('連線已中斷', 45000);
    check(true, '斷網的人看到連線中斷的說明並回到大廳');
    await offline.shot('offline');
  },
  async () => {
    proxy.stop();
    await browser.close();
  },
);
