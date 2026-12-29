// client/src/components/HowToPlay.jsx
import { useEffect, useRef, useState } from 'react';

const VIDEO_ID = 'ARPmcCEQXbc';
// 影片本來就沒有聲音；瀏覽器只允許靜音的影片自動播放，所以帶 mute
const EMBED_URL = `https://www.youtube-nocookie.com/embed/${VIDEO_ID}?autoplay=1&mute=1&rel=0&playsinline=1&hl=zh-TW`;

// 首頁的「怎麼玩」：在原頁面上彈出教學影片
export default function HowToPlay() {
  const [isOpen, setIsOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setIsOpen(true)} style={link} data-testid="how-to-play">▶ 怎麼玩（1 分鐘影片）</button>
      {isOpen && <VideoLightbox onClose={() => setIsOpen(false)} />}
    </>
  );
}

// 播放器按下後才掛上：沒看影片的人不會連到 YouTube（隱私權政策有寫），關閉時卸載，影片跟著停
function VideoLightbox({ onClose }) {
  const dialogRef = useRef(null);

  // 用瀏覽器內建的 dialog：Esc 關閉、焦點不會跑到後面的按鈕、關閉後焦點回到原處
  useEffect(() => { dialogRef.current.showModal(); }, []);

  const handleBackdrop = (e) => {
    if (e.target === dialogRef.current) dialogRef.current.close(); // 內容蓋滿 dialog，點到它本身就是點在外面的深色區域
  };

  return (
    <dialog ref={dialogRef} className="video-lightbox" aria-label="怎麼玩教學影片" onClose={onClose} onClick={handleBackdrop} style={dialog}>
      <style>{'.video-lightbox::backdrop { background: rgba(0, 0, 0, 0.8); }'}</style>
      <div style={content}>
        <button type="button" onClick={() => dialogRef.current.close()} style={closeBtn}>✕ 關閉</button>
        {/* 播放器還沒畫出來之前看得到後面的文字，網路慢時才不會只有一片黑 */}
        <div style={frame}>
          <span style={loading}>影片載入中…</span>
          <iframe
            src={EMBED_URL}
            title="Baseball 1v1 怎麼玩"
            allow="autoplay; encrypted-media; fullscreen; picture-in-picture"
            allowFullScreen
            referrerPolicy="strict-origin-when-cross-origin"
            style={player}
          />
        </div>
      </div>
    </dialog>
  );
}

const link = { marginLeft: 12, padding: 0, border: 'none', background: 'none', color: '#ffd166', font: 'inherit', fontWeight: 'bold', whiteSpace: 'nowrap', textDecoration: 'underline', cursor: 'pointer' };
// 寬度同時受視窗的寬與高限制（扣掉關閉按鈕與邊距），矮視窗也看得到整個 16:9 畫面
const dialog = { width: 'min(960px, 92vw, calc((100vh - 110px) * 16 / 9))', maxWidth: 'none', maxHeight: 'none', margin: 'auto', padding: 0, border: 'none', background: 'none', overflow: 'visible' };
const content = { display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 10 };
const closeBtn = { padding: '8px 16px', fontSize: 14, fontWeight: 'bold', borderRadius: 8, border: '1px solid #ffffff55', background: '#16213e', color: '#fff', cursor: 'pointer' };
const frame = { position: 'relative', width: '100%', aspectRatio: '16 / 9', borderRadius: 8, overflow: 'hidden', background: '#000' };
const loading = { position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#aaa', fontSize: 16 };
const player = { position: 'absolute', inset: 0, width: '100%', height: '100%', border: 'none' };
