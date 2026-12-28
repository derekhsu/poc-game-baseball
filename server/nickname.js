// 暱稱的整理（純函式）。名字是別人輸入的文字，只留看得見、不會弄亂版面的部分。
// 用戶端的 client/src/nickname.js 有相同的 cleanName，由測試比對，要一起改；以這裡的結果為準。

const MAX_NAME_LENGTH = 12; // 以碼位計

// 控制、格式、私用與代理字元、預設不顯示的字元、行與段落分隔符號，以及點字空白。
// 不可改用 \p{C}：它含「尚未指定」的字元，兩端的 Unicode 版本不同時結果會不一樣
const INVISIBLE = /[\p{Cc}\p{Cf}\p{Co}\p{Cs}\p{Default_Ignorable_Code_Point}\p{Zl}\p{Zp}\u2800]/gu;

/** @returns {string | null} 整理後的名字；沒有名字時為 null */
function cleanName(value) {
  if (typeof value !== 'string') return null;
  const text = value
    .normalize('NFC')
    .replace(INVISIBLE, '')
    .replace(/(\p{M}{2})\p{M}+/gu, '$1') // 組合符號太多會疊出版面
    .replace(/\s+/g, ' ')
    .trim();
  return [...text].slice(0, MAX_NAME_LENGTH).join('').trimEnd() || null;
}

/** 伺服器只在這裡設定連線的名字。verified 表示名字是否經過登入確認，目前一律為 false，也不送給用戶端 */
function setIdentity(ws, name) {
  ws._name = cleanName(name);
  ws._verified = false;
}

module.exports = { MAX_NAME_LENGTH, cleanName, setIdentity };
