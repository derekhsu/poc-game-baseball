// 首頁的公開房間列表：等待時間的文字、錯誤說明，以及列表與開關在 store 中的存續。
import { beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { useGameStore } from '../src/store/useGameStore.js';
import { getWaitedText } from '../src/components/waitedText.js';
import { getErrorText } from '../src/components/errorText.js';
import { hasNewRows, holdRows, toRows } from '../src/components/roomRows.js';

const INITIAL = useGameStore.getState();
const get = () => useGameStore.getState();
const ROOMS = { waiting: [{ listId: 'a', waitedSec: 3 }], playing: [], receivedAt: 0 };

describe('等待時間的文字', () => {
  it('不到一分鐘、分鐘與小時；不合理的值當作剛開始', () => {
    const cases = [[0, '剛開始等'], [59.9, '剛開始等'], [60, '已等 1 分鐘'], [3599, '已等 59 分鐘'], [3600, '已等 1 小時'], [7380, '已等 2 小時 3 分鐘'], [-5, '剛開始等'], [NaN, '剛開始等']];
    for (const [sec, text] of cases) assert.equal(getWaitedText(sec), text, String(sec));
  });
});

it('搶先、取消公開與關閉有自己的說明', () => {
  assert.match(getErrorText('public_room_gone'), /加入.*取消公開.*關閉/);
});

describe('store', () => {
  beforeEach(() => useGameStore.setState(INITIAL, true));

  it('連線不是 open 時清掉列表，才不會顯示過時的房間；連上不清', () => {
    get().setPublicRooms(ROOMS);
    get().setConnectionStatus('open');
    assert.equal(get().publicRooms, ROOMS);
    for (const status of ['offline', 'connecting']) {
      get().setPublicRooms(ROOMS);
      get().setConnectionStatus(status);
      assert.equal(get().publicRooms, null);
    }
  });

  it('公開狀態屬於單場比賽，列表不是', () => {
    get().setPublicRooms(ROOMS);
    get().setIsPublic(true);
    get().resetMatch();
    assert.equal(get().isPublic, false);
    assert.equal(get().publicRooms, ROOMS);
  });
});

describe('等待進房的回應', () => {
  beforeEach(() => useGameStore.setState(INITIAL, true));

  it('送出時清掉舊的提示並開始等待；列表推送不會解除', () => {
    get().setLobbyError('room_full');
    get().setConnectionLost(true);
    get().startRoomRequest();
    assert.deepEqual([get().isRequestingRoom, get().lobbyError, get().connectionLost], [true, null, false]);
    get().setPublicRooms(ROOMS);
    assert.equal(get().isRequestingRoom, true);
  });

  it('收到錯誤、進入房間、開賽或連線中斷時解除；進入房間會清掉舊的說明', () => {
    const endings = {
      錯誤: [() => get().endRoomRequest('public_room_gone'), 'public_room_gone'],
      進入房間: [() => get().endRoomRequest(), null],
      開賽或回到大廳: [() => get().resetMatch(), null],
      連線中斷: [() => get().setConnectionStatus('offline'), 'room_full'],
    };
    for (const [name, [end, error]] of Object.entries(endings)) {
      get().startRoomRequest();
      get().setLobbyError('room_full');
      end();
      assert.deepEqual([get().isRequestingRoom, get().lobbyError], [false, error], name);
    }
  });
});

describe('游標在列表內時的各列', () => {
  const w = (listId, waitedSec = 0) => ({ listId, waitedSec });
  const p = (watchId, watching = 0) => ({ watchId, watching });
  const list = (waiting, playing = []) => ({ waiting, playing });
  const ids = (rows) => rows.map((row) => `${row.id}${row.isGone ? '×' : ''}`).join(' ');

  it('平常照伺服器的順序；沒有列表時是空的', () => {
    assert.equal(ids(toRows(list([w('a'), w('b')], [p('x')]))), 'a b x');
    assert.deepEqual(toRows(null), []);
  });

  it('按住順序：不在的原地註明，新的不出現，還在的更新內容', () => {
    const held = toRows(list([w('a', 1), w('b', 1)], [p('x', 0)]));
    const rows = holdRows(held, toRows(list([w('new', 9), w('b', 5)], [p('x', 3), p('y')])));
    assert.equal(ids(rows), 'a× b x');
    assert.equal(rows[1].waitedSec, 5);
    assert.equal(rows[2].watching, 3);
  });

  it('連續更新都以同一份順序為準；又出現的恢復可按', () => {
    const held = toRows(list([w('a'), w('b')]));
    assert.equal(ids(holdRows(held, toRows(list([w('b')])))), 'a× b');
    assert.equal(ids(holdRows(held, toRows(list([w('b'), w('a')])))), 'a b');
    assert.equal(ids(holdRows(held, [])), 'a× b×');
  });

  it('知道有沒有被擋住的新房間', () => {
    const held = toRows(list([w('a')]));
    assert.equal(hasNewRows(held, toRows(list([w('a')]))), false);
    assert.equal(hasNewRows(held, []), false);
    assert.equal(hasNewRows(held, toRows(list([w('b')]))), true);
  });
});
