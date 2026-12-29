// 登入的純函式：設定何時成立、簽章的 cookie、ID token 的檢查。
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { accountTag, checkClaims, readAuthConfig, readCookie, signToken, verifyAccountTag, verifyToken } from '../src/auth.js';
import { handleAuth } from '../src/authRoutes.js';
import { findForbiddenSettings } from '../scripts/check-config.mjs';

const ENV = { AUTH_ORIGINS: 'https://example.test', GOOGLE_CLIENT_ID: 'id', GOOGLE_CLIENT_SECRET: 'secret', SESSION_KEY: 'key' };
const FAKE = { GOOGLE_AUTH_URL: 'http://127.0.0.1:1/auth', GOOGLE_TOKEN_URL: 'http://127.0.0.1:1/token' };

describe('登入設定', () => {
  it('四個值缺任何一個就不提供登入', () => {
    assert.ok(readAuthConfig(ENV));
    for (const name of Object.keys(ENV)) {
      for (const value of [undefined, '']) assert.equal(readAuthConfig({ ...ENV, [name]: value }), null, name);
    }
  });

  it('清單只收完整的來源', () => {
    const config = readAuthConfig({ ...ENV, AUTH_ORIGINS: ' http://localhost:8293 , http://localhost:8294,https://a.test/path, junk' });
    assert.deepEqual(config.origins, ['http://localhost:8293', 'http://localhost:8294']);
    assert.equal(readAuthConfig({ ...ENV, AUTH_ORIGINS: 'junk' }), null);
  });

  it('清單全是 localhost 時才能覆寫 Google 的網址', () => {
    const local = readAuthConfig({ ...ENV, ...FAKE, AUTH_ORIGINS: 'http://localhost:8293,http://localhost:8294' });
    assert.equal(local.authUrl, FAKE.GOOGLE_AUTH_URL);
    assert.equal(local.tokenUrl, FAKE.GOOGLE_TOKEN_URL);
    for (const origins of ['https://example.test', 'http://localhost:8293,https://example.test', 'http://localhost.example.test']) {
      const config = readAuthConfig({ ...ENV, ...FAKE, AUTH_ORIGINS: origins });
      assert.equal(config.authUrl, 'https://accounts.google.com/o/oauth2/v2/auth', origins);
      assert.equal(config.tokenUrl, 'https://oauth2.googleapis.com/token', origins);
    }
  });
});

describe('簽章的 cookie', () => {
  const data = { id: 'a', exp: 2000 };

  it('簽了就驗得回來', async () => {
    assert.deepEqual(await verifyToken('key', 'session', await signToken('key', 'session', data), 1000), data);
  });

  it('過期、換金鑰、換用途、竄改與亂填都不接受', async () => {
    const token = await signToken('key', 'session', data);
    const [, mac] = token.split('.');
    const forged = `${Buffer.from(JSON.stringify({ id: 'b', exp: 2000 })).toString('base64url')}.${mac}`;
    assert.equal(await verifyToken('key', 'session', token, 2000), null);
    assert.equal(await verifyToken('other', 'session', token, 1000), null);
    assert.equal(await verifyToken('key', 'login', token, 1000), null);
    for (const bad of [forged, `${token}x`, 'abc', 'a.b.c', '%%%.%%%', '', undefined]) {
      assert.equal(await verifyToken('key', 'session', bad, 1000), null, String(bad));
    }
  });

  it('從 Cookie 標頭取出指定的值', () => {
    assert.equal(readCookie('a=1; __Host-session=x.y; b=2', '__Host-session'), 'x.y');
    assert.equal(readCookie('x__Host-session=no', '__Host-session'), undefined);
    assert.equal(readCookie(null, 'a'), undefined);
  });
});

describe('ID token 的檢查', () => {
  const expected = { clientId: 'id', nonce: 'n', now: 1000_000 };
  const good = { iss: 'https://accounts.google.com', aud: 'id', nonce: 'n', exp: 2000, sub: '123' };

  it('五項都對才接受', () => {
    assert.equal(checkClaims(good, expected), '123');
    assert.equal(checkClaims({ ...good, iss: 'accounts.google.com' }, expected), '123');
    for (const wrong of [{ iss: 'https://evil.test' }, { aud: 'other' }, { nonce: 'other' }, { exp: 1000 }, { exp: '2000' }, { sub: '' }, { sub: 123 }]) {
      assert.equal(checkClaims({ ...good, ...wrong }, expected), null, JSON.stringify(wrong));
    }
    assert.equal(checkClaims(null, expected), null);
  });
});

