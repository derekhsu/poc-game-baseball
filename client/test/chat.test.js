// 聊天的用戶端規則：文字整理、可不可以送、顯示哪幾則、名字的稱呼、組字與按鍵目標，以及對話的狀態。
import { beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import {
  FADE_MS, FIELD_VIEW_OPACITY, MAX_CHAT_LENGTH, MAX_MESSAGES, VISIBLE_MS, canChat, getRecentOpacity, getRejectText, cleanChat, getChatWidth, getSpeaker, CHAT_PLACES, toCssWidth, isChatTarget, isComposingKey,
  isTypingTarget, pickCollapsed, pickExpanded, shouldOpenOnEnter,
} from '../src/chat.js';
import { useChatStore } from '../src/store/useChatStore.js';
import { useGameStore } from '../src/store/useGameStore.js';
import { PITCHER_REACH_RIGHT, targetToScreen, worldToScreen } from '../src/scene/batterView.js';

const server = createRequire(import.meta.url)('../../server/nickname.js');
const chat = () => useChatStore.getState();

describe('聊天文字', () => {
  it('與伺服器的整理結果相同，超過 60 個碼位截斷', () => {
    const samples = ['  加 油  ', 'a\u200Bb\n\tc', 'e\u0301\u0301\u0301\u0301', '𠮷'.repeat(70), '👨‍👩‍👧', '\u2800', '', 7, null, `<img src=x> http://x`];
    for (const sample of samples) assert.equal(cleanChat(sample), server.cleanText(sample, MAX_CHAT_LENGTH), String(sample));
    assert.equal([...cleanChat('𠮷'.repeat(70))].length, 60);
    assert.equal(MAX_CHAT_LENGTH, 60);
  });
});

describe('聊天的寬度', () => {
  const SIZES = [[600, 900], [700, 1000], [720, 850], [750, 900], [800, 600], [1024, 600], [1920, 1080]];

  it('打者鏡頭放右側（右邊距 16），左緣收到投手伸手最遠處的右邊', () => {
    for (const [width, height] of SIZES) {
      const size = { width, height };
      const pitcher = worldToScreen(PITCHER_REACH_RIGHT, size).x;
      const left = width - 16 - getChatWidth(CHAT_PLACES.right, size);
      assert.ok(left >= pitcher + 4, `${width}x${height}：聊天左緣 ${left}，投手右緣 ${pitcher}`);
      assert.ok(left > targetToScreen(1, 0, size).x, `${width}x${height}：好球帶`);
    }
    assert.equal(getChatWidth(CHAT_PLACES.right, { width: 1920, height: 1080 }), 250);
  });

  it('結果畫面（左邊距 16）收到按鈕左緣：按鈕寬 200、置中', () => {
    for (const [width, height] of SIZES) {
      const right = 16 + getChatWidth(CHAT_PLACES.result, { width, height });
      assert.ok(right <= width / 2 - 100 - 4, `${width}x${height}：聊天右緣 ${right}`);
    }
  });

  it('CSS 寫法與換算相同', () => {
    assert.equal(toCssWidth(CHAT_PLACES.right), 'clamp(110px, calc(50vw - 17.5vh - 24px), 250px)');
    assert.equal(toCssWidth(CHAT_PLACES.left), 'clamp(190px, calc(50vw - 31vh - 24px), 270px)');
    assert.equal(toCssWidth(CHAT_PLACES.result), 'clamp(110px, calc(50vw - 0vh - 124px), 270px)');
  });
});

describe('可不可以聊', () => {
  const state = { gamePhase: 'playing', connectionStatus: 'open', isSpectator: false, opponentLeft: false, rematchUnavailable: null };

  it('比賽中與結果畫面可以；等待、載入中與首頁不行', () => {
    assert.equal(canChat(state), true);
    assert.equal(canChat({ ...state, gamePhase: 'game_over' }), true);
    for (const gamePhase of ['lobby', 'waiting', 'loading', 'watching']) assert.equal(canChat({ ...state, gamePhase }), false, gamePhase);
  });

  it('沒連上、對手離開、結果畫面斷過線都不行', () => {
    assert.equal(canChat({ ...state, connectionStatus: 'offline' }), false);
    assert.equal(canChat({ ...state, gamePhase: 'game_over', opponentLeft: true }), false);
    assert.equal(canChat({ ...state, gamePhase: 'game_over', rematchUnavailable: 'disconnected' }), false);
    assert.equal(canChat({ ...state, gamePhase: 'game_over', rematchUnavailable: 'daily_limit' }), true);
  });

  it('觀戰者只有比賽中可以', () => {
    assert.equal(canChat({ ...state, isSpectator: true }), true);
    assert.equal(canChat({ ...state, isSpectator: true, gamePhase: 'game_over' }), false);
  });
});

describe('顯示哪幾則', () => {
  const at = (id, from, receivedAt, extra) => ({ id, from, receivedAt, text: String(id), ...extra });
  const viewer = { seat: 'host', isSpectator: false, hideOpponent: false, hideSpectators: false };
  const ids = (list) => list.map((message) => message.id);

  it('收起時最多 4 則，觀眾最多 2 則，新的在下面', () => {
    const list = [at(1, 'host', 0), at(2, 'guest', 1), at(3, 'spectator', 2), at(4, 'spectator', 3), at(5, 'spectator', 4), at(6, 'guest', 5)];
    assert.deepEqual(ids(pickCollapsed(list, viewer, 10)), [2, 4, 5, 6]);
  });

  it('超過 8 秒的不顯示，展開時仍看得到', () => {
    const list = [at(1, 'host', 0), at(2, 'guest', 5000)];
    assert.equal(VISIBLE_MS, 8000);
    assert.deepEqual(ids(pickCollapsed(list, viewer, VISIBLE_MS)), [2]);
    assert.deepEqual(ids(pickExpanded(list, viewer)), [1, 2]);
  });

  it('隱藏對手與觀眾互不影響，自己的永遠看得到', () => {
    const list = [at(1, 'host', 0, { you: true }), at(2, 'guest', 0), at(3, 'spectator', 0)];
    assert.deepEqual(ids(pickExpanded(list, { ...viewer, hideOpponent: true })), [1, 3]);
    assert.deepEqual(ids(pickExpanded(list, { ...viewer, hideSpectators: true })), [1, 2]);
    assert.deepEqual(ids(pickCollapsed(list, { ...viewer, hideOpponent: true, hideSpectators: true }, 1)), [1]);
  });

  it('觀戰者的第一個開關藏兩位玩家', () => {
    const list = [at(1, 'host', 0), at(2, 'guest', 0), at(3, 'spectator', 0), at(4, 'spectator', 0, { you: true })];
    const spectator = { seat: null, isSpectator: true, hideOpponent: true, hideSpectators: false };
    assert.deepEqual(ids(pickExpanded(list, spectator)), [3, 4]);
    assert.deepEqual(ids(pickExpanded(list, { ...spectator, hideOpponent: false, hideSpectators: true })), [1, 2, 4]);
  });
});

describe('收起的訊息的濃淡', () => {
  const message = { receivedAt: 1000 };

  it('平常全顯示，球場鏡頭淡到 0.2，切回來恢復', () => {
    assert.equal(FIELD_VIEW_OPACITY, 0.2);
    assert.deepEqual([false, true, false].map((isFieldView) => getRecentOpacity(message, 2000, isFieldView)), [1, 0.2, 1]);
  });

  it('8 秒照常計時：球場鏡頭不延後淡出', () => {
    const fading = message.receivedAt + VISIBLE_MS - FADE_MS;
    assert.equal(getRecentOpacity(message, fading - 1, true), 0.2);
    assert.equal(getRecentOpacity(message, fading, true), 0);
    assert.equal(getRecentOpacity(message, fading, false), 0);
  });
});

describe('發言者的稱呼', () => {
  const player = { isSpectator: false };
  const watcher = { isSpectator: true };

  it('玩家用暱稱與隊伍；自己標「你」', () => {
    assert.deepEqual(getSpeaker({ from: 'guest', name: '小華' }, player), { prefix: '', name: '小華', team: 'guest' });
    assert.deepEqual(getSpeaker({ from: 'host', name: '阿明', you: true }, player), { prefix: '', name: '你', team: 'host' });
  });

  it('沒取暱稱：玩家看到「對手」，觀戰者看到隊伍', () => {
    assert.equal(getSpeaker({ from: 'guest', name: null }, player).name, '對手');
    assert.equal(getSpeaker({ from: 'guest', name: null }, watcher).name, '藍隊');
    assert.equal(getSpeaker({ from: 'host', name: null }, watcher).name, '紅隊');
  });

  it('觀眾前面標「觀眾」，沒有暱稱只顯示「觀眾」', () => {
    assert.deepEqual(getSpeaker({ from: 'spectator', name: '路人' }, player), { prefix: '觀眾', name: '路人', team: null });
    assert.deepEqual(getSpeaker({ from: 'spectator', name: null }, player), { prefix: '觀眾', name: '', team: null });
    assert.deepEqual(getSpeaker({ from: 'spectator', name: '我', you: true }, watcher), { prefix: '', name: '你', team: null });
  });
});

describe('按鍵', () => {
  const input = { tagName: 'INPUT', type: 'text', closest: () => null };
  const body = { tagName: 'BODY', closest: () => null };
  const button = { tagName: 'BUTTON', closest: () => null };
  const inChat = { tagName: 'BUTTON', closest: (selector) => (selector === '[data-chat]' ? {} : null) };

  it('組字中的按鍵：isComposing 或 Safari 的 229', () => {
    assert.equal(isComposingKey({ isComposing: true, keyCode: 13 }), true);
    assert.equal(isComposingKey({ isComposing: false, keyCode: 229 }), true);
    assert.equal(isComposingKey({ isComposing: false, keyCode: 13 }), false);
  });

  it('輸入欄位與聊天介面裡的按鍵不屬於遊戲', () => {
    for (const target of [input, inChat, { tagName: 'TEXTAREA' }, { tagName: 'DIV', isContentEditable: true }]) assert.equal(isTypingTarget(target), true);
    for (const target of [body, button, window, null, undefined]) assert.equal(isTypingTarget(target), false);
    assert.equal(isChatTarget(inChat), true);
    assert.equal(isChatTarget(body), false);
    assert.equal(isChatTarget(window), false);
  });

  it('Enter 開啟聊天；滑鼠點過的按鈕留著焦點也一樣，Tab 移到的保持原本行為', () => {
    const enter = { key: 'Enter', keyCode: 13, isComposing: false, target: body };
    assert.equal(shouldOpenOnEnter(enter, false), true);
    assert.equal(shouldOpenOnEnter({ ...enter, target: button }, false), true);
    assert.equal(shouldOpenOnEnter({ ...enter, target: button }, true), false);
    assert.equal(shouldOpenOnEnter({ ...enter, target: body }, true), true);
    for (const other of [{ key: 'a' }, { isComposing: true }, { keyCode: 229 }, { repeat: true }, { metaKey: true }, { ctrlKey: true }, { altKey: true }, { shiftKey: true }, { target: inChat }, { target: input }]) {
      assert.equal(shouldOpenOnEnter({ ...enter, ...other }, false), false, Object.keys(other)[0]);
    }
  });
});

const window = {}; // isTypingTarget 要能接受沒有 closest 的事件目標

describe('對話的狀態', () => {
  beforeEach(() => chat().clear());

  const send = () => {
    const sent = [];
    return { sent, send: (type, payload) => sent.push([type, payload]) };
  };
  const incoming = (text, extra) => chat().receive({ from: 'guest', name: null, text, ...extra }, 1000);

  it('送出整理後的文字，清空草稿並收起；等伺服器送回才顯示', () => {
    const out = send();
    chat().open();
    chat().setDraft('  嗨  ');
    chat().submit(out.send, true);
    assert.deepEqual(out.sent, [['chat:send', { text: '嗨' }]]);
    assert.deepEqual([chat().draft, chat().isOpen, chat().messages.length], ['', false, 0]);
    incoming('嗨', { you: true });
    assert.equal(chat().messages.length, 1);
    assert.equal(chat().messages[0].receivedAt, 1000);
  });

  it('送出前先截成 60 個字：太長的訊息會讓伺服器關閉連線', () => {
    const out = send();
    chat().setDraft('字'.repeat(5000));
    chat().submit(out.send, true);
    assert.equal(out.sent[0][1].text.length, 60);
  });

  it('空白只收起；不能聊時草稿留著', () => {
    const out = send();
    chat().open();
    chat().setDraft('   ');
    chat().submit(out.send, true);
    assert.deepEqual([out.sent.length, chat().isOpen], [0, false]);
    chat().setDraft('晚點說');
    chat().submit(out.send, false);
    assert.deepEqual([out.sent.length, chat().draft], [0, '晚點說']);
  });

  it('收起時草稿保留', () => {
    chat().open();
    chat().setDraft('打到一半');
    chat().close();
    assert.deepEqual([chat().isOpen, chat().draft], [false, '打到一半']);
  });

  it('被拒絕時還原草稿並提示；已經在打新的就不覆寫', () => {
    const out = send();
    chat().setDraft('第一則');
    chat().submit(out.send, true);
    chat().reject('too_fast');
    assert.deepEqual([chat().draft, chat().rejectReason], ['第一則', 'too_fast']);
    chat().submit(out.send, true);
    assert.equal(chat().rejectReason, null);
    chat().setDraft('新的');
    chat().reject('too_fast');
    assert.equal(chat().draft, '新的');
  });

  it('拒絕的原因各有說明，不認得的給一般提示', () => {
    assert.equal(getRejectText('too_fast'), '傳得太快了，稍等一下再送');
    assert.equal(getRejectText('ended'), '比賽已結束，不能再發言');
    for (const reason of ['something_new', undefined]) assert.equal(getRejectText(reason), '訊息沒有送出');
    chat().reject(undefined);
    assert.notEqual(chat().rejectReason, null);
    assert.equal(getRejectText(chat().rejectReason), '訊息沒有送出');
  });

  it('前面的送到了，拒絕的是後面那一則', () => {
    const out = send();
    for (const text of ['一', '二']) {
      chat().setDraft(text);
      chat().submit(out.send, true);
    }
    incoming('一', { you: true });
    chat().reject('too_fast');
    assert.equal(chat().draft, '二');
  });

  it(`玩家與觀眾各自最多留 ${MAX_MESSAGES} 則，依先後排序，編號不重複`, () => {
    incoming('房主', { from: 'host' });
    incoming('客人', { from: 'guest' });
    for (let i = 0; i < MAX_MESSAGES + 10; i += 1) incoming(`觀眾${i}`, { from: 'spectator' });
    assert.deepEqual(chat().messages.slice(0, 3).map((m) => m.text), ['房主', '客人', '觀眾10']);
    assert.equal(chat().messages.length, MAX_MESSAGES + 2);
    for (let i = 0; i < MAX_MESSAGES; i += 1) incoming(`玩家${i}`, { from: i % 2 ? 'guest' : 'host' });
    const { messages } = chat();
    assert.deepEqual(messages.map((m) => m.text), [
      ...Array.from({ length: MAX_MESSAGES }, (_, i) => `觀眾${i + 10}`),
      ...Array.from({ length: MAX_MESSAGES }, (_, i) => `玩家${i}`),
    ]);
    assert.equal(new Set(messages.map((m) => m.id)).size, messages.length);
  });

  it('格式不對的訊息忽略', () => {
    for (const msg of [{ from: 'admin', text: 'a' }, { from: 'host' }, { from: 'host', text: 5 }]) chat().receive(msg, 0);
    assert.equal(chat().messages.length, 0);
  });

  it('resetMatch（含再來一局）不清對話與開關；clear 全部清掉', () => {
    incoming('留著');
    chat().setHideOpponent(true);
    chat().setHideSpectators(true);
    chat().setDraft('草稿');
    useGameStore.getState().resetMatch();
    assert.deepEqual([chat().messages.length, chat().hideOpponent, chat().hideSpectators, chat().draft], [1, true, true, '草稿']);
    chat().clear();
    assert.deepEqual(
      [chat().messages, chat().hideOpponent, chat().hideSpectators, chat().draft, chat().isOpen, chat().rejectReason],
      [[], false, false, '', false, null],
    );
  });
});
