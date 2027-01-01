// 比賽中的文字聊天：記分板下方的側邊，比賽、觀戰與結果畫面共用。
// 平常只有「💬」與最近幾則訊息（不攔滑鼠）；Enter 或點「💬」展開輸入框。
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { sendChat } from '../socket';
import { useGameStore } from '../store/useGameStore';
import { useChatStore } from '../store/useChatStore';
import {
  CHAT_PLACES, FADE_MS, MAX_CHAT_LENGTH, VISIBLE_MS, canChat, cleanChat, getSpeaker, isChatTarget, isComposingKey,
  toCssWidth, getRecentOpacity, getRejectText, pickCollapsed, pickExpanded, shouldOpenOnEnter,
} from '../chat';
import VerifiedBadge from './VerifiedBadge';

const NOTICE_MS = 3000;
const DIM_MS = 200; // 切換球場鏡頭時的淡化要快，淡出（過時）照舊慢慢淡
const TEAM_COLORS = { host: '#ff7b76', guest: '#72b4ff' };

// 焦點是怎麼來的：滑鼠點過的按鈕留著焦點時，Enter 要開啟聊天而不是再按一次；
// Tab 移過去的照瀏覽器原本的行為。瀏覽器的 :focus-visible 在按下鍵盤後會改變，不能用來判斷
let focusByKeyboard = false;
window.addEventListener('keydown', (e) => { if (e.key === 'Tab') focusByKeyboard = true; }, true);
window.addEventListener('mousedown', () => { focusByKeyboard = false; }, true);

let cursor = null; // 最後的滑鼠位置
window.addEventListener('mousemove', (e) => { cursor = { x: e.clientX, y: e.clientY }; }, true);

/**
 * 聊天介面會自己出現或換邊（換局、切視角），可能剛好落在游標下。滑鼠移動之前不接受點擊，
 * 那一下照常投打。只改能不能點，不重新掛載，輸入框的焦點、草稿與組字不受影響。
 * @returns {boolean} 可以點了嗎
 */
function useArmed(side) {
  const [armedSide, setArmedSide] = useState(null);
  useEffect(() => {
    const from = cursor;
    const onMouseMove = (e) => {
      if (from && e.clientX === from.x && e.clientY === from.y) return;
      setArmedSide(side);
    };
    window.addEventListener('mousemove', onMouseMove);
    return () => {
      window.removeEventListener('mousemove', onMouseMove);
      setArmedSide(null);
    };
  }, [side]);
  return armedSide === side; // 換邊的那一格就不能點，不必等 effect
}

