// client/src/batter/BattingUI.jsx
import { useBatting } from './useBatting';
import { useGameStore } from '../store/useGameStore';

const MAX_BOX = 110;
const MIN_BOX = 36;

export default function BattingUI() {
  const { phase, power, cursorPos, handleMouseDown, handleMouseUp, handleMouseMove } = useBatting();
  const { gameState } = useGameStore();

  const boxSize = MAX_BOX - power * (MAX_BOX - MIN_BOX);
  const showCursor = phase === 'aiming';

  return (
    <div
      style={{ ...overlay, cursor: showCursor ? 'none' : 'default' }}
      onMouseDown={handleMouseDown}
      onMouseUp={handleMouseUp}
      onMouseMove={handleMouseMove}
    >
      {phase === 'idle' && gameState === 'ball_in_flight' && (
        <p style={hint}>按住左鍵蓄力...</p>
      )}
      {phase === 'idle' && gameState === 'pitcher_turn' && (
        <p style={hint}>等待投手投球</p>
      )}
      {phase === 'charging' && (
        <div>
          <p style={hint}>蓄力中... 放開選擇瞄準位置</p>
          <div style={meterWrap}>
            <div style={{ ...meterBar, width: `${power * 100}%` }} />
          </div>
          <p style={subhint}>力量越大打擊框越小</p>
        </div>
      )}
      {phase === 'aiming' && (
        <p style={hint}>移動滑鼠瞄準，再按左鍵揮棒！</p>
      )}
      {phase === 'swung' && <p style={hint}>等待判定...</p>}

      {/* 打擊框：跟隨滑鼠 */}
      {showCursor && (
        <div style={{
          position: 'fixed',
          left: cursorPos.x - boxSize / 2,
          top: cursorPos.y - boxSize / 4,
          width: boxSize,
          height: boxSize / 2,
          border: '3px solid #ffcc00',
          borderRadius: 4,
          pointerEvents: 'none',
          background: '#ffcc0015',
          zIndex: 20,
        }} />
      )}
    </div>
  );
}

const overlay = { position: 'absolute', bottom: 20, left: '50%', transform: 'translateX(-50%)', background: '#000000bb', borderRadius: 12, padding: '14px 22px', color: '#fff', fontFamily: 'sans-serif', minWidth: 240, zIndex: 10, userSelect: 'none', textAlign: 'center' };
const hint = { fontSize: 15, fontWeight: 'bold', marginBottom: 8 };
const subhint = { fontSize: 12, color: '#aaa', marginTop: 4 };
const meterWrap = { width: 190, height: 18, background: '#333', borderRadius: 9, overflow: 'hidden', margin: '10px auto' };
const meterBar = { height: '100%', background: 'linear-gradient(90deg,#00ff88,#ffcc00,#ff4444)', borderRadius: 9 };
