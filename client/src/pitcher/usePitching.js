// client/src/pitcher/usePitching.js
import { useState, useRef, useCallback, useEffect } from 'react';
import { send } from '../socket';
import { useGameStore } from '../store/useGameStore';

// phase: 'select_zone' → 'select_type' → 'power_meter' → 'thrown'
export function usePitching() {
  const [phase, setPhase] = useState('select_zone');
  const [target, setTarget] = useState({ x: 0, y: 0 });
  const [pitchType, setPitchType] = useState('fastball');
  const [power, setPower] = useState(0);
  const animRef = useRef(null);
  const meterRef = useRef(0);
  const dirRef = useRef(1);
  const gameState = useGameStore((state) => state.gameState);

  const handleZoneClick = useCallback((x, y) => {
    setTarget({ x, y });
    setPhase('select_type');
  }, []);

  const handleDragEnd = useCallback((dx, dy) => {
    let type = 'fastball';
    if (Math.abs(dy) > Math.abs(dx) && dy > 10) type = 'curveball';
    else if (Math.abs(dx) > Math.abs(dy) && Math.abs(dx) > 10) type = 'slider';
    setPitchType(type);
    setPhase('power_meter');

    // 啟動力量弧動畫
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
  }, []);

  const confirmPitch = useCallback(() => {
    cancelAnimationFrame(animRef.current);
    send('pitch:throw', {
      pitchType,
      targetX: target.x,
      targetY: target.y,
      speed: meterRef.current,
    });
    setPhase('thrown');
  }, [pitchType, target]);

  const reset = useCallback(() => {
    cancelAnimationFrame(animRef.current);
    setPhase('select_zone');
    setPower(0);
  }, []);

  // 判定結束、輪到投手時回到選落點：否則 phase 會停在 'thrown'，投手只能投一球
  useEffect(() => {
    if (gameState === 'pitcher_turn') reset();
  }, [gameState, reset]);

  return { phase, target, pitchType, power, handleZoneClick, handleDragEnd, confirmPitch, reset };
}
