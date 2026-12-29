// playtest/hold.mjs
// 按住左鍵蓄力不中斷：跨過投球、沒揮的球與大字停留都維持蓄力；停留中放開是取消，等投手時放開是試揮，
// 換局後放開不會替新投手選落點。約 1 分鐘。
//   node playtest/hold.mjs

import * as K from './lib.mjs';

const { sleep, now, check } = K;
const options = K.readOptions();

// 逐格記下打擊框寬度、提示、力量條與有沒有大字
const HUD = `(() => {
  window.__hud = [];
  const loop = () => {
    const box = document.querySelector('[data-testid="hit-box"]');
    const panel = document.querySelector('[data-testid="batting-panel"]');
    const bar = panel?.querySelector(':scope > div > div > div');
    if (panel) __hud.push({
      t: performance.timeOrigin + performance.now(),
      width: box?.getBoundingClientRect().width ?? 0,
      hint: panel.querySelector('p')?.textContent,
      bar: bar ? parseFloat(bar.style.width) : null,
      banner: !!document.querySelector('[data-testid="result-banner"]'),
    });
    requestAnimationFrame(loop);
  };
  loop();
})()`;

const browser = await K.launch(options);
await K.run(async () => {
  const host = await browser.open('host');
  const guest = await browser.open('guest');
  const { room } = await K.createRoom(host, options.url);
  await K.joinRoom(guest, options.url, room);
  for (const page of [host, guest]) await K.waitPlaying(page);
  await sleep(1000);
  await guest.ev(HUD);
  const point = await K.toScreen(guest, 0, 0);
  const press = () => guest.mouse('mousePressed', ...point);
  const release = () => guest.mouse('mouseReleased', ...point);
  const hud = () => guest.ev('__hud.at(-1)');
  const answers = async () => [(await guest.sent('swing:attempt')).length, (await guest.sent('pitch:no_swing')).length].join();
  let pitches = 0;
  const lastResult = async () => (await host.received('hit:result')).at(-1);
  const throwBall = async () => {
    await K.pitch(host, {});
    await host.waitCount('hit:result', pitches);
    pitches += 1;
  };
  const settle = async () => {
    await K.waitResultDone(host, await lastResult());
    await sleep(500);
  };

  // 一、按住跨過投球、沒揮的球與大字停留
  await guest.mouse('mouseMoved', ...point);
  await press();
  await sleep(1000);
  const from = now();
  await throwBall();
  await settle();
  const frames = await guest.ev(`__hud.filter((f) => f.t > ${from})`);
  const widths = frames.map((f) => f.width);
  const hints = [...new Set(frames.map((f) => f.hint))];
  check(frames.some((f) => f.banner), `量到大字停留（${frames.filter((f) => f.banner).length} 格）`);
  check(Math.max(...widths) - Math.min(...widths) < 0.5, `框寬不變（${Math.min(...widths)} 到 ${Math.max(...widths)}）`);
  check(frames.every((f) => f.bar === 100), '力量條一直是滿的');
  check(hints.every((hint) => /^(蓄力中|放開就)/.test(hint)), `提示一直是蓄力中（${hints.join('／')}）`);

  // 二、不必重按，下一球放開就能打出去
  let since = now();
  await K.pitch(host, {});
  const incoming = await K.waitIncoming(guest, since);
  await sleep(incoming.arriveAt - now());
  await release();
  await host.waitCount('hit:result', pitches);
  pitches += 1;
  const [attempt] = await guest.sent('swing:attempt');
  check(attempt?.power === 1 && !!(await lastResult()).play, `下一球放開打出去，蓄力 ${attempt?.power}`);
  await settle();

  // 三、大字停留中放開是取消
  await press();
  await throwBall();
  await K.waitResultShown(guest);
  await release();
  await sleep(100);
  check((await hud()).hint === '移動打擊框，等投手投球', '停留中放開後取消蓄力');
  await settle();
  check((await hud()).bar === null, '停留結束後沒有自己蓄力');

  // 四、停留結束後放開是試揮，不多送回應
  await press();
  await throwBall();
  await settle();
  const before = await answers();
  check((await hud()).hint === '放開就試揮', '停留結束後仍在蓄力');
  await release();
  await sleep(300);
  check((await answers()) === before && (await hud()).bar === null, `等投手時放開只試揮（回應 ${before}）`);

  // 五、按住跨過第三個出局，換局後放開不會替新投手選落點
  const isLastPitch = async () => {
    const count = (await host.received('count:update')).at(-1);
    return count.outs === 2 && count.strikes === 2;
  };
  while (pitches < 15 && !(await isLastPitch())) {
    await throwBall();
    await settle();
  }
  await press();
  await K.pitch(host, {});
  await guest.has('移動滑鼠瞄準');
  await sleep(600);
  await release();
  await sleep(500);
  check(!(await guest.text()).includes('重選落點'), '換局後放開不會選落點');
  check((await answers()).split(',').reduce((sum, n) => sum + Number(n), 0) === pitches + 1, `每球恰好回應一次（${pitches + 1} 球）`);
  await K.checkPage(guest);
}, browser.close);
