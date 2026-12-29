// client/src/components/resultText.js
// 判定結果 → 畫面上的大字與打者的揮棒動畫（純函式）。結果由伺服器判定，這裡只決定怎麼顯示。
// 參數都是 hit:result 的內容：{ outcome, label, swung, swing, play }，球飛出去時才有 play。

const RED = '#ff4444';
const BLUE = '#44aaff';
const ORANGE = '#ffaa00';
const OUT = '#ff6b6b';

/**
 * @returns {{ text: string, color: string, big: boolean }} big 為加大並閃動
 */
export function getResultText({ outcome, label, swung, play }) {
  const show = (text, color, big = false) => ({ text: `${text} ${label}`, color, big });
  const byInfield = play?.by === 'infield'; // 沒進任何守備圈，由整片內野處理

  switch (outcome) {
    case 'strike': return show(swung ? '揮空' : '好球', RED);
    case 'ball': return show(label === 'WALK' ? '保送' : '壞球', BLUE);
    case 'foul': return show(play ? '界外' : '擦棒界外', ORANGE);
    case 'hit': return show('安打', '#00ff88');
    case 'home_run': return show('全壘打', '#ffd700', true);
    case 'fly_out': return show(byInfield ? '內野高飛出局' : '接殺出局', OUT);
    case 'ground_out': return show(byInfield ? '滾不出內野，出局' : '滾地出局', OUT);
    default: return { text: label, color: '#fff', big: false };
  }
}

/**
 * 打者要播的揮棒動畫：球飛出去播打擊，揮空與擦棒播揮空，沒揮棒不播。
 * @returns {'hit' | 'strike' | null}
 */
export function getBatterSwing({ swung, play }) {
  if (play) return 'hit';
  return swung ? 'strike' : null;
}

/**
 * 打者揮在哪裡，給投手與觀戰者的畫面擺姿勢。
 * @returns {{ targetX: number, targetY: number } | null} 沒有 swing（沒揮棒或舊版伺服器）時為 null
 */
export function getSwingAim({ swing }) {
  const { directionX: targetX, directionY: targetY } = swing ?? {};
  return Number.isFinite(targetX) && Number.isFinite(targetY) ? { targetX, targetY } : null;
}
