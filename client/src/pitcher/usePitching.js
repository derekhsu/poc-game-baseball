// client/src/pitcher/usePitching.js
import { useState, useRef, useCallback, useEffect, useLayoutEffect } from 'react';
import { send } from '../socket';
import { useGameStore } from '../store/useGameStore';
import { pickTarget } from '../scene/pitcherView';
import { getPitchTypeByKey } from './pitchMenu';
import { isChatTarget, isTypingTarget } from '../chat';

const LEFT_BUTTON = 0;

// 上一球的大字消失後（比賽剛開始時則是畫面出現後）再等這段時間才能選落點。
// 換局也要等大字停留結束，所以原打者遲到的點擊會落在這段時間內，不會替自己選好落點
const TURN_GUARD_MS = 250;
// 按「重選落點」後短暫忽略點擊，連點兩下才不會馬上又鎖定在畫面底部
const RESELECT_GUARD_MS = 300;
// 用滑鼠選球種，或重選落點後直接進入力量條時，短暫忽略點擊：面板就在游標下，連點兩下才不會馬上投出
const THROW_GUARD_MS = 250;

function getCanvasRect() {
  return document.getElementById('game-canvas')?.getBoundingClientRect();
}

// phase: 'select_zone' → 'select_type' → 'power_meter' → 'thrown'
export function usePitching() {
  const [phase, setPhaseState] = useState('select_zone');
  const [target, setTarget] = useState(null); // pickTarget 的結果；滑鼠還沒移動過時為 null
  const [isOpen, setIsOpen] = useState(false); // 可以選落點了嗎
  const [size, setSize] = useState({ width: 0, height: 0 }); // 遊戲畫面的大小
  const [pitchType, setPitchTypeState] = useState(null); // 這一球還沒選過球種時為 null
  const [power, setPower] = useState(0);
  const phaseRef = useRef('select_zone'); // 事件處理以這裡為準：滑鼠事件可能比重新 render 更早到
  const acceptFrom = useRef(Infinity); // 這個時間之後的點擊才算選落點（與事件的 timeStamp 同一個時鐘）
  const acceptThrowFrom = useRef(0); // 這個時間之後的點擊才算投出，或算按下「重選落點」
  const typeRef = useRef(null); // pitchType 的最新值，理由同 phaseRef
  const lastCursor = useRef(null); // 最後的滑鼠位置（視窗座標）
  const animRef = useRef(null);
  const meterRef = useRef(0);
  const dirRef = useRef(1);
  const gameState = useGameStore((state) => state.gameState);
  const resultHold = useGameStore((state) => state.resultHold);

  const setPhase = useCallback((next) => {
    phaseRef.current = next;
    setPhaseState(next);
  }, []);

  const setPitchType = useCallback((next) => {
    typeRef.current = next;
    setPitchTypeState(next);
  }, []);

  // 每次重新量畫面，視窗縮放後仍正確
  const aimAt = useCallback(({ x, y }) => {
    const rect = getCanvasRect();
    const picked = rect && pickTarget({ x: x - rect.left, y: y - rect.top }, rect);
    if (picked) setTarget(picked);
    return picked;
  }, []);

  // 面板與虛影依畫面大小擺放
  useLayoutEffect(() => {
    const measure = () => {
      const rect = getCanvasRect();
      if (rect) setSize({ width: rect.width, height: rect.height });
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, []);

  // 判定結束、輪到投手時回到選落點：否則 phase 會停在 'thrown'，投手只能投一球
  const selectAgain = useCallback(() => {
    cancelAnimationFrame(animRef.current);
    setPower(0);
    setPhase('select_zone');
  }, [setPhase]);

  useEffect(() => {
    if (gameState !== 'pitcher_turn') return;
    setPitchType(null); // 新的一球重新選球種；「重選落點」則保留
    selectAgain();
  }, [gameState, selectAgain, setPitchType]);

  // 輪到投手、大字停留也結束後才開放選落點
  useEffect(() => {
    if (gameState !== 'pitcher_turn' || resultHold) return;
    const timer = setTimeout(() => {
      acceptFrom.current = performance.now();
      if (lastCursor.current) aimAt(lastCursor.current); // 滑鼠沒再移動時，虛影也要出現在游標的位置
      setIsOpen(true);
    }, TURN_GUARD_MS);
    return () => {
      clearTimeout(timer);
      acceptFrom.current = Infinity;
      setIsOpen(false);
    };
  }, [gameState, resultHold, aimAt]);

  // 力量條從 0 開始來回擺動
  const startMeter = useCallback(() => {
    cancelAnimationFrame(animRef.current);
    meterRef.current = 0;
    dirRef.current = 1;
    const tick = () => {
      meterRef.current += dirRef.current * 0.025;
      if (meterRef.current >= 1) { meterRef.current = 1; dirRef.current = -1; }
      if (meterRef.current <= 0) { meterRef.current = 0; dirRef.current = 1; }
      setPower(meterRef.current);
      animRef.current = requestAnimationFrame(tick);
    };
    animRef.current = requestAnimationFrame(tick);
    setPhase('power_meter');
  }, [setPhase]);

  // 選好球種就開始力量條；力量條擺動中只換球種，不重來
  const selectType = useCallback((type) => {
    if (phaseRef.current !== 'select_type' && phaseRef.current !== 'power_meter') return;
    setPitchType(type);
    if (phaseRef.current === 'select_type') startMeter();
  }, [setPitchType, startMeter]);

  const clickType = useCallback((type) => {
    acceptThrowFrom.current = performance.now() + THROW_GUARD_MS;
    selectType(type);
  }, [selectType]);

  // 反悔：回到選落點。虛影留在原位，滑鼠移動後才跟著走
  const reselect = useCallback(() => {
    if (phaseRef.current !== 'select_type' && phaseRef.current !== 'power_meter') return;
    acceptFrom.current = performance.now() + RESELECT_GUARD_MS;
    selectAgain();
  }, [selectAgain]);

  // 按鈕可能剛好出現在游標下，連點兩下的第二下不算；Esc 沒有這個限制
  const clickReselect = useCallback((clickedAt) => {
    if (clickedAt >= acceptThrowFrom.current) reselect();
  }, [reselect]);

  // 事件掛在 window：整個畫面都能選落點。只有投手會掛載這個 hook，換局或離開比賽時一起移除
  useEffect(() => {
    const onMouseMove = (e) => {
      lastCursor.current = { x: e.clientX, y: e.clientY };
      if (phaseRef.current === 'select_zone') aimAt(lastCursor.current);
    };
    const onMouseDown = (e) => {
      if (isChatTarget(e.target)) return; // 點聊天介面不選落點
      lastCursor.current = { x: e.clientX, y: e.clientY }; // 還不能選落點時的點擊也記下位置，開放後虛影才會出現在那裡
      if (e.button !== LEFT_BUTTON || phaseRef.current !== 'select_zone' || e.timeStamp < acceptFrom.current) return;
      e.preventDefault(); // 避免選取或拖曳畫面上的文字
      if (!aimAt({ x: e.clientX, y: e.clientY })) return;
      // 重選落點時球種已經選過，直接進入力量條。游標可能還停在面板上，同樣要避免連點兩下就投出
      acceptThrowFrom.current = performance.now() + THROW_GUARD_MS;
      if (typeRef.current) startMeter();
      else setPhase('select_type');
    };
    const onKeyDown = (e) => {
      if (isTypingTarget(e.target)) return; // 1–8 與 Esc 屬於輸入框
      if (e.key === 'Escape') reselect();
      const type = getPitchTypeByKey(e);
      if (type) selectType(type); // 選落點與結果停留時 selectType 不會有作用
    };
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mousedown', onMouseDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [aimAt, reselect, selectType, startMeter, setPhase]);

  // 正常操作送出的值一定合法（pitchMenu.test.js 以伺服器的檢查驗證）。
  // 伺服器對不合法的投球不回應，phase 會停在 'thrown'
  const confirmPitch = useCallback((clickedAt) => {
    if (phaseRef.current !== 'power_meter' || clickedAt < acceptThrowFrom.current) return;
    cancelAnimationFrame(animRef.current);
    const pitch = {
      pitchType: typeRef.current,
      targetX: target.targetX,
      targetY: target.targetY,
      speed: meterRef.current,
    };
    send('pitch:throw', pitch);
    // 伺服器只把球路送給打者；投手端自己記下這一球，才看得到球飛出去
    useGameStore.getState().setIncomingPitch(pitch);
    setPhase('thrown');
  }, [target, setPhase]);

  // 選力量途中離開比賽（例如對手斷線）時，停掉力量條動畫
  useEffect(() => () => cancelAnimationFrame(animRef.current), []);

  // 虛影：選落點時跟著滑鼠，鎖定後停在原位，投出後消失
  const isAiming = gameState === 'pitcher_turn' && phase === 'select_zone' && isOpen;
  const isLocked = gameState === 'pitcher_turn' && (phase === 'select_type' || phase === 'power_meter');
  const ghost = isAiming || isLocked ? target : null;

  return { phase, resultHold, isAiming, ghost, size, pitchType, power, clickType, confirmPitch, clickReselect };
}
