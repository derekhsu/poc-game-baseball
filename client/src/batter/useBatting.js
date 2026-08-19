// client/src/batter/useBatting.js
import { useState, useRef, useCallback, useEffect } from 'react';
import { send } from '../socket';
import { useGameStore } from '../store/useGameStore';

// phase: 'idle' → 'charging' → 'aiming' → 'swung'
export function useBatting() {
  const [phase, setPhase] = useState('idle');
  const [power, setPower] = useState(0);
  const [cursorPos, setCursorPos] = useState({ x: 0, y: 0 });
  const chargeStart = useRef(null);
  const chargeValue = useRef(0);
  const animRef = useRef(null);
  const { gameState, incomingPitch } = useGameStore();

  // 重置狀態
  useEffect(() => {
    if (gameState === 'pitcher_turn') {
      setPhase('idle');
      setPower(0);
      chargeValue.current = 0;
    }
  }, [gameState]);

  // 球到達後若打者未揮棒，自動送出 no_swing
  useEffect(() => {
    if (!incomingPitch || phase !== 'idle') return;
    const speed = incomingPitch.speed ?? 0.5;
    const duration = (1.5 - speed * 0.9) * 1000 + 300;
    const timer = setTimeout(() => {
      if (phase === 'idle') handleNoSwing();
    }, duration);
    return () => clearTimeout(timer);
  }, [incomingPitch]);

  const handleMouseDown = useCallback(() => {
    if (phase === 'idle') {
      setPhase('charging');
      chargeStart.current = Date.now();
      const tick = () => {
        const elapsed = (Date.now() - chargeStart.current) / 2000;
        chargeValue.current = Math.min(elapsed, 1);
        setPower(chargeValue.current);
        animRef.current = requestAnimationFrame(tick);
      };
      animRef.current = requestAnimationFrame(tick);
    } else if (phase === 'aiming') {
      handleSwing();
    }
  }, [phase, cursorPos, incomingPitch]);

  const handleMouseUp = useCallback(() => {
    if (phase === 'charging') {
      cancelAnimationFrame(animRef.current);
      setPhase('aiming');
    }
  }, [phase]);

  const handleMouseMove = useCallback((e) => {
    if (phase === 'aiming') setCursorPos({ x: e.clientX, y: e.clientY });
  }, [phase]);

  const handleSwing = () => {
    cancelAnimationFrame(animRef.current);
    const rect = document.getElementById('game-canvas')?.getBoundingClientRect();
    const nx = rect ? ((cursorPos.x - rect.left) / rect.width) * 2 - 1 : 0;
    send('swing:attempt', { timing: 1.0, directionX: nx });
    setPhase('swung');
  };

  const handleNoSwing = useCallback(() => {
    cancelAnimationFrame(animRef.current);
    send('pitch:no_swing');
    setPhase('swung');
  }, []);

  return { phase, power, cursorPos, handleMouseDown, handleMouseUp, handleMouseMove, handleNoSwing };
}
