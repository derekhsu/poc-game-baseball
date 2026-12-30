// 純函式：結果畫面的「再來一局」可不可以按，以及按鈕上方的說明。
import { getOpponentName } from './playerNames.js';
import { getRematchQueueText, getReopenText } from './queueText.js';

export function getRematchView({ rematch, rematchPending, opponentLeft, rematchUnavailable, names, seat, queue }) {
  const opponent = getOpponentName(names, seat);
  const no = (message) => ({ canRematch: false, message });
  if (opponentLeft) return no(`${opponent}已離開`);
  if (rematchUnavailable === 'daily_limit') return no(getReopenText(new Date()));
  if (rematchUnavailable === 'disconnected') return no('與伺服器的連線已中斷');
  if (rematchUnavailable === 'no_response') return no('伺服器沒有回應，請回首頁');
  if (queue) return no(getRematchQueueText(queue.ahead));
  if (rematchPending || rematch.you) return no(`等待${opponent}回應...`);
  return { canRematch: true, message: rematch.opponent ? `${opponent}想再來一局` : '' };
}
