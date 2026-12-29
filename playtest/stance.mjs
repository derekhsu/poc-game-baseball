// playtest/stance.mjs
// 打者站位：A／D 與左右鍵移動、各端看到的位置、框的左右範圍、投出瞬間才按的移動不算、
// 內外角打不打得到、觀戰中途進場、換局歸零，並量打者的腳有沒有離開打擊區。約 1 分半。
//   node playtest/stance.mjs [--proxy 8298]

import * as K from './lib.mjs';
import { BATTER_BOXES, PLATE } from '../client/src/scene/homePlate.js';
import { getStanceShift } from '../client/src/scene/hitZone.js';

const { sleep, now, check } = K;
const options = K.readOptions({ proxy: { type: 'string', default: '8298' } });
const BOX = BATTER_BOXES.find((box) => box.maxX < 0);
const near = (a, b, tolerance) => Math.abs(a - b) <= tolerance;

// 打者模型所在的群組：站在左打擊區的那一個
const BATTER = `window.__scene?.children.flatMap(function all(o) { return [o, ...o.children.flatMap(all)]; })
  .find((o) => o.type === 'Group' && Math.abs(o.position.z - 0.5) < 1e-6 && o.position.x < -0.5)`;
// 逐格記下雙腳（腳踝與腳尖骨頭）的世界座標範圍
const FEET = `(() => {
  window.__feet = { minX: 9, maxX: -9, minZ: 9, maxZ: -9 };
  const loop = () => {
    ${BATTER}?.traverse((bone) => {
      if (!/(Left|Right)(Foot|ToeBase)$/.test(bone.name)) return;
      const [x, z] = [bone.matrixWorld.elements[12], bone.matrixWorld.elements[14]];
      __feet.minX = Math.min(__feet.minX, x);
      __feet.maxX = Math.max(__feet.maxX, x);
      __feet.minZ = Math.min(__feet.minZ, z);
      __feet.maxZ = Math.max(__feet.maxZ, z);
    });
    requestAnimationFrame(loop);
  };
  loop();
})()`;

