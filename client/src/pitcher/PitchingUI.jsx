// client/src/pitcher/PitchingUI.jsx
import { usePitching } from './usePitching';
import AimBall from './AimBall';
import { PITCH_MENU, getBreakArrow } from './pitchMenu';
import { PANEL_LAYOUT, getPanelLeft } from '../scene/pitcherView';
import { useGameStore } from '../store/useGameStore';

const LEFT_BUTTON = 0;
const ARROW_PX_PER_M = 34; // 箭頭長度：彎得越多越長，最長的指叉球約 19 像素

export default function PitchingUI() {
  const { gameState } = useGameStore();
  const { phase, resultHold, isAiming, ghost, size, pitchType, power, clickType, confirmPitch, clickReselect } = usePitching();
  // 還沒量到畫面大小時先不顯示，量到後在同一格就會更新
  const panel = size.width > 0 ? { ...overlay, left: getPanelLeft(size) } : { ...overlay, visibility: 'hidden' };

  // 大字停留時不顯示面板，也不接受操作
  if (resultHold) return null;

  if (gameState !== 'pitcher_turn') {
    return <div style={panel}><p style={hint}>⚾ 球已投出，等待判定...</p></div>;
  }

  const onMouseDown = (e) => {
    if (e.button === LEFT_BUTTON && phase === 'power_meter') confirmPitch(e.timeStamp);
  };

  const selected = PITCH_MENU.find((item) => item.type === pitchType);

  return (
    <>
      {/* 不能放在面板裡：面板會變成定位的基準。
          游標在可選範圍外時照常顯示游標，否則虛影停在邊緣時會找不到滑鼠 */}
      <div style={{ ...aimLayer, pointerEvents: isAiming ? 'auto' : 'none', cursor: ghost?.inRange ? 'none' : 'crosshair' }}>
        {ghost && <AimBall target={ghost} size={size} />}
      </div>

      <div style={{ ...panel, cursor: phase === 'power_meter' ? 'pointer' : 'default' }} onMouseDown={onMouseDown} data-testid="pitch-panel">
        {phase === 'select_zone' && <p style={hint}>{isAiming ? '移動滑鼠瞄準，點一下鎖定落點' : '準備投球...'}</p>}
        {phase === 'select_type' && (
          <>
            <div style={menu}>
              {PITCH_MENU.map((item, i) => (
                <button key={item.type} type="button" style={typeBtn} onClick={() => clickType(item.type)}>
                  <span style={typeTop}>
                    <span style={typeKey}>{i + 1}</span>
                    <BreakMark item={item} />
                  </span>
                  {item.label}
                </button>
              ))}
            </div>
            <ReselectButton onClick={clickReselect} />
          </>
        )}
        {phase === 'power_meter' && (
          <>
            <p style={{ ...hint, display: 'flex', justifyContent: 'center', alignItems: 'center', gap: 6 }}>
              {selected.label}<BreakMark item={selected} />
            </p>
            <p style={subhint}>點一下投出，力道 {Math.round(power * 100)}%　·　按 1–8 換球種</p>
            <div style={meterWrap}>
              <div style={{ ...meterBar, width: `${power * 100}%` }} />
            </div>
            <ReselectButton onClick={clickReselect} />
          </>
        )}
        {phase === 'thrown' && <p style={hint}>等待判定...</p>}
      </div>
    </>
  );
}

// 球種的變化：投手畫面上的彎曲方向，或以文字說明
function BreakMark({ item }) {
  if (item.note) return <span style={noteStyle}>{item.note}</span>;
  const { dx, dy } = getBreakArrow(item.type);
  const length = Math.hypot(dx, dy) * ARROW_PX_PER_M;
  const angle = (Math.atan2(dy, dx) * 180) / Math.PI;
  return (
    <svg width="22" height="20" viewBox="-11 -10 22 20" aria-hidden="true">
      <path
        d={`M${-length / 2} 0 H${length / 2} m-4 -3.5 l4 3.5 l-4 3.5`}
        transform={`rotate(${angle})`}
        fill="none"
        stroke="#ffcc00"
        strokeWidth="2"
      />
    </svg>
  );
}

// 按下不能傳到面板，否則力量條會同時被當成投出
function ReselectButton({ onClick }) {
  return (
    <button type="button" style={reselectBtn} onMouseDown={(e) => e.stopPropagation()} onClick={(e) => onClick(e.timeStamp)}>
      重選落點（Esc）
    </button>
  );
}

const aimLayer = { position: 'absolute', inset: 0, overflow: 'hidden', zIndex: 5 };
const overlay = { position: 'absolute', bottom: PANEL_LAYOUT.bottom, background: '#000000bb', borderRadius: 12, padding: '10px 12px', color: '#fff', fontFamily: 'sans-serif', width: PANEL_LAYOUT.width, maxHeight: PANEL_LAYOUT.maxHeight, zIndex: 10, userSelect: 'none', textAlign: 'center' };
const hint = { fontSize: 14, lineHeight: '24px', fontWeight: 'bold', whiteSpace: 'nowrap' };
const subhint = { fontSize: 12, lineHeight: '18px', color: '#aaa', whiteSpace: 'nowrap' };
const menu = { display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 6, marginBottom: 6 };
const typeBtn = { height: 48, padding: 0, fontSize: 12, lineHeight: '18px', fontFamily: 'inherit', color: '#fff', background: '#ffffff1a', border: '1px solid #ffffff44', borderRadius: 6, cursor: 'pointer', whiteSpace: 'nowrap' };
const typeTop = { display: 'flex', justifyContent: 'center', alignItems: 'center', gap: 6, height: 20 };
const typeKey = { fontSize: 13, fontWeight: 'bold' };
const noteStyle = { width: 22, fontSize: 13, color: '#ffcc00' };
const reselectBtn = { padding: '3px 12px', fontSize: 12, lineHeight: '18px', color: '#fff', background: '#ffffff22', border: '1px solid #ffffff44', borderRadius: 6, cursor: 'pointer' };
const meterWrap = { width: 240, height: 18, background: '#333', borderRadius: 9, overflow: 'hidden', margin: '10px auto' };
const meterBar = { height: '100%', background: 'linear-gradient(90deg,#00ff88,#ffcc00,#ff4444)', borderRadius: 9 };
