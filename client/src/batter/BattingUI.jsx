// client/src/batter/BattingUI.jsx
import { useBatting } from './useBatting';
import { useStance } from './useStance';
import { useGameStore } from '../store/useGameStore';

export default function BattingUI() {
  const { phase, isPitchLive, hasOpenPitch, canPractice, isReleased, power, hitBox } = useBatting();
  const activePlay = useGameStore((state) => state.activePlay);
  useStance();

  // 球飛出去時只看球。這裡不能改成不掛載：useBatting 要記得這一球已經回應過
  if (activePlay) return null;

  return (
    <>
      {/* 面板只顯示提示；滑鼠操作在整個畫面都有效，見 useBatting */}
      <div style={overlay} data-testid="batting-panel">
        {phase === 'ready' && (
          <>
            <p style={hint}>{isPitchLive ? '按住蓄力，球到本壘時放開揮棒' : '移動打擊框，等投手投球'}</p>
            {canPractice && <p style={subhint}>按住放開可以試揮，只有你看得到</p>}
            {canPractice && <p style={subhint}>A／D 或左右鍵可移動站位</p>}
          </>
        )}
        {phase === 'charging' && (
          <div>
            {/* 球離手前放開是取消，所以還不能叫人放開 */}
            <p style={hint}>{canPractice ? '放開就試揮' : !hasOpenPitch ? '蓄力中，等下一球' : isReleased ? '放開就揮棒！' : '蓄力中，球到本壘時放開'}</p>
            <div style={meterWrap}>
              <div style={{ ...meterBar, width: `${power * 100}%` }} />
            </div>
            <p style={subhint}>力量越大打擊框越小</p>
          </div>
        )}
        {(phase === 'locked' || phase === 'no_swing') && <p style={hint}>等待判定...</p>}
      </div>

      {/* 打擊框：框的外緣就是打得到的範圍。不能放在面板裡，面板的 transform 會讓定位改以面板為基準 */}
      {hitBox && (
        <div style={aimLayer}>
          <div style={{ ...boxStyle, ...hitBox }} data-testid="hit-box" />
        </div>
      )}
    </>
  );
}

const aimLayer = { position: 'absolute', inset: 0, overflow: 'hidden', cursor: 'none', zIndex: 20 };
const boxStyle = { position: 'absolute', boxSizing: 'border-box', border: '3px solid #ffcc00', borderRadius: 4, background: '#ffcc0015' };
const overlay = { position: 'absolute', bottom: 20, left: '50%', transform: 'translateX(-50%)', background: '#000000bb', borderRadius: 12, padding: '14px 22px', color: '#fff', fontFamily: 'sans-serif', minWidth: 240, zIndex: 10, userSelect: 'none', textAlign: 'center' };
const hint = { fontSize: 15, fontWeight: 'bold', marginBottom: 8 };
const subhint = { fontSize: 12, color: '#aaa', marginTop: 4 };
const meterWrap = { width: 190, height: 18, background: '#333', borderRadius: 9, overflow: 'hidden', margin: '10px auto' };
const meterBar = { height: '100%', background: 'linear-gradient(90deg,#00ff88,#ffcc00,#ff4444)', borderRadius: 9 };
