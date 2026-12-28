// client/src/components/SpectatingControl.jsx
import { useState } from 'react';
import { send } from '../socket';
import { useGameStore } from '../store/useGameStore';

/** 等待對手時，房主開關觀戰並複製觀戰連結。外觀比邀請對手的連結低調，才不會給錯人 */
export default function SpectatingControl() {
  const spectating = useGameStore((state) => state.spectating);
  const [copiedUrl, setCopiedUrl] = useState(null); // 記網址而不是布林值：重新開啟會換一組連結
  const isEnabled = Boolean(spectating?.enabled);
  const watchUrl = isEnabled ? `${window.location.origin}/?watch=${spectating.watchId}` : '';

  const handleCopy = () => {
    navigator.clipboard.writeText(watchUrl);
    setCopiedUrl(watchUrl);
  };

  return (
    <section style={box}>
      <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: 14 }}>
        {/* 開關的狀態以伺服器的回應為準 */}
        <input type="checkbox" checked={isEnabled} onChange={() => send('room:set_spectating', { enabled: !isEnabled })} />
        開放觀戰{isEnabled && `，${spectating.watching} 人等待觀看`}
      </label>
      {isEnabled && (
        <>
          <p style={{ fontSize: 13 }}>給觀眾的觀戰連結（只能觀看，不能上場）</p>
          <code style={{ fontSize: 12, wordBreak: 'break-all', color: '#aaa' }}>{watchUrl}</code>
          <button type="button" onClick={handleCopy} style={btn}>{copiedUrl === watchUrl ? '已複製觀戰連結' : '複製觀戰連結'}</button>
        </>
      )}
      <p style={{ fontSize: 12, color: '#ffcc00' }}>
        {isEnabled ? '對手一加入就會開賽，請先複製觀戰連結，再把邀請連結給對手' : '想讓別人觀看，請先開啟再邀請對手；開賽後不能更改'}
      </p>
    </section>
  );
}

const box = { display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8, width: 420, maxWidth: '90vw', padding: '10px 16px', border: '1px dashed #ffffff44', borderRadius: 8, color: '#ccc', textAlign: 'center' };
const btn = { padding: '6px 16px', fontSize: 13, cursor: 'pointer', borderRadius: 6, border: '1px solid #ffffff66', background: 'transparent', color: '#fff' };
