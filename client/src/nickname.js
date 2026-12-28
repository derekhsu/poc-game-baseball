// 暱稱：整理、存在瀏覽器、送給伺服器。不碰 DOM 與 WebSocket，可用 node:test 測試；由 socket.js 使用。

export const MAX_NAME_LENGTH = 12; // 以碼位計
export const NAME_KEY = 'baseball:nickname';
export const ASKED_KEY = 'baseball:nicknameAsked'; // 從邀請連結進來時問過了

// 與 server/nickname.js 的 cleanName 相同（測試比對），要一起改；以伺服器的結果為準
const INVISIBLE = /[\p{Cc}\p{Cf}\p{Co}\p{Cs}\p{Default_Ignorable_Code_Point}\p{Zl}\p{Zp}\u2800]/gu;

/** @returns {string | null} 整理後的名字；沒有名字時為 null */
export function cleanName(value) {
  if (typeof value !== 'string') return null;
  const text = value
    .normalize('NFC')
    .replace(INVISIBLE, '')
    .replace(/(\p{M}{2})\p{M}+/gu, '$1')
    .replace(/\s+/g, ' ')
    .trim();
  return [...text].slice(0, MAX_NAME_LENGTH).join('').trimEnd() || null;
}

/** 伺服器訊息的 names → { host, guest }。舊版伺服器沒有這個欄位，缺少的都當作沒有名字 */
export function readNames(names) {
  const read = (seat) => (typeof names?.[seat] === 'string' && names[seat]) || null;
  return { host: read('host'), guest: read('guest') };
}

/**
 * @param {object} options
 * @param {() => Storage} options.getStorage 瀏覽器可能不給用（存取就丟例外），那就只在這一頁記得
 * @param {() => object} options.getStore 取得 useGameStore 的最新狀態與動作
 * @param {(type: string, payload: object) => void} options.send
 */
export function createNickname({ getStorage, getStore, send }) {
  let confirmed = null; // 使用者確定過的名字；輸入欄位（store 的 nickname）可能還打到一半
  let sent = null; // 這條連線上，伺服器知道的名字

  const read = (key) => {
    try {
      return getStorage().getItem(key);
    } catch {
      return null;
    }
  };
  const write = (key, value) => {
    try {
      if (value === null) getStorage().removeItem(key);
      else getStorage().setItem(key, value);
    } catch {
      // 存不了就算了，下次重新輸入
    }
  };

  // 沒連上時不送，連上後由 connected 補送
  const sync = () => {
    if (getStore().connectionStatus !== 'open' || confirmed === sent) return;
    sent = confirmed;
    send('player:set_name', { name: confirmed });
  };

  return {
    /** 載入頁面時呼叫一次 */
    load() {
      confirmed = cleanName(read(NAME_KEY));
      getStore().setNickname(confirmed ?? '');
    },
    /** 使用者確定輸入，或即將建立、加入房間 */
    commit() {
      confirmed = cleanName(getStore().nickname);
      getStore().setNickname(confirmed ?? '');
      write(NAME_KEY, confirmed);
      sync();
    },
    /** 每次連上時呼叫：名字記在伺服器的連線上 */
    connected() {
      sent = null;
      sync();
    },
    /** 從邀請連結進來時要不要先問名字 */
    shouldAsk: () => cleanName(read(NAME_KEY)) === null && read(ASKED_KEY) === null,
    markAsked: () => write(ASKED_KEY, '1'),
  };
}
