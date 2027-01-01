// 聊天的對話、草稿與兩個隱藏開關。刻意不放進 useGameStore：再來一局會呼叫 resetMatch，對話要留著；
// 離開房間、換對手或斷線時由 socket.js 與 watching.js 呼叫 clear。
// 草稿與展開狀態也在這裡：元件在換局、結束時會重新掛載，打到一半的字不可消失。
import { create } from 'zustand';
import { MAX_MESSAGES, cleanChat, trimMessages } from '../chat.js';

const EMPTY = {
  messages: [], // { id, from, name, verified, text, you, receivedAt }
  pending: [], // 已送出、還沒收到回應的文字，被拒絕時用來還原草稿
  draft: '',
  isOpen: false,
  rejectReason: null, // 上一則被拒絕的原因，見 getRejectText
  hideOpponent: false, // 觀戰者是「隱藏玩家訊息」
  hideSpectators: false,
};
const SENDERS = new Set(['host', 'guest', 'spectator']);
let seq = 0;

export const useChatStore = create((set, get) => ({
  ...EMPTY,

  open: () => set({ isOpen: true }),
  close: () => set({ isOpen: false }),
  setDraft: (draft) => set({ draft }),
  dismissNotice: () => set({ rejectReason: null }),
  setHideOpponent: (hideOpponent) => set({ hideOpponent }),
  setHideSpectators: (hideSpectators) => set({ hideSpectators }),
  clear: () => set(EMPTY),

  /**
   * 輸入中按 Enter。空白只收起；不能聊時草稿留著。
   * @param {(type: string, payload: object) => void} send
   * @param {boolean} allowed 見 canChat
   */
  submit(send, allowed) {
    const text = cleanChat(get().draft);
    if (text === null) return set({ isOpen: false, draft: '' });
    if (!allowed) return;
    send('chat:send', { text });
    // 不先顯示：等伺服器送回來。舊版伺服器不回應時，才不會看起來已經送出
    set({ isOpen: false, draft: '', rejectReason: null, pending: [...get().pending, text].slice(-MAX_MESSAGES) });
  },

  /** 收到 chat:message */
  receive({ from, name, verified, text, you }, now) {
    if (!SENDERS.has(from) || typeof text !== 'string') return;
    const { messages, pending } = get();
    const message = {
      id: ++seq,
      from,
      name: typeof name === 'string' ? name : null,
      verified: verified === true,
      text,
      you: you === true,
      receivedAt: now,
    };
    set({
      messages: trimMessages([...messages, message]),
      // 自己的送到了：它與更早的都不會再被拒絕
      ...(message.you && { pending: pending.slice(pending.indexOf(text) + 1) }),
    });
  },

  /** 收到 chat:rejected：把文字放回草稿，已經在打新的就不覆寫 */
  reject(reason) {
    const [text = '', ...pending] = get().pending;
    set({ pending, rejectReason: typeof reason === 'string' ? reason : 'unknown', draft: get().draft || text });
  },
}));