/** @param {{ side?: 'left' | 'right' | 'result', isFieldView?: boolean }} props side 依鏡頭決定，才不會蓋到球員，見 CHAT_PLACES */
export default function Chat({ side = 'left', isFieldView = false }) {
  const place = CHAT_PLACES[side];
  const { top } = place;
  const { messages, draft, isOpen, rejectReason, hideOpponent, hideSpectators, open, close, setDraft, setHideOpponent, setHideSpectators, dismissNotice } = useChatStore();
  const allowed = useGameStore(canChat);
  const seat = useGameStore((state) => state.seat);
  const isSpectator = useGameStore((state) => state.isSpectator);
  const inputRef = useRef(null);
  const historyRef = useRef(null);
  const [, setTick] = useState(0); // 訊息過時時重畫
  const isArmed = useArmed(side);
  const clickable = isArmed ? 'auto' : 'none';

  const viewer = { seat, isSpectator, hideOpponent, hideSpectators };
  const now = performance.now();
  const shown = isOpen ? pickExpanded(messages, viewer) : pickCollapsed(messages, viewer, now);

  // 下一則開始淡出或該收掉的時刻
  const nextAt = isOpen ? Infinity : Math.min(...shown.map((m) => m.receivedAt + (now < m.receivedAt + VISIBLE_MS - FADE_MS ? VISIBLE_MS - FADE_MS : VISIBLE_MS)));
  useEffect(() => {
    if (nextAt === Infinity) return;
    const timer = setTimeout(() => setTick((n) => n + 1), Math.max(nextAt - performance.now(), 0) + 16);
    return () => clearTimeout(timer);
  }, [nextAt]);

  useEffect(() => {
    if (!rejectReason) return;
    const timer = setTimeout(dismissNotice, NOTICE_MS);
    return () => clearTimeout(timer);
  }, [rejectReason, dismissNotice]);

  useEffect(() => {
    if (isOpen) inputRef.current?.focus();
  }, [isOpen]);

  // 展開時停在最新的訊息
  const lastId = shown.at(-1)?.id;
  useLayoutEffect(() => {
    if (isOpen && historyRef.current) historyRef.current.scrollTop = historyRef.current.scrollHeight;
  }, [isOpen, lastId]);

  useEffect(() => {
    const onKeyDown = (e) => {
      if (!shouldOpenOnEnter(e, focusByKeyboard) || !canChat(useGameStore.getState())) return;
      e.preventDefault(); // 留著焦點的按鈕不可被按下
      if (useChatStore.getState().isOpen) inputRef.current?.focus();
      else open();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open]);

  // 輸入中點遊戲畫面照常投打，輸入框不失去焦點。只擋預設行為，遊戲自己的監聽照樣收得到
  useEffect(() => {
    if (!isOpen) return;
    const keepFocus = (e) => { if (!isChatTarget(e.target)) e.preventDefault(); };
    // 點聊天紀錄或開關之後把焦點放回輸入框；等這次事件處理完，捲軸才拖得動
    const restoreFocus = () => setTimeout(() => inputRef.current?.focus({ preventScroll: true }), 0);
    window.addEventListener('mousedown', keepFocus, true);
    window.addEventListener('mouseup', restoreFocus, true);
    return () => {
      window.removeEventListener('mousedown', keepFocus, true);
      window.removeEventListener('mouseup', restoreFocus, true);
    };
  }, [isOpen]);

  // 掛在整個面板：焦點在隱藏開關上時 Esc 也要收得起來
  const onPanelKeyDown = (e) => {
    // 組字中的 Enter 只確認選字，Esc 只取消選字
    if (isComposingKey(e.nativeEvent)) return;
    if (e.key === 'Escape') close();
    else if (e.key === 'Enter' && e.target === inputRef.current) {
      e.preventDefault();
      if (allowed) sendChat();
      else close();
    }
  };

  const length = [...(cleanChat(draft) ?? '')].length;
  const overLength = [...draft].length > MAX_CHAT_LENGTH;

  return (
    <div data-chat data-testid="chat" style={{ ...wrap, ...(place.side === 'left' ? leftSide : rightSide), width: toCssWidth(place), top }}>
      {/* 結果畫面的聊天接近視窗底部：提示排在按鈕旁邊，不把訊息往下推出視窗 */}
      <div style={side === 'result' ? headRow : headStack}>
        <button type="button" data-testid="chat-button" aria-label="聊天" aria-expanded={isOpen} style={{ ...button, pointerEvents: clickable }} onMouseDown={(e) => e.preventDefault()} onClick={isOpen ? close : open}>
          💬
        </button>
        {rejectReason && <p role="status" data-testid="chat-notice" style={notice}>{getRejectText(rejectReason)}</p>}
      </div>
      {isOpen ? (
        <div data-testid="chat-panel" style={{ ...panel, pointerEvents: clickable }} onKeyDown={onPanelKeyDown}>
          <ul ref={historyRef} style={{ ...history, maxHeight: `min(210px, calc(100vh - (${top}) - 150px))` }}>
            {shown.length === 0 && <li style={empty}>還沒有訊息</li>}
            {shown.map((message) => <Message key={message.id} message={message} isSpectator={isSpectator} />)}
          </ul>
          <input
            ref={inputRef}
            data-testid="chat-input"
            value={draft}
            readOnly={!allowed}
            maxLength={MAX_CHAT_LENGTH * 2} // 以 UTF-16 計，送出時再截成 60 個字
            placeholder={allowed ? 'Enter 送出，Esc 收起' : '現在無法傳送'}
            aria-label="訊息"
            autoComplete="off"
            style={allowed ? input : { ...input, opacity: 0.5 }}
            onChange={(e) => setDraft(e.target.value)}
          />
          <div style={toggles}>
            <Toggle testId="hide-players" checked={hideOpponent} onChange={setHideOpponent} label={isSpectator ? '隱藏玩家訊息' : '隱藏對手訊息'} />
            <Toggle testId="hide-spectators" checked={hideSpectators} onChange={setHideSpectators} label="隱藏觀眾留言" />
            <span style={{ ...counter, color: overLength ? '#ff6b6b' : '#999' }}>{overLength ? '只送前 60 字' : `${length}/${MAX_CHAT_LENGTH}`}</span>
          </div>
        </div>
      ) : shown.length > 0 && (
        <ul data-testid="chat-recent" style={recent}>
          {shown.map((message) => (
            <Message key={message.id} message={message} isSpectator={isSpectator} isClamped opacity={getRecentOpacity(message, now, isFieldView)} />
          ))}
        </ul>
      )}
    </div>
  );
}

// 文字是別人輸入的，只以文字節點顯示
function Message({ message, isSpectator, isClamped, opacity = 1 }) {
  const { prefix, name, team } = getSpeaker(message, { isSpectator });
  const color = team ? TEAM_COLORS[team] : '#aaa';
  return (
    <li data-testid="chat-message" style={{ ...item, ...(isClamped && clamped), opacity, transition: `opacity ${opacity === 0 ? FADE_MS : DIM_MS}ms` }}>
      <span style={{ color, fontWeight: 'bold' }}>
        {prefix}{prefix && name ? ' ' : ''}{name}
      </span>
      {message.verified && name !== '你' && message.name && <> <VerifiedBadge size={11} /></>}
      <span style={{ color }}>：</span>
      {message.text}
    </li>
  );
}

function Toggle({ testId, checked, onChange, label }) {
  return (
    <label style={toggle}>
      <input type="checkbox" data-testid={testId} checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  );
}

// 打者鏡頭的打者站在畫面左側，聊天放右側；投手鏡頭相反。寬度見 chat.js 的 CHAT_PLACES
const leftSide = { left: 16, alignItems: 'flex-start' };
const rightSide = { right: 16, alignItems: 'flex-end' };
const headRow = { display: 'flex', alignItems: 'center', gap: 6 };
const headStack = { display: 'contents' };
// 整塊不攔滑鼠，只有按鈕與展開的面板可以點
const wrap = { position: 'absolute', display: 'flex', flexDirection: 'column', gap: 4, zIndex: 22, pointerEvents: 'none', fontFamily: 'sans-serif', color: '#fff', cursor: 'default' };
const button = { width: 36, height: 30, fontSize: 16, cursor: 'pointer', borderRadius: 8, border: '1px solid #ffffff44', background: '#000000bb', color: '#fff' };
const list = { listStyle: 'none', display: 'flex', flexDirection: 'column', gap: 3, width: '100%' };
const recent = { ...list, alignItems: 'inherit', userSelect: 'none' };
const item = { maxWidth: '100%', flexShrink: 0, fontSize: 12, lineHeight: '16px', padding: '2px 6px', borderRadius: 6, background: '#000000a6', overflowWrap: 'anywhere' };
// 收起時最多三行，放不下以「…」截斷
const clamped = { display: '-webkit-box', WebkitBoxOrient: 'vertical', WebkitLineClamp: 3, overflow: 'hidden' };
const panel = { width: '100%', display: 'flex', flexDirection: 'column', gap: 6, padding: 6, borderRadius: 8, background: '#000000d9', border: '1px solid #ffffff33', cursor: 'default' };
const history = { ...list, overflowY: 'auto', overscrollBehavior: 'contain' };
const empty = { fontSize: 12, color: '#999', padding: '2px 6px' };
const input = { width: '100%', padding: '6px 8px', fontSize: 14, borderRadius: 6, border: '1px solid #ffffff66', background: '#1a1a2e', color: '#fff', cursor: 'text' };
const toggles = { display: 'flex', flexWrap: 'wrap', alignItems: 'center', columnGap: 10, rowGap: 2, fontSize: 11, color: '#ccc' };
const toggle = { display: 'flex', alignItems: 'center', gap: 3, cursor: 'pointer', whiteSpace: 'nowrap' };
const counter = { marginLeft: 'auto', whiteSpace: 'nowrap' };
const notice = { fontSize: 12, fontWeight: 'bold', color: '#ffd166', padding: '2px 6px', borderRadius: 6, background: '#000000cc' };
