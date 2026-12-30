// 登入、登出、刪除帳號與連線身分的端對端測試。Google 是假的，設定也是測試自己的。
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { ROOT, getFreePort, startWrangler } from './helpers/wrangler.js';
import { CLIENT_ID, CLIENT_SECRET, startFakeGoogle } from './helpers/fakeGoogle.js';

const SESSION = '__Host-session';
const LOGIN = '__Host-login';

/** Set-Cookie → { 名稱: 值 } */
const cookiesOf = (response) =>
  Object.fromEntries(response.headers.getSetCookie().map((line) => {
    const [pair] = line.split(';');
    const index = pair.indexOf('=');
    return [pair.slice(0, index), pair.slice(index + 1)];
  }));
const cookieHeader = (cookies) => Object.entries(cookies).map(([name, value]) => `${name}=${value}`).join('; ');

// 同一套檢查跑兩次：直接連 Worker，以及經由 Pages 網站轉送
for (const mode of ['dev', 'pages']) {
  describe(`登入（${mode}）`, { timeout: 90000 }, () => {
    let google;
    let server;
    let base;
    let open = [];

    before(async () => {
      if (mode === 'pages') execFileSync('npm', ['run', 'build'], { cwd: ROOT, stdio: 'pipe' });
      google = await startFakeGoogle();
      const port = await getFreePort();
      base = `http://localhost:${port}`;
      // 測試的連線全部來自同一個位址
      server = await startWrangler(mode, { port, env: { ...google.env(base), AUTH_TIMEOUT_MS: 500, MAX_CONNECTIONS_PER_ADDRESS: 150 } });
    });

    after(async () => {
      for (const ws of open) ws.close();
      await server.stop();
      await google.stop();
    });

    const request = (path, options = {}) => fetch(`${base}${path}`, { redirect: 'manual', ...options });
    const post = (path, { cookies = {}, origin = base, tag } = {}) =>
      request(path, {
        method: 'POST',
        headers: { ...(origin !== null && { Origin: origin }), Cookie: cookieHeader(cookies) },
        ...(tag !== undefined && { body: new URLSearchParams({ tag }) }),
      });

    /** 走完整個登入流程。回傳 callback 的回應與 cookie */
    async function login(sub, { room, cookies, state } = {}) {
      google.sub = sub;
      const start = await request(`/auth/login${room === undefined ? '' : `?room=${encodeURIComponent(room)}`}`);
      assert.equal(start.status, 302);
      const authUrl = new URL(start.headers.get('location'));
      const authorize = await fetch(authUrl, { redirect: 'manual' });
      const back = new URL(authorize.headers.get('location'));
      if (state !== undefined) back.searchParams.set('state', state);
      const callback = await fetch(back, { redirect: 'manual', headers: { Cookie: cookieHeader(cookies ?? cookiesOf(start)) } });
      const set = cookiesOf(callback);
      return { start, authUrl, callback, set, location: callback.headers.get('location'), session: set[SESSION] ? { [SESSION]: set[SESSION] } : null };
    }

    /** 開一條 WebSocket，回傳第一則心跳與收發工具 */
    function connect({ cookies, origin = base, headers = {} } = {}) {
      return new Promise((resolve, reject) => {
        const ws = new WebSocket(`${base.replace('http', 'ws')}/ws`, {
          headers: { ...(origin !== null && { Origin: origin }), ...(cookies && { Cookie: cookieHeader(cookies) }), ...headers },
        });
        open.push(ws);
        const queue = [];
        const waiters = [];
        let hello = null;
        ws.onerror = () => reject(new Error('連不上'));
        ws.onmessage = ({ data }) => {
          const msg = JSON.parse(data);
          if (msg.type === 'heartbeat') {
            ws.send(data);
            if (hello) return;
            hello = msg;
            resolve({
              ws,
              hello,
              send: (type, payload = {}) => ws.send(JSON.stringify({ type, ...payload })),
              until: async (type) => {
                for (;;) {
                  const next = queue.shift() ?? (await new Promise((res) => { waiters.push(res); }));
                  if (next.type === type) return next;
                }
              },
            });
          } else if (waiters.length > 0) waiters.shift()(msg);
          else queue.push(msg);
        };
      });
    }

    const nameOf = async (session) => (await connect({ cookies: session })).hello.account?.name;

    it('轉到 Google 時只要求 openid，redirect_uri 是清單裡的網址，state 與 nonce 在短效 cookie', async () => {
      const { authUrl, start, callback } = await login('sub-flow');
      assert.equal(authUrl.origin, google.origin);
      assert.equal(authUrl.searchParams.get('client_id'), CLIENT_ID);
      assert.equal(authUrl.searchParams.get('scope'), 'openid');
      assert.equal(authUrl.searchParams.get('prompt'), 'select_account');
      assert.equal(authUrl.searchParams.get('response_type'), 'code');
      assert.equal(authUrl.searchParams.get('redirect_uri'), `${base}/auth/callback`);
      assert.equal(google.tokenRequests.at(-1).client_secret, CLIENT_SECRET);
      const [loginCookie] = start.headers.getSetCookie();
      assert.match(loginCookie, /^__Host-login=.+; Path=\/; HttpOnly; Secure; SameSite=Lax; Max-Age=600$/);
      for (const response of [start, callback]) assert.equal(response.headers.get('cache-control'), 'no-store');
      const set = callback.headers.getSetCookie();
      assert.ok(set.some((line) => /^__Host-session=.+; Path=\/; HttpOnly; Secure; SameSite=Lax; Max-Age=2592000$/.test(line)));
      assert.ok(set.some((line) => line.startsWith(`${LOGIN}=;`) && line.includes('Max-Age=0')));
    });

    it('登入後連線帶帳號，改名會存下來，再次登入是同一個帳號', async () => {
      const first = await login('sub-name');
      assert.equal(first.location, '/');
      const user = await connect({ cookies: first.session });
      assert.equal(user.hello.account.name, null);
      assert.equal(user.hello.account.named, false);
      assert.match(user.hello.account.tag, /^[A-Za-z0-9_-]{43}$/);
      user.send('player:set_name', { name: '阿德' });
      user.send('ping');
      await user.until('pong');
      assert.equal(await nameOf(first.session), '阿德');
      const again = await login('sub-name');
      assert.equal(await nameOf(again.session), '阿德');
      assert.ok(!cookieHeader(again.session).includes('阿德'));
    });

    it('邀請代碼在登入後帶回首頁，不合格式的忽略', async () => {
      assert.equal((await login('sub-room', { room: 'ab_-12' })).location, '/?room=AB_-12');
      for (const room of ['//evil.test', 'https://evil.test', 'ABC12', 'ABC1234', 'AB&x=1', '']) {
        assert.equal((await login('sub-room', { room })).location, '/', room);
      }
    });

    it('取消、state 不符、nonce 不符、欄位錯誤、Google 出錯或逾時都回首頁，不建立登入', async () => {
      const fails = async (setup, options) => {
        Object.assign(google, { mode: 'ok', claims: {} }, setup);
        const result = await login('sub-fail', options);
        assert.equal(result.location, options?.room ? `/?room=${options.room}&login=failed` : '/?login=failed', JSON.stringify(setup));
        assert.equal(result.session, null);
      };
      await fails({ mode: 'cancel' });
      await fails({ mode: 'cancel' }, { room: 'ABC123' });
      await fails({}, { state: 'wrong' });
      await fails({}, { cookies: {} });
      await fails({}, { cookies: { [LOGIN]: 'eyJzdGF0ZSI6IngifQ.forged' } });
      for (const claims of [{ nonce: 'other' }, { iss: 'https://evil.test' }, { aud: 'other' }, { exp: 1 }, { sub: '' }]) await fails({ claims });
      await fails({ mode: 'error' });
      await fails({ mode: 'hang' });
      Object.assign(google, { mode: 'ok', claims: {} });
    });

    it('竄改的 cookie、偽造的內部標頭與沒有 Origin 的連線都是訪客', async () => {
      const { session } = await login('sub-forge');
      const value = session[SESSION];
      assert.equal((await connect({ cookies: { [SESSION]: `x${value}` } })).hello.account, null);
      assert.equal((await connect({ cookies: { [SESSION]: value.slice(0, -2) } })).hello.account, null);
      assert.equal((await connect()).hello.account, null);
      const payload = JSON.parse(Buffer.from(value.split('.')[0], 'base64url'));
      const forged = await connect({ headers: { 'X-BB-Account': payload.id, 'X-BB-Login': '1' } });
      assert.equal(forged.hello.account, null);
      // 代碼由 Worker 算，外來的同名標頭不可蓋掉
      const tagged = await connect({ cookies: session, headers: { 'X-BB-Account-Tag': 'forged-tag' } });
      assert.notEqual(tagged.hello.account.tag, 'forged-tag');
      assert.ok(!JSON.stringify(tagged.hello).includes(payload.id));
      assert.equal((await connect({ cookies: session, origin: null })).hello.account ?? null, null);
    });

    it('外站的 Origin 連不上', async () => {
      const { session } = await login('sub-origin');
      for (const origin of ['https://evil.test', 'null', `${base}.evil.test`]) {
        await assert.rejects(connect({ cookies: session, origin }), /連不上/, origin);
      }
    });

    it('登出與刪除要來自清單內的 Origin，只接受 POST', async () => {
      const { session } = await login('sub-post');
      for (const path of ['/auth/logout', '/auth/delete']) {
        for (const origin of [null, 'null', 'https://evil.test']) {
          assert.equal((await post(path, { cookies: session, origin })).status, 403, `${path} ${origin}`);
        }
        assert.equal((await request(path, { headers: { Cookie: cookieHeader(session) } })).status, 405);
      }
      assert.equal((await connect({ cookies: session })).hello.account.name, null);
    });

    it('登出清掉 cookie；刪除帳號後舊的 cookie 只是訪客，再登入是新帳號', async () => {
      const { session } = await login('sub-delete');
      const user = await connect({ cookies: session });
      user.send('player:set_name', { name: '要刪除的人' });
      user.send('ping');
      await user.until('pong');

      const logout = await post('/auth/logout', { cookies: session });
      assert.equal(logout.status, 303);
      assert.equal(logout.headers.get('location'), '/');
      assert.equal(logout.headers.get('cache-control'), 'no-store');
      assert.match(logout.headers.getSetCookie().join(), /__Host-session=;.*Max-Age=0/);

      const removed = await post('/auth/delete', { cookies: session, tag: user.hello.account.tag });
      assert.equal(removed.status, 303);
      assert.equal(removed.headers.get('location'), '/');
      assert.match(removed.headers.getSetCookie().join(), /__Host-session=;.*Max-Age=0/);
      assert.equal((await connect({ cookies: session })).hello.account, null);
      assert.equal(await nameOf((await login('sub-delete')).session), null);
    });

    const tagOf = async (session) => (await connect({ cookies: session })).hello.account.tag;
    const assertKept = async (response, session, label) => {
      assert.equal(response.status, 303, label);
      assert.equal(response.headers.get('location'), '/?account=changed', label);
      assert.deepEqual(response.headers.getSetCookie(), [], label);
      if (session) assert.ok((await connect({ cookies: session })).hello.account, label);
    };

    it('舊分頁的代碼與目前登入的帳號不符、只登出、缺代碼或亂碼，都不刪除任何帳號', async () => {
      const a = (await login('sub-tag-a')).session;
      const b = (await login('sub-tag-b')).session;
      const oldTag = await tagOf(a);
      await assertKept(await post('/auth/delete', { cookies: b, tag: oldTag }), b, '換了帳號');
      await assertKept(await post('/auth/delete', { tag: oldTag }), a, '只登出');
      await assertKept(await post('/auth/delete', { cookies: a }), a, '缺代碼');
      await assertKept(await post('/auth/delete', { cookies: a, tag: '亂碼 !!!' }), a, '亂碼');
    });

    it('帳號刪掉後重新註冊，舊的代碼不能再用', async () => {
      const first = (await login('sub-again')).session;
      const oldTag = await tagOf(first);
      assert.equal((await post('/auth/delete', { cookies: first, tag: oldTag })).headers.get('location'), '/');
      // 帳號已經不在、代碼仍相符：算成功並清 cookie
      assert.equal((await post('/auth/delete', { cookies: first, tag: oldTag })).headers.get('location'), '/');
      const second = (await login('sub-again')).session;
      await assertKept(await post('/auth/delete', { cookies: second, tag: oldTag }), second, '重新註冊');
    });

    it('清空暱稱後帳號記得是清空的；沒取過的不算', async () => {
      const { session } = await login('sub-clear');
      const rename = async (name) => {
        const user = await connect({ cookies: session });
        user.send('player:set_name', { name });
        user.send('ping');
        await user.until('pong');
        const { account } = (await connect({ cookies: session })).hello;
        return [account.name, account.named];
      };
      assert.deepEqual(await rename('阿德'), ['阿德', true]);
      assert.deepEqual(await rename(null), [null, true]);
      assert.deepEqual(await rename('新名'), ['新名', true]);
    });

    it('登入者建立房間，雙方看到 verified', async () => {
      const { session } = await login('sub-match');
      const host = await connect({ cookies: session });
      host.send('player:set_name', { name: '阿德' });
      const guest = await connect();
      for (const player of [host, guest]) player.send('player:loaded');
      host.send('room:create');
      guest.send('room:join', { roomId: (await host.until('room:created')).roomId });
      for (const player of [host, guest]) assert.deepEqual((await player.until('game:ready')).verified, { host: true, guest: false });
    });

    it('兩個登入者打完一場，各自的個人頁面勝敗相反、比分對調', async () => {
      const players = [];
      for (const [sub, name] of [['sub-stats-a', '甲方'], ['sub-stats-b', '乙方']]) {
        const user = await connect({ cookies: (await login(sub)).session });
        user.send('player:set_name', { name });
        user.send('player:loaded');
        players.push(user);
      }
      const [host, guest] = players;
      host.send('room:create');
      guest.send('room:join', { roomId: (await host.until('room:created')).roomId });
      for (const player of players) await player.until('game:ready');
      // 上下半局各九球；下半局第一球由房主打安打
      for (const [pitcher, batter] of [[host, guest], [guest, host]]) {
        for (let i = 0; i < 9 || (batter === host && i < 12); i += 1) {
          pitcher.send('pitch:throw', { pitchType: 'fastball', targetX: 0, targetY: 0, speed: 0.5 });
          await batter.until('pitch:incoming');
          if (i === 0 && batter === host) batter.send('swing:attempt', { timing: 1, directionX: 0, directionY: 0, power: 1 });
          else batter.send('pitch:no_swing');
          // 兩邊都要讀掉，否則攻守交換後會讀到上半局留下的舊計數
          const [{ outs }] = await Promise.all([pitcher.until('count:update'), batter.until('count:update')]);
          if (outs === 3 || (batter === guest && i === 8)) break;
        }
      }
      const { score, winner } = await host.until('game:over');
      assert.equal(winner, 'host');
      for (const player of players) player.send('account:profile');
      const [a, b] = await Promise.all(players.map((player) => player.until('account:profile')));
      assert.deepEqual([a.wins, a.losses, b.wins, b.losses], [1, 0, 0, 1]);
      assert.deepEqual([a.runsFor, a.runsAgainst], [score.host, score.guest]);
      assert.deepEqual(a.recent.map(({ day, ...game }) => game), [{ score: score.host, opponentScore: score.guest, opponent: '乙方' }]);
      assert.deepEqual(b.recent.map(({ day, ...game }) => game), [{ score: score.guest, opponentScore: score.host, opponent: '甲方' }]);
    });

    it('其他的 /auth 路徑是 404，紀錄裡沒有授權碼與 sub', async () => {
      assert.equal((await request('/auth/nope')).status, 404);
      assert.ok(!/sub-|secretcode-/.test(server.output()));
    });
  });
}
