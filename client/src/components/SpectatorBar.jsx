// client/src/components/SpectatorBar.jsx
const NEXT_VIEW = { pitcher: '切換到打者後方', batter: '切換到轉播視角' };

/** 觀戰者的操作列：切換視角與離開 */
export default function SpectatorBar({ view, onChangeView }) {
  return (
    <div data-testid="spectator-bar" style={bar}>
      <span style={{ fontSize: 14, fontWeight: 'bold' }}>觀戰中</span>
      <button type="button" style={btn} onClick={() => onChangeView(view === 'pitcher' ? 'batter' : 'pitcher')}>{NEXT_VIEW[view]}</button>
      <button type="button" style={btn} onClick={() => { window.location.href = '/'; }}>離開</button>
    </div>
  );
}

const bar = { position: 'absolute', right: 16, bottom: 16, display: 'flex', alignItems: 'center', gap: 10, background: '#000000bb', borderRadius: 10, padding: '8px 12px', color: '#fff', fontFamily: 'sans-serif', zIndex: 10, whiteSpace: 'nowrap' };
const btn = { padding: '6px 12px', fontSize: 13, cursor: 'pointer', borderRadius: 6, border: '1px solid #ffffff44', background: '#ffffff22', color: '#fff' };
