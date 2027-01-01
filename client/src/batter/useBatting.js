// client/src/batter/useBatting.js
import { useState, useRef, useCallback, useEffect, useLayoutEffect } from 'react';
import { send } from '../socket';
import { useGameStore } from '../store/useGameStore';
import { getArrivalDelay, getNoSwingDelay } from '../scene/pitchPath';
import { getSecondsSinceRelease } from '../scene/pitchTiming';
import { getHitBox, screenToTarget, targetToScreen } from '../scene/batterView';
import { canCharge, getChargePower, resolveRelease } from './swingInput';
import { canMoveStance } from './stanceMove';
import { isChatTarget } from '../chat';

const LEFT_BUTTON = 0;
const LEFT_BUTTON_MASK = 1; // MouseEvent.buttons 中代表左鍵的位元

// 遊戲畫面在視窗中的位置與大小；每次重新量，視窗縮放後仍正確
function measureView() {
  const rect = document.getElementById('game-canvas')?.getBoundingClientRect();
  return rect ? { left: rect.left, top: rect.top, width: rect.width, height: rect.height } : null;
}

// phase: 'ready' → 'charging'（按住）→ 'locked'（已放開揮棒，框停在原位）
// 沒揮棒而自動判定時為 'no_swing'；手還按著就留在 'charging'
// 等投手投球時也能按住放開試揮：phase 只走 'ready' 與 'charging'，不送訊息，也不算回應任何一球
export function useBatting() {
  const [phase, setPhase] = useState('ready');
  const [power, setPower] = useState(0);
  const [isReleased, setIsReleased] = useState(false); // 蓄力中：球離手了嗎，離手後放開才算揮棒
  const [cursor, setCursor] = useState(null); // 最後的滑鼠位置（視窗座標）；滑鼠還沒動過時為 null
  const [lockedTarget, setLockedTarget] = useState(null); // 揮棒的落點；記落點而不是像素，視窗縮放後仍正確
  const [view, setView] = useState(null);
  // 有效的按下時間；沒按著、已取消或已用掉時為 null。不管有沒有球都會記，球來之前就能先按住
  const pressedAt = useRef(null);
  const animRef = useRef(null);
  const swingTimer = useRef(null); // 已揮棒、等球到本壘才送出
  const answeredPitch = useRef(null); // 已回應（揮棒或沒揮棒）的那一球，以 incomingPitch 物件辨識
  const swungPitch = useRef(null); // 其中以揮棒回應的那一球
  const { gameState, incomingPitch, resultHold, activePlay, stance } = useGameStore();

  // 打擊框一開始就要顯示，所以掛載時先量一次
  useLayoutEffect(() => {
    const measure = () => setView(measureView());
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, []);

  // 目前可以回應的球；沒有球在飛、球已打出去或這一球已回應過時為 null。
  // 直接讀 store 的最新值，避免事件與計時器拿到舊 closure 裡的狀態
  const getOpenPitch = useCallback(() => {
    const { gameState, incomingPitch, activePlay } = useGameStore.getState();
    if (gameState !== 'ball_in_flight' || activePlay || incomingPitch === answeredPitch.current) return null;
    return incomingPitch;
  }, []);

  // 事件處理用：直接讀 store 的最新值
  // 可以試揮的時候就是可以移動站位的時候：投手投出前
  const canPracticeNow = useCallback(() => canMoveStance(useGameStore.getState()), []);

  // 按著就蓄力，大字停留中也是（不蓄力的情況見 canCharge）
  const startCharging = useCallback(() => {
    if (pressedAt.current === null || !canCharge(useGameStore.getState(), swungPitch.current)) return;
    const pitch = getOpenPitch();
    cancelAnimationFrame(animRef.current);
    const tick = () => {
      const now = performance.now();
      setPower(getChargePower(pressedAt.current, now));
      setIsReleased(pitch !== null && getSecondsSinceRelease(pitch.startedAt, now) >= 0);
      animRef.current = requestAnimationFrame(tick);
    };
    tick();
    setPhase('charging');
  }, [getOpenPitch]);

  // 放掉這次按下，回到可以再按的狀態；還沒回應的球仍可回應
  const cancelPress = useCallback(() => {
    pressedAt.current = null;
    const state = useGameStore.getState();
    if (!canCharge(state, swungPitch.current)) return; // 沒在蓄力：已揮棒的框要停在原位
    cancelAnimationFrame(animRef.current);
    setPower(0);
    // 沒揮而自動判定、結果還沒到時，回到「等待判定」
    const isWaiting = state.gameState === 'ball_in_flight' && !state.resultHold && state.incomingPitch === answeredPitch.current;
    setPhase(isWaiting ? 'no_swing' : 'ready');
  }, []);

  const handleNoSwing = useCallback(() => {
    const pitch = getOpenPitch();
    if (!pitch) return;
    answeredPitch.current = pitch;
    send('pitch:no_swing');
    // 仍按著時不清 pressedAt，蓄力畫面維持到下一球；提示跟著改，所以要重畫
    if (pressedAt.current !== null) return setIsReleased(false);
    cancelAnimationFrame(animRef.current);
    setPhase('no_swing');
  }, [getOpenPitch]);

  // 輪到投手時重置。不清 pressedAt：還按著的話，結果停留結束時接著蓄力
  useEffect(() => {
    if (gameState !== 'pitcher_turn') return;
    setPhase('ready');
    setPower(0);
    startCharging();
  }, [gameState, resultHold, startCharging]);

  // 球到達後若打者未揮棒，自動送出 no_swing；按住不放也一樣，球過了就不能再揮
  useEffect(() => {
    if (gameState !== 'ball_in_flight' || !incomingPitch) return;
    startCharging(); // 球來之前就按住了
    // 時限與畫面上的球用同一個起點推算，含投手出手前的準備時間
    const timer = setTimeout(handleNoSwing, getNoSwingDelay(incomingPitch, performance.now()));
    // 這一球結束或元件卸載時，連同蓄力動畫與尚未送出的揮棒一起停掉
    return () => {
      clearTimeout(timer);
      clearTimeout(swingTimer.current);
      cancelAnimationFrame(animRef.current);
    };
  }, [gameState, incomingPitch, startCharging, handleNoSwing]);

  // 滑鼠事件掛在 window：整個畫面都能操作，蓄力時拖到視窗外放開也收得到。
  // 只有打者會掛載這個 hook，換局、斷線或離開比賽時隨元件卸載一起移除，不影響投手端
  useEffect(() => {
    const swing = (e, { timing, power }) => {
      const pitch = getOpenPitch();
      const rect = measureView();
      const target = rect && screenToTarget({ x: e.clientX - rect.left, y: e.clientY - rect.top }, rect, useGameStore.getState().stance);
      if (!target) return cancelPress(); // 換算不出落點就不揮，由自動判定回應
      const attempt = { timing, directionX: target.targetX, directionY: target.targetY, power };
      // 放開就算已回應，之後的操作與自動判定都不會再送；球到本壘才送出，晚揮則立即送出
      answeredPitch.current = pitch;
      swungPitch.current = pitch;
      pressedAt.current = null;
      cancelAnimationFrame(animRef.current);
      setPower(power);
      setLockedTarget(target);
      setPhase('locked');
      // 立刻揮棒，不等球到本壘與伺服器。還不知道打不打得中，一律用打擊動畫（與揮空的前段幾乎相同，且較早收棒）
      useGameStore.getState().setBatterSwing('hit', target);
      const sendSwing = () => {
        // 斷線提示（alert）關閉後，計時器可能早於元件卸載執行，所以送出前再確認仍是同一球
        const { gamePhase, gameState, incomingPitch } = useGameStore.getState();
        if (gamePhase !== 'playing' || gameState !== 'ball_in_flight' || incomingPitch !== pitch) return;
        send('swing:attempt', attempt);
      };
      const delay = getArrivalDelay(pitch, performance.now());
      if (delay > 0) swingTimer.current = setTimeout(sendSwing, delay);
      else sendSwing();
    };

    // 試揮：只在自己的畫面揮一次，位置一樣跟著框。不送訊息、不碰 answeredPitch
    const practice = (e) => {
      const rect = measureView();
      const target = rect && screenToTarget({ x: e.clientX - rect.left, y: e.clientY - rect.top }, rect, useGameStore.getState().stance);
      cancelPress();
      if (target) useGameStore.getState().startPracticeSwing(target);
    };

    const onMouseDown = (e) => {
      // 點聊天介面不蓄力，也不可 preventDefault，否則輸入框拿不到焦點。放開事件照常處理，才不會卡在按住
      if (e.button !== LEFT_BUTTON || isChatTarget(e.target)) return;
      e.preventDefault(); // 避免選取或拖曳畫面上的文字，瀏覽器進入拖曳後就收不到放開
      setCursor({ x: e.clientX, y: e.clientY });
      pressedAt.current = e.timeStamp;
      startCharging();
    };

    const onMouseUp = (e) => {
      if (e.button !== LEFT_BUTTON) return;
      setCursor({ x: e.clientX, y: e.clientY });
      const release = resolveRelease(getOpenPitch(), pressedAt.current, e.timeStamp, canPracticeNow());
      if (release.action === 'swing') swing(e, release);
      else if (release.action === 'practice') practice(e);
      // 取消與忽略都要放掉這次按下：手已經放開，之後不可自己接著蓄力
      else cancelPress();
    };

    const onMouseMove = (e) => {
      // 放開的事件被系統吃掉（例如切換到其他視窗）：不知道何時放開的，只能取消，不可當成揮棒
      if (pressedAt.current !== null && !(e.buttons & LEFT_BUTTON_MASK)) cancelPress();
      setCursor({ x: e.clientX, y: e.clientY });
    };

    // 右鍵選單會吃掉放開事件，所以不讓它出現。Mac 的 Control＋點擊也會走到這裡，
    // 不能確定之後收不收得到放開，直接取消；按住左鍵時多按了右鍵則不影響蓄力
    const onContextMenu = (e) => {
      if (isChatTarget(e.target)) return; // 輸入框的右鍵選單（貼上）照常
      e.preventDefault();
      if (e.ctrlKey) cancelPress();
    };

    window.addEventListener('mousedown', onMouseDown);
    window.addEventListener('mouseup', onMouseUp);
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('contextmenu', onContextMenu);
    window.addEventListener('blur', cancelPress);
    return () => {
      cancelAnimationFrame(animRef.current); // 試揮的蓄力不屬於任何一球，卸載時要自己停
      window.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('mouseup', onMouseUp);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('contextmenu', onContextMenu);
      window.removeEventListener('blur', cancelPress);
    };
  }, [getOpenPitch, startCharging, cancelPress, canPracticeNow]);

  // 這一球還沒有結果；結果出來後沒按著的框立刻恢復大小並跟著游標，不等上面的重置
  const isPitchLive = gameState === 'ball_in_flight' && !resultHold;
  const canPractice = canMoveStance({ gamePhase: 'playing', gameState, resultHold, activePlay });
  const shownPhase = isPitchLive || phase === 'charging' ? phase : 'ready';
  const hasOpenPitch = isPitchLive && incomingPitch !== answeredPitch.current; // 蓄力中：有球可以打嗎
  const hitBox = view && getBox(view, shownPhase === 'locked' ? lockedTarget : null, cursor, shownPhase === 'ready' ? 0 : power, stance);

  return { phase: shownPhase, isPitchLive, hasOpenPitch, canPractice, isReleased, power, hitBox };
}

// 打擊框在遊戲畫面上的位置與大小，大小等於伺服器判定打進場內的範圍。
// 位置依序取：揮棒的落點、游標指到的落點、好球帶中央（滑鼠還沒動過）
function getBox(view, lockedTarget, cursor, power, stance) {
  // 游標超出揮得到的範圍時框停在邊緣，和送出的落點同一個值
  const target = lockedTarget
    ?? (cursor ? screenToTarget({ x: cursor.x - view.left, y: cursor.y - view.top }, view, stance) : { targetX: 0, targetY: 0 });
  if (!target) return null;
  const center = targetToScreen(target.targetX, target.targetY, view);
  const size = getHitBox(center, view, power);
  return size && { left: center.x - size.width / 2, top: center.y - size.height / 2, ...size };
}
