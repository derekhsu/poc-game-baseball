// client/src/batter/useStance.js
// 打者用 A／D 或左右鍵移動站位。只有打者會掛載；換局、斷線或離開比賽時隨元件卸載停掉。
import { useEffect } from 'react';
import { send } from '../socket';
import { useGameStore } from '../store/useGameStore';
import { useChatStore } from '../store/useChatStore';
import { isTypingTarget } from '../chat';
import { canMoveStance, createStanceMover, getStanceDirection } from './stanceMove';

export function useStance() {
  useEffect(() => {
    const mover = createStanceMover({
      getStance: () => useGameStore.getState().stance,
      canMove: () => canMoveStance(useGameStore.getState()),
      move: (stance) => {
        useGameStore.getState().setStance(stance);
        send('batter:move', { stance });
      },
      now: () => performance.now(),
    });
    const onKeyDown = (e) => {
      if (isTypingTarget(e.target)) return; // 正在打字，A／D 與左右鍵屬於輸入框
      // 按住 Cmd 之類的鍵時，macOS 不送其他鍵的放開事件，先全部停掉
      if (e.metaKey || e.ctrlKey || e.altKey) return mover.stop();
      const direction = getStanceDirection(e);
      if (!direction) return;
      e.preventDefault(); // 左右鍵不可捲動頁面
      if (!e.repeat) mover.press(e.code, direction);
    };
    const onKeyUp = (e) => mover.release(e.code);
    // 開啟聊天時放開事件仍收得到，但按住中的連續移動要立刻停
    const unsubscribe = useChatStore.subscribe((state, previous) => {
      if (state.isOpen && !previous.isOpen) mover.stop();
    });
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', mover.stop);
    return () => {
      unsubscribe();
      mover.stop();
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', mover.stop);
    };
  }, []);
}