const browser = await K.launch(options);
const proxy = await K.startProxy(Number(options.proxy), Number(new URL(options.url).port));
const guestUrl = Object.assign(new URL(options.url), { port: options.proxy }).href;
await K.run(async () => {
  const host = await browser.open('host');
  const guest = await browser.open('guest');
  const { room, watchUrl } = await K.createRoom(host, options.url, { spectate: true });
  const watcher = await browser.open('觀眾', { url: watchUrl });
  await watcher.has('還沒開始', 60000);
  await K.joinRoom(guest, guestUrl, room);
  const pages = [host, guest, watcher];
  for (const page of pages) await K.waitPlaying(page);
  await sleep(1000);
  await guest.ev(FEET);

  const xOf = (page) => page.ev(`(${BATTER}).position.x`);
  const stanceIs = async (stance, message, list = pages) => {
    await sleep(350);
    const xs = await Promise.all(list.map(xOf));
    check(xs.every((x) => near(x, -1.18 + getStanceShift(stance), 0.002)), `${message}：各端打者在站位 ${stance}（x = ${xs.map((x) => x.toFixed(3))}）`);
  };
  const moves = async () => (await guest.sent('batter:move')).map((m) => m.stance);
  const hold = async (code, ms) => {
    await guest.key('keyDown', code);
    await sleep(ms);
    await guest.key('keyUp', code);
  };
  const box = () => guest.ev(`(() => {
    const r = document.querySelector('[data-testid="hit-box"]').getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2, width: r.width };
  })()`);

  // 一、點一下移一格、按住連續移動到底
  check((await guest.text()).includes('A／D 或左右鍵可移動站位'), '打者的提示有移動站位');
  await stanceIs(0, '開賽');
  await guest.tap('KeyD');
  await stanceIs(1, '點一下 D');
  await guest.tap('ArrowLeft');
  await stanceIs(0, '點一下左鍵');
  await hold('ArrowRight', 1500);
  await stanceIs(4, '按住右鍵');
  check((await moves()).join() === '1,0,1,2,3,4', `到底後不再送（${await moves()}）`);
  await host.tap('KeyA'); // 投手與觀戰者的按鍵沒有作用
  await watcher.tap('KeyA');
  await stanceIs(4, '投手、觀眾按鍵');

  // 連點比移動間隔快、手已放開：每一下仍各移一格
  for (const [code, stance] of [['KeyA', 0], ['KeyD', 4]]) {
    for (let i = 0; i < 4; i += 1) {
      await guest.tap(code);
      await sleep(20);
    }
    await stanceIs(stance, `連點 4 次 ${code}`);
  }

  // 二、框的左右範圍跟著站位；蓄力中移動，蓄力不中斷
  const far = await K.toScreen(guest, 1.75, 0);
  await guest.mouse('mouseMoved', ...far);
  await sleep(100);
  check(near((await box()).x, far[0], 1), '站最近時框到得了右邊 52.5 公分');
  await guest.mouse('mousePressed', ...far);
  await sleep(800);
  const charged = await box();
  await hold('KeyA', 1500);
  await sleep(100);
  const moved = await box();
  check(near(moved.width, charged.width, 0.5), `蓄力中移動框寬不變（${charged.width} → ${moved.width}）`);
  check(near(moved.x, (await K.toScreen(guest, 1 / 3, 0))[0], 1), '站最遠時框最右到 10 公分');
  check((await guest.text()).includes('放開就試揮'), '移動後仍在蓄力');
  await stanceIs(-4, '按住 A');
  await guest.mouse('mouseReleased', ...far);
  await sleep(1200);

  // 一次點一格移到指定的站位
  const goTo = async (stance) => {
    const current = Math.round(((await xOf(guest)) + 1.18) / getStanceShift(1));
    for (let i = 0; i < Math.abs(stance - current); i += 1) {
      await guest.tap(stance > current ? 'KeyD' : 'KeyA');
      await sleep(130);
    }
  };

  // 三、各站位的待機、最左與最右揮棒（試揮）
  for (const stance of [-4, 0, 4]) {
    await goTo(stance);
    await stanceIs(stance, '截圖');
    await guest.shot(`batter-${stance}`);
    await host.shot(`pitcher-${stance}`);
    for (const [side, targetX] of [['left', -3], ['right', 3]]) {
      const point = await K.toScreen(guest, targetX, -0.3);
      await guest.mouse('mouseMoved', ...point);
      await guest.mouse('mousePressed', ...point);
      await guest.mouse('mouseReleased', ...point);
      await guest.shot(`swing-${stance}-${side}`);
      await sleep(1100);
    }
  }
  const feet = await guest.ev('__feet');
  check(
    feet.minX > BOX.minX && feet.maxX < BOX.maxX && feet.minZ > BOX.minZ && feet.maxZ < BOX.maxZ && feet.maxX < -PLATE.width / 2,
    `腳一直在打擊區內、不踩本壘板（x ${feet.minX.toFixed(2)}～${feet.maxX.toFixed(2)}，z ${feet.minZ.toFixed(2)}～${feet.maxZ.toFixed(2)}）`,
  );

  // 四、投手的棒球虛影移到靠打者那一側，打者站最近（截圖人工看）
  for (const targetY of [-0.5, 0.5, 1.2]) {
    await host.mouse('mouseMoved', ...(await K.toScreen(host, -1.6, targetY)));
    await sleep(200);
    await host.shot(`pitcher-aim-inside-${targetY}`);
  }

  let pitches = 0;
  const lastResult = async () => (await host.received('hit:result')).at(-1);
  const finish = async () => {
    await host.waitCount('hit:result', pitches);
    pitches += 1;
    await K.waitResultDone(host, await lastResult());
    await sleep(500);
  };

  // 五、投出瞬間才按的移動不算：打者那一端晚 0.4 秒收到球路
  proxy.setDelay(400);
  await sleep(1000);
  const before = (await moves()).length;
  await K.pitch(host, {});
  await host.waitCount('pitch:confirmed', 0);
  await guest.tap('KeyA'); // 站位 4：這時打者還不知道球投出了
  check((await moves()).length === before + 1, '打者端自己移了一格');
  await guest.waitCount('pitch:incoming', 0);
  await stanceIs(4, '投出後回到固定的位置');
  await guest.tap('KeyA');
  check((await moves()).length === before + 1, '球在飛時按鍵沒有作用');
  proxy.setDelay(0);
  await finish();

  // 六、內外角：站位決定打不打得到（+1.5 是外角 45 公分，-1.5 是內角）
  for (const [stance, targetX, inPlay] of [[-4, 1.5, false], [4, 1.5, true], [4, -1.5, false], [-4, -1.5, true]]) {
    await goTo(stance);
    await stanceIs(stance, '移動');
    const since = now();
    await K.pitch(host, { targetX });
    await K.swing(guest, since, { held: 80 });
    await host.waitCount('hit:result', pitches);
    const result = await lastResult();
    check(!!result.play === inPlay, `站位 ${stance} 打 ${targetX > 0 ? '外' : '內'}角球：${result.outcome}`);
    await finish();
  }

  // 七、中途進場看到目前的站位
  const late = await browser.open('晚到的觀眾', { url: watchUrl });
  await K.waitPlaying(late);
  await stanceIs(-4, '中途進場', [host, guest, watcher, late]);

  // 八、換局歸零
  while (pitches < 25 && (await host.count('inning:switch')) === 0) {
    await K.pitch(host, {});
    await finish();
  }
  await stanceIs(0, '換局', [host, guest, watcher, late]);
  await host.tap('KeyD'); // 換局後房主是打者
  await stanceIs(1, '新打者移動', [host, guest, watcher, late]);
  for (const page of [host, guest]) await K.checkPage(page);
}, async () => {
  proxy.stop();
  await browser.close();
});
