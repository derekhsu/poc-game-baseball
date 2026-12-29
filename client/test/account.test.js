// 登入相關的純函式：帳號欄位、網址上的提示、登入連結、帳號暱稱與瀏覽器暱稱的先後、勾勾。
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { getLoginUrl, readAccount, readAuthReturn } from '../src/account.js';
import { greet } from '../src/greeting.js';
import { NAME_KEY, createNickname, readVerified } from '../src/nickname.js';
import { getRowLines } from '../src/components/roomRows.js';
import { getErrorText } from '../src/components/errorText.js';

describe('readAccount', () => {
  it('沒有欄位是不能登入、null 是訪客、物件是登入者', () => {
    assert.equal(readAccount({ type: 'heartbeat' }), undefined); // 舊伺服器、Node 伺服器與舊網址
    assert.equal(readAccount({ account: null }), null);
    assert.deepEqual(readAccount({ account: { name: '阿德', named: true, tag: 'T' } }), { name: '阿德', named: true, tag: 'T' });
    for (const name of [null, undefined, 5, '']) assert.deepEqual(readAccount({ account: { name } }), { name: null, named: false, tag: '' });
    assert.equal(readAccount({ account: { name: '阿德' } }).named, true); // 有名字就是取過
  });
});

describe('登入後回來的網址', () => {
  it('取出提示並把參數拿掉，其他參數保留', () => {
    assert.deepEqual(readAuthReturn('https://a.test/?login=failed'), { error: 'login_failed', url: 'https://a.test/' });
    assert.deepEqual(readAuthReturn('https://a.test/?room=ABC123&login=failed'), { error: 'login_failed', url: 'https://a.test/?room=ABC123' });
    assert.deepEqual(readAuthReturn('https://a.test/?account=delete_failed'), { error: 'delete_failed', url: 'https://a.test/' });
    assert.deepEqual(readAuthReturn('https://a.test/?account=changed'), { error: 'account_changed', url: 'https://a.test/' });
    assert.equal(readAuthReturn('https://a.test/?room=ABC123'), null);
    assert.equal(readAuthReturn('https://a.test/?login=<script>'), null);
  });

  it('兩種失敗都有說明', () => {
    assert.equal(getErrorText('login_failed'), '登入沒有完成');
    assert.equal(getErrorText('delete_failed'), '刪除帳號沒有完成，請再試一次');
    assert.equal(getErrorText('account_changed'), '登入狀態已經改變，這次沒有刪除任何帳號。請確認右上角的帳號後再試');
  });

  it('登入連結帶著邀請代碼', () => {
    assert.equal(getLoginUrl(null), '/auth/login');
    assert.equal(getLoginUrl('AB_-12'), '/auth/login?room=AB_-12');
    assert.equal(getLoginUrl('a&b=1'), '/auth/login?room=a%26b%3D1');
  });
});

function setupNickname(stored) {
  const storage = new Map(stored === undefined ? [] : [[NAME_KEY, stored]]);
  const state = { nickname: '', connectionStatus: 'open', account: undefined };
  const store = {
    ...state,
    setNickname(nickname) { store.nickname = nickname; },
    setAccount(account) { store.account = account; },
  };
  const sent = [];
  const nickname = createNickname({
    getStorage: () => ({ getItem: (key) => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value), removeItem: (key) => storage.delete(key) }),
    getStore: () => store,
    send: (type, payload) => sent.push([type, payload]),
  });
  nickname.load();
  return { nickname, store, sent, storage };
}

