// 純函式：結果畫面的「再來一局」可不可以按，以及按鈕上方的說明。

export function getRematchView({ rematch, rematchPending, opponentLeft, rematchUnavailable }) {
  const no = (message) => ({ canRematch: false, message });
  if (opponentLeft) return no('對手已離開');
  if (rematchUnavailable === 'disconnected') return no('與伺服器的連線已中斷');
  if (rematchUnavailable === 'no_response') return no('伺服器沒有回應，請回首頁');
  if (rematchPending || rematch.you) return no('等待對手回應...');
  return { canRematch: true, message: rematch.opponent ? '對手想再來一局' : '' };
}
