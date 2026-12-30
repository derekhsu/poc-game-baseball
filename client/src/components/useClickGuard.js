import { useEffect, useState } from 'react';

// 剛換到新畫面時，危險的按鈕先不能按（毫秒）：它和上一個畫面的按鈕位置重疊，連點兩下會誤按
const CLICK_GUARD_MS = 1000;

/** @returns {boolean} 畫面出現滿 ms 後為 true */
export function useClickGuard(ms = CLICK_GUARD_MS) {
  const [isReady, setReady] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setReady(true), ms);
    return () => clearTimeout(timer);
  }, [ms]);
  return isReady;
}