describe('帳號的暱稱', () => {
  it('帳號有暱稱就填進欄位並當作已確定，不送瀏覽器裡的舊名字', () => {
    const { nickname, store, sent, storage } = setupNickname('舊名字');
    store.account = { name: '阿德' };
    nickname.connected('阿德');
    assert.equal(store.nickname, '阿德');
    nickname.commit();
    assert.deepEqual(sent, []);
    assert.equal(storage.get(NAME_KEY), '舊名字'); // 換帳號或登出後，瀏覽器裡的還是原本的
  });

  it('登入中確定暱稱只更新帳號與欄位，不寫進瀏覽器', () => {
    for (const stored of [undefined, '訪客名']) {
      const { nickname, store, sent, storage } = setupNickname(stored);
      store.account = { name: '阿德' };
      nickname.connected('阿德');
      for (const typed of ['阿德', '新名字', '']) {
        store.nickname = typed;
        nickname.commit();
      }
      assert.equal(storage.get(NAME_KEY), stored);
      assert.deepEqual(sent.map(([, payload]) => payload.name), ['新名字', null]);
    }
  });

  it('帳號沒有暱稱時送出瀏覽器裡的，畫面上的帳號名字一起補上', () => {
    const { nickname, store } = setupNickname('舊名字');
    store.account = { name: null };
    nickname.connected(null);
    assert.deepEqual(store.account, { name: '舊名字' });
  });

  it('原本是帳號的名字、重連時不是登入者：回到瀏覽器裡的名字', () => {
    // 登出或刪除帳號後按上一頁、cookie 過期後重連
    for (const [stored, after] of [['訪客名', null], [undefined, null], ['訪客名', undefined]]) {
      const { nickname, store, sent, storage } = setupNickname(stored);
      store.account = { name: '阿德' };
      nickname.connected('阿德');
      store.account = after;
      nickname.connected(null);
      assert.equal(store.nickname, stored ?? '');
      assert.deepEqual(sent, stored ? [['player:set_name', { name: stored }]] : []);
      nickname.commit();
      assert.equal(storage.get(NAME_KEY), stored);
      assert.ok(!sent.some(([, payload]) => payload.name === '阿德'));
    }
  });

  it('帳號原本沒有暱稱、登入中才取的名字，登出後也不留下', () => {
    const { nickname, store } = setupNickname();
    store.account = { name: null };
    nickname.connected(null);
    store.nickname = '登入時取的';
    nickname.commit();
    store.account = null;
    nickname.connected(null);
    assert.equal(store.nickname, '');
  });

  it('訪客一般斷線重連照舊：送出確定過的名字，欄位裡打到一半的字留著', () => {
    const { nickname, store, sent } = setupNickname('訪客名');
    store.account = null;
    nickname.connected(null);
    store.nickname = '打到一半';
    sent.length = 0;
    nickname.connected(null);
    assert.equal(store.nickname, '打到一半');
    assert.deepEqual(sent, [['player:set_name', { name: '訪客名' }]]);
  });

  it('只是連上時不把帳號的暱稱寫進瀏覽器', () => {
    const { nickname, storage } = setupNickname();
    nickname.connected('阿德');
    assert.equal(storage.has(NAME_KEY), false);
  });

  it('帳號沒有暱稱時照舊送出瀏覽器裡的', () => {
    const { nickname, sent } = setupNickname('舊名字');
    nickname.connected(null);
    assert.deepEqual(sent, [['player:set_name', { name: '舊名字' }]]);
  });

  it('登入者改名後，畫面上的帳號名字一起更新', () => {
    const { nickname, store, sent } = setupNickname();
    store.account = { name: '阿德' };
    nickname.connected('阿德');
    store.nickname = ' 新名字 ';
    nickname.commit();
    assert.deepEqual(store.account, { name: '新名字' });
    assert.deepEqual(sent, [['player:set_name', { name: '新名字' }]]);
  });

  it('帳號清空過暱稱：欄位清空、不送瀏覽器裡的舊名字，重連後仍是空的', () => {
    const { nickname, store, sent, storage } = setupNickname('舊名');
    store.account = { name: null, named: true, tag: 'T' };
    for (let i = 0; i < 2; i += 1) {
      nickname.connected(null, true);
      assert.equal(store.nickname, '');
      nickname.commit();
    }
    assert.deepEqual(sent, []);
    assert.equal(storage.get(NAME_KEY), '舊名');
    // 清空後可以再取新名字
    store.nickname = '新名';
    nickname.commit();
    assert.deepEqual(sent, [['player:set_name', { name: '新名' }]]);
    // 登出後回到瀏覽器裡的名字
    store.account = null;
    nickname.connected(null, false);
    assert.equal(store.nickname, '舊名');
  });

  it('改名與連上時保留帳號的其他欄位', () => {
    const { nickname, store } = setupNickname('舊名');
    store.account = { name: null, named: false, tag: 'T' };
    nickname.connected(null, false);
    assert.equal(store.account.tag, 'T');
    store.nickname = '新名';
    nickname.commit();
    assert.deepEqual([store.account.name, store.account.tag], ['新名', 'T']);
  });

  it('greet 把 named 一起交給 nickname', () => {
    const log = [];
    greet({ isModelLoaded: false, send: () => {}, nickname: { connected: (...args) => log.push(args) }, watching: null, joinFromShareLink: () => {}, accountName: null, isNamed: true });
    assert.deepEqual(log, [[null, true]]);
  });

  it('greet 把帳號的暱稱交給 nickname，之後才加入房間', () => {
    const log = [];
    greet({
      isModelLoaded: false,
      send: () => {},
      nickname: { connected: (name) => log.push(['name', name]) },
      watching: null,
      joinFromShareLink: () => log.push(['join']),
      accountName: '阿德',
    });
    assert.deepEqual(log, [['name', '阿德'], ['join']]);
  });
});

describe('勾勾', () => {
  it('缺少或不是 true 都當作沒有登入', () => {
    const none = { host: false, guest: false };
    for (const value of [undefined, null, {}, { host: 1, guest: 'true' }]) assert.deepEqual(readVerified(value), none);
    assert.deepEqual(readVerified({ host: true }), { host: true, guest: false });
  });

  it('列表的名字帶著勾勾；沒有名字的沒有勾勾', () => {
    assert.deepEqual(getRowLines({ name: '阿德', verified: true }, '等').title, [{ name: '阿德', verified: true }]);
    assert.deepEqual(getRowLines({ name: '阿德' }, '等').title, [{ name: '阿德', verified: false }]);
    assert.deepEqual(getRowLines({ names: { host: '小明', guest: null }, verified: { host: false, guest: true } }, '賽').title, [
      { name: '小明', verified: false },
      { name: '藍隊', verified: false },
    ]);
    assert.equal(getRowLines({ name: null, verified: true }, '等').title, null);
  });
});
