// client/src/components/PublicControl.jsx
import { send } from '../socket';
import { useGameStore } from '../store/useGameStore';

/** 等待對手時，房主決定要不要把房間公開在首頁 */
export default function PublicControl() {
  const isPublic = useGameStore((state) => state.isPublic);
  return (
    <section style={box}>
      <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: 14 }}>
        {/* 開關的狀態以伺服器的回應為準 */}
        <input type="checkbox" checked={isPublic} onChange={() => send('room:set_public', { enabled: !isPublic })} />
        公開房間
      </label>
      <p style={{ fontSize: 13 }}>
        {isPublic ? '已顯示在首頁，任何人都能直接加入，不需要代碼' : '開啟後會顯示在首頁，任何人都能直接加入，不需要代碼'}
      </p>
      <p style={{ fontSize: 12, color: '#ffcc00' }}>同時開放觀戰的話，開賽後任何人都能從首頁觀看</p>
    </section>
  );
}

const box = { display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8, width: 420, maxWidth: '90vw', padding: '10px 16px', border: '1px dashed #ffffff44', borderRadius: 8, color: '#ccc', textAlign: 'center' };
