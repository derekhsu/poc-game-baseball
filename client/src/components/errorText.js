// client/src/components/errorText.js
// 錯誤代碼 → 大廳顯示的說明。代碼來自伺服器的 room:error，或關閉連線的原因（server/connections.js 的 CLOSE）。
const ERROR_TEXT = {
  login_failed: '登入沒有完成',
  delete_failed: '刪除帳號沒有完成，請再試一次',
  account_changed: '登入狀態已經改變，這次沒有刪除任何帳號。請確認右上角的帳號後再試',
  room_not_found: '找不到這個房間，請確認代碼，或請對方重新建立房間',
  room_full: '這個房間已經有兩個人，無法加入；想觀戰請向房主索取觀戰連結',
  public_room_gone: '這個房間已經有人加入、取消公開或關閉了，請選別的房間',
  room_limit: '目前的房間數已達上限，請稍後再試',
  server_full: '伺服器人數已滿，約一分鐘後會自動重試',
  unreachable: '一直連不上伺服器，可能是今天的使用量已達上限，請明天再試',
  too_many_messages: '操作過於頻繁，連線已中斷，請稍後再試',
};

export function getErrorText(code) {
  return Object.hasOwn(ERROR_TEXT, code) ? ERROR_TEXT[code] : '發生錯誤，請再試一次';
}

// 模型載入失敗的原因 → 說明。原因由 modelLoader.js 決定
const LOAD_ERROR_TEXT = {
  network: '下載球員模型失敗，請檢查網路',
  stalled: '下載球員模型太久沒有進度，請檢查網路',
  http: '伺服器上找不到球員模型',
  parse: '球員模型的檔案內容不正確',
};

export function getLoadErrorText(reason) {
  return LOAD_ERROR_TEXT[reason] ?? LOAD_ERROR_TEXT.network;
}
