import { commitNickname } from '../socket';
import { useGameStore } from '../store/useGameStore';

/**
 * 暱稱欄位，首頁與邀請小畫面共用。打字時不整理也不送出（會打斷注音等組字），
 * 離開欄位或按 Enter 才確定。不用 maxLength：它算的不是字數，超過的部分在確定時截掉。
 */
export default function NicknameField({ disabled, onEnter }) {
  const nickname = useGameStore((state) => state.nickname);
  const setNickname = useGameStore((state) => state.setNickname);
  const isLoggedIn = useGameStore((state) => Boolean(state.account));

  const handleKeyDown = (event) => {
    // 組字中的 Enter 是選字；Safari 只能靠 keyCode 229 分辨
    if (event.key !== 'Enter' || event.nativeEvent.isComposing || event.keyCode === 229) return;
    commitNickname();
    onEnter?.();
  };

  return (
    <div style={box}>
      <input
        data-testid="nickname"
        aria-label="暱稱"
        placeholder="暱稱（可留空）"
        value={nickname}
        disabled={disabled}
        onChange={(event) => setNickname(event.target.value)}
        onBlur={commitNickname}
        onKeyDown={handleKeyDown}
        style={input}
      />
      <p style={hint}>{isLoggedIn ? '暱稱會跟著帳號，換電腦也一樣。' : '暱稱會顯示給同場的人；公開房間時，首頁上的任何人都看得到。'}</p>
    </div>
  );
}

const box = { display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4, width: 220 };
const input = { padding: '8px 12px', fontSize: 16, borderRadius: 8, border: '1px solid #ffffff66', background: '#16213e', color: '#fff', textAlign: 'center', width: '100%' };
// 固定兩行高：連上後才知道有沒有登入，換說明文字時不可推動下面的按鈕
const hint = { minHeight: 30, fontSize: 11, lineHeight: '15px', color: '#999', textAlign: 'center' };
