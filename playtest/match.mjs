// playtest/match.mjs
// 打完整一場：兩位玩家（可加觀眾）以真實滑鼠投打，逐球比對各端的結果、計數與記分板。約 2 分半鐘。
//   node playtest/match.mjs                    只有兩位玩家
//   node playtest/match.mjs --spectators 2     加兩位觀眾，第二位切到打者後方

import * as K from './lib.mjs';

const { sleep, now, check } = K;
const options = K.readOptions({ spectators: { type: 'string', default: '0' } });
const { url, out } = options;
const spectators = Number(options.spectators);

// 每一球的打法；take 為不揮棒，用完後一律 take。四次壞球 → 三振 → 打出去、界外、蓄滿、揮空
const PLAN = ['ball', 'ball', 'ball', 'ball', 'take', 'hit', 'foul', 'full', 'miss', ...Array(8).fill('take'), 'hit'];
const SWINGS = { hit: {}, foul: { late: 105 }, full: { held: 800 }, miss: { offsetY: 1.6 } };
const MAX_PITCHES = 45;

const PLAYER_ONLY = ['game:ready', 'room:loading', 'opponent:disconnected', 'room:waiting', 'room:rematch', 'pitch:confirmed'];
const withoutTime = ({ t, ...message }) => JSON.stringify(message);
const allSame = (values) => new Set(values).size === 1;

const browser = await K.launch(options);
await K.run(async () => {
  const host = await browser.open('host');
  const guest = await browser.open('guest');
  const { room, watchUrl } = await K.createRoom(host, url, { spectate: spectators > 0 });
  const watchers = [];
  for (let i = 0; i < spectators; i += 1) {
    const watcher = await browser.open(`觀眾${i + 1}`, { url: watchUrl });
    await watcher.has('還沒開始', 60000);
    watchers.push(watcher);
  }
  await K.joinRoom(guest, url, room);
  const pages = [host, guest, ...watchers];
  for (const page of pages) await K.waitPlaying(page);
  if (watchers[1]) await watchers[1].press('切換到打者後方');
  await sleep(1000);
  for (const page of pages) await page.shot(`start-${page.name}`);

  let [pitcher, batter] = [host, guest];
  const outcomes = new Set();
  let pitches = 0;
  let over = false;
  while (!over && pitches < MAX_PITCHES) {
    const kind = PLAN[pitches] ?? 'take';
    const spot = pitches % 3;
    const target =
      kind === 'ball' ? { targetX: 1.5 } : { targetX: [0, -0.5, 0.5][spot], targetY: [0, 0.5, -0.5][spot] };
    const since = now();
    const before = await Promise.all(pages.map((page) => page.count('hit:result')));
    await K.pitch(pitcher, { ...target, type: K.PITCH_TYPES[pitches % K.PITCH_TYPES.length] });
    if (SWINGS[kind]) await K.swing(batter, since, SWINGS[kind]);
    for (const [i, page] of pages.entries()) await page.waitCount('hit:result', before[i]);
    const results = await Promise.all(pages.map(async (page) => (await page.received('hit:result')).at(-1)));
    if (results[0].play) for (const page of pages) await page.shot(`pitch${pitches}-${page.name}`);
    await Promise.all(pages.map((page, i) => K.waitResultDone(page, results[i])));
    await sleep(350);

    over = (await host.count('game:over')) > 0;
    const counts = await Promise.all(pages.map(async (page) => (await page.received('count:update')).at(-1)));
    const boards = over ? [] : await Promise.all(pages.map((page) => K.readBoard(page, page === host ? 'host' : 'guest')));
    const same = allSame(results.map(withoutTime)) && allSame(counts.map(withoutTime)) && (over || allSame(boards));
    check(same, `第 ${pitches + 1} 球（${kind}）${results[0].label}，各端一致：${boards[0] ?? '比賽結束'}`);
    if (!same) console.log('       ', JSON.stringify({ results, counts, boards }));
    K.writeLine(out, 'match.jsonl', { pitch: pitches + 1, kind, results, counts, boards });
    outcomes.add(results[0].outcome);
    pitches += 1;

    if (!over && pitcher === host && (await host.count('inning:switch')) > 0) {
      [pitcher, batter] = [guest, host];
      await sleep(1000);
      for (const page of pages) await page.shot(`bottom-${page.name}`);
    }
  }

  await sleep(2000);
  check(over, `比賽打完，共 ${pitches} 球`);
  check(outcomes.size >= 4, `出現的結果：${[...outcomes].join('、')}`);
  const endings = await Promise.all(pages.map(async (page) => (await page.received('game:over')).at(-1)));
  check(endings[0] && allSame(endings.map((e) => e && withoutTime(e))), `勝負一致：${endings[0] && withoutTime(endings[0])}`);

  for (const page of pages) {
    await page.shot(`end-${page.name}`);
    await K.checkPage(page);
  }
  // 每一球恰好回應一次，漏送或多送都會讓雙方卡住或跳球
  for (const page of [host, guest]) {
    const incoming = await page.count('pitch:incoming');
    const answers = (await page.sent('swing:attempt')).length + (await page.sent('pitch:no_swing')).length;
    check(incoming > 0 && incoming === answers, `${page.name} 當打者時收到 ${incoming} 球、回應 ${answers} 次`);
  }

  // 房間代碼只有房主拿得到，觀戰代碼也是；觀眾不會收到玩家專用的訊息
  const watchId = watchUrl && new URL(watchUrl).searchParams.get('watch');
  for (const page of pages.slice(1)) {
    const raw = await page.ev(`__recv.map((m) => m[2]).join('\\n')`);
    check(!raw.includes(room) && !(watchId && raw.includes(watchId)), `${page.name} 收到的訊息沒有房間代碼或觀戰代碼`);
  }
  for (const page of watchers) {
    const types = await page.ev('__recv.map((m) => m[1].type)');
    check(!types.some((type) => PLAYER_ONLY.includes(type)), `${page.name} 沒有收到玩家專用的訊息`);
    check(await page.ev('__socks.every((s) => s.readyState === 3)'), `${page.name} 比賽結束後連線已關閉`);
  }
  if (!spectators) {
    for (const page of pages) check(!/觀戰|觀看/.test(await page.text()), `${page.name} 沒開放觀戰，結束畫面沒有觀戰字樣`);
  }
}, browser.close);
