// client/src/pitcher/PitchingUI.jsx
import { useRef } from 'react';
import { usePitching } from './usePitching';
import { useGameStore } from '../store/useGameStore';

// 9 宮格位置 [x, y] (正規化 -1~1)
const ZONES = [
  [-1, 1],  [0, 1],  [1, 1],
  [-1, 0],  [0, 0],  [1, 0],
  [-1, -1], [0, -1], [1, -1],
];

const PITCH_LABELS = { fastball: '直球', curveball: '曲球', slider: '滑球' };

export default function PitchingUI() {
  const { gameState } = useGameStore();
  const { phase, target, pitchType, power, handleZoneClick, handleDragEnd, confirmPitch } = usePitching();
  const dragStartRef = useRef(null);

  if (gameState !== 'pitcher_turn') {
    return <div style={overlay}><p style={hint}>⚾ 球已投出，等待判定...</p></div>;
  }

  const onMouseDown = (e) => {
    if (phase === 'select_type') dragStartRef.current = { x: e.clientX, y: e.clientY };
    if (phase === 'power_meter') confirmPitch();
  };

  const onMouseUp = (e) => {
    if (phase === 'select_type' && dragStartRef.current) {
      const dx = e.clientX - dragStartRef.current.x;
      const dy = e.clientY - dragStartRef.current.y;
      handleDragEnd(dx, dy);
      dragStartRef.current = null;
    }
  };

  return (
    <div style={overlay} onMouseDown={onMouseDown} onMouseUp={onMouseUp}>
      {phase === 'select_zone' && (
        <div>
          <p style={hint}>點擊選擇落點</p>
          <div style={grid}>
            {ZONES.map(([x, y], i) => (
              <div
                key={i}
                style={{ ...cell, background: target.x === x && target.y === y ? '#e94560' : '#ffffff18' }}
                onClick={() => handleZoneClick(x, y)}
              />
            ))}
          </div>
        </div>
      )}
      {phase === 'select_type' && (
        <div>
          <p style={hint}>拖曳選球種</p>
          <p style={subhint}>↓ 曲球 &nbsp;|&nbsp; ← → 滑球 &nbsp;|&nbsp; 不動 = 直球</p>
          <div style={{ ...cell, width: 72, height: 72, margin: '12px auto', borderRadius: 36, cursor: 'grab', background: '#e9456033' }} />
        </div>
      )}
      {phase === 'power_meter' && (
        <div>
          <p style={hint}>球種：{PITCH_LABELS[pitchType]}</p>
          <p style={subhint}>點擊確認力道</p>
          <div style={meterWrap}>
            <div style={{ ...meterBar, width: `${power * 100}%` }} />
          </div>
          <p style={subhint}>{Math.round(power * 100)}%</p>
        </div>
      )}
      {phase === 'thrown' && <p style={hint}>等待判定...</p>}
    </div>
  );
}

const overlay = { position: 'absolute', bottom: 20, left: '50%', transform: 'translateX(-50%)', background: '#000000bb', borderRadius: 12, padding: '14px 22px', color: '#fff', fontFamily: 'sans-serif', minWidth: 240, zIndex: 10, userSelect: 'none', textAlign: 'center' };
const hint = { fontSize: 15, fontWeight: 'bold', marginBottom: 10 };
const subhint = { fontSize: 12, color: '#aaa', marginBottom: 8 };
const grid = { display: 'grid', gridTemplateColumns: 'repeat(3, 44px)', gap: 4, justifyContent: 'center' };
const cell = { width: 44, height: 44, border: '1px solid #ffffff33', cursor: 'pointer', borderRadius: 4, transition: 'background 0.1s' };
const meterWrap = { width: 190, height: 18, background: '#333', borderRadius: 9, overflow: 'hidden', margin: '10px auto' };
const meterBar = { height: '100%', background: 'linear-gradient(90deg,#00ff88,#ffcc00,#ff4444)', borderRadius: 9 };
