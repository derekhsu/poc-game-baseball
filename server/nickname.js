// 暱稱的整理（純函式）。名字是別人輸入的文字，只留看得見、不會弄亂版面的部分。
// 用戶端的 client/src/nickname.js 有相同的 cleanName，由測試比對，要一起改；以這裡的結果為準。

const MAX_NAME_LENGTH = 12; // 以碼位計

// 控制、格式、私用與代理字元、預設不顯示的字元、行與段落分隔符號，以及點字空白。
// 不可改用 \p{C}：它含「尚未指定」的字元，兩端的 Unicode 版本不同時結果會不一樣
const INVISIBLE = /[\p{Cc}\p{Cf}\p{Co}\p{Cs}\p{Default_Ignorable_Code_Point}\p{Zl}\p{Zp}\u2800]/gu;

/**
 * 別人輸入的文字只留看得見、不會弄亂版面的部分；暱稱與聊天共用。
 * @returns {string | null} 整理後的文字，最多 maxLength 個碼位；沒有內容時為 null
 */
function cleanText(value, maxLength) {
  if (typeof value !== 'string') return null;
  const text = value
    .normalize('NFC')
    .replace(INVISIBLE, '')
    .replace(/(\p{M}{2})\p{M}+/gu, '$1') // 組合符號太多會疊出版面
    .replace(/\s+/g, ' ')
    .trim();
  return [...text].slice(0, maxLength).join('').trimEnd() || null;
}

/** @returns {string | null} 整理後的名字；沒有名字時為 null */
const cleanName = (value) => cleanText(value, MAX_NAME_LENGTH);

/**
 * 伺服器只在這裡設定連線的身分。accountId 是登入者的帳號編號，省略時沿用原本的；
 * 有帳號的名字才有勾勾（verified）。帳號編號不可送給任何用戶端，也不可寫進紀錄。
 */
function setIdentity(ws, name, accountId = ws._accountId ?? null) {
  ws._accountId = accountId;
  ws._name = cleanName(name);
  ws._verified = accountId !== null;
}

module.exports = { MAX_NAME_LENGTH, cleanText, cleanName, setIdentity };
