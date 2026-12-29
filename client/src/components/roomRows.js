// client/src/components/roomRows.js
// 公開房間列表的各列（純函式）。游標在列表內時各列的順序與位置不變，
// 否則列表更新的瞬間，玩家正要按的位置會換成別間。

import { TEAM_NAMES } from '../store/scoreSelectors.js';

/**
 * 一列要顯示的文字。有人取名時多一行 title（房主，或比賽雙方分開放，才能各自截斷）；
 * 都沒有取名時只有原本的 detail。勾勾（verified）只跟著暱稱，隊伍名稱沒有。
 */
export function getRowLines({ name, names, verified }, detail) {
  if (name) return { title: [{ name, verified: verified === true }], detail };
  if (!names?.host && !names?.guest) return { title: null, detail };
  const title = ['host', 'guest'].map((seat) => ({
    name: names[seat] ?? TEAM_NAMES[seat],
    verified: Boolean(names[seat]) && verified?.[seat] === true,
  }));
  return { title, detail };
}

/** 伺服器的列表 → 各列，順序相同。每列的 id 是列表代碼或觀戰代碼 */
export function toRows(rooms) {
  if (!rooms) return [];
  return [
    ...rooms.waiting.map((room) => ({ ...room, id: room.listId })),
    ...rooms.playing.map((room) => ({ ...room, id: room.watchId })),
  ];
}

/** 維持 held 的順序：還在的用最新內容，已經不在的標上 isGone，新房間不加入 */
export function holdRows(held, latest) {
  const byId = new Map(latest.map((row) => [row.id, row]));
  return held.map((row) => byId.get(row.id) ?? { ...row, isGone: true });
}

/** 有沒有因為維持順序而還沒顯示的新房間 */
export function hasNewRows(held, latest) {
  const ids = new Set(held.map((row) => row.id));
  return latest.some((row) => !ids.has(row.id));
}