describe('刪除帳號', () => {
  const config = readAuthConfig(ENV);
  const tagOf = (id) => accountTag(config.sessionKey, id);
  const remove = async ({ id = 'a', body, deleteAccount } = {}) => {
    const deleted = [];
    const headers = { Origin: 'https://example.test' };
    if (id) headers.Cookie = `__Host-session=${await signToken(config.sessionKey, 'session', { id, exp: Date.now() + 60_000 })}`;
    const request = new Request('https://example.test/auth/delete', {
      method: 'POST', headers, body: typeof body === 'string' ? new URLSearchParams(body) : body, duplex: 'half',
    });
    const response = await handleAuth(request, config, {
      deleteAccount: async (target) => {
        deleted.push(target);
        return deleteAccount ? deleteAccount() : true;
      },
    });
    return { response, deleted };
  };
  const refused = ({ response, deleted }, label) => {
    assert.equal(response.status, 303, label);
    assert.equal(response.headers.get('location'), '/?account=changed', label);
    assert.deepEqual(response.headers.getSetCookie(), [], label); // 不動 cookie
    assert.deepEqual(deleted, [], label);
  };

  it('代碼只有 MAC，讀不出帳號編號，每個帳號不同', async () => {
    const tag = await tagOf('account-secret-1');
    assert.match(tag, /^[A-Za-z0-9_-]{43}$/);
    assert.ok(!Buffer.from(tag, 'base64url').toString().includes('account'));
    assert.notEqual(tag, await tagOf('account-secret-2'));
    assert.equal(await verifyAccountTag(config.sessionKey, 'account-secret-1', tag), true);
    for (const bad of [undefined, null, '', '!!!', 'a'.repeat(43), await tagOf('account-secret-2')]) {
      assert.equal(await verifyAccountTag(config.sessionKey, 'account-secret-1', bad), false, String(bad));
    }
  });

  it('代碼與 cookie 的帳號相符才刪除並清掉 cookie；帳號已經不在也算成功', async () => {
    const { response, deleted } = await remove({ body: `tag=${await tagOf('a')}` });
    assert.deepEqual(deleted, ['a']);
    assert.equal(response.headers.get('location'), '/');
    assert.match(response.headers.getSetCookie().join(), /__Host-session=;.*Max-Age=0/);
  });

  it('沒有登入、沒帶代碼、代碼不符、亂碼、本文太大或讀不出來都不刪除', async () => {
    refused(await remove({ id: null, body: `tag=${await tagOf('a')}` }), '沒有登入');
    refused(await remove(), '沒有本文');
    refused(await remove({ body: 'other=1' }), '沒帶代碼');
    refused(await remove({ body: `tag=${await tagOf('b')}` }), '另一個帳號的代碼');
    refused(await remove({ body: 'tag=%%%亂碼' }), '亂碼');
    refused(await remove({ body: `tag=${await tagOf('a')}&pad=${'x'.repeat(5000)}` }), '本文太大');
    const broken = new ReadableStream({ start(controller) { controller.error(new Error('斷了')); } });
    refused(await remove({ body: broken }), '讀不出來');
  });

  it('回傳失敗或丟出例外都轉回首頁說明，保留登入', async () => {
    for (const deleteAccount of [() => false, () => Promise.reject(new Error('物件重新啟動'))]) {
      const { response } = await remove({ body: `tag=${await tagOf('a')}`, deleteAccount });
      assert.equal(response.status, 303);
      assert.equal(response.headers.get('location'), '/?account=delete_failed');
      assert.deepEqual(response.headers.getSetCookie(), []);
    }
  });
});

describe('部署前檢查', () => {
  it('wrangler.jsonc 不可有覆寫 Google 網址的設定與機密', () => {
    assert.deepEqual(findForbiddenSettings('{ "vars": { "AUTH_ORIGINS": "https://a.test" } } // GOOGLE_AUTH_URL 只在本機用'), []);
    assert.deepEqual(findForbiddenSettings('{ "vars": { "GOOGLE_TOKEN_URL": "x", "SESSION_KEY": "y" } }'), ['GOOGLE_TOKEN_URL', 'SESSION_KEY']);
  });
});
