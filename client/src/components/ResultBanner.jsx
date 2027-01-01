// client/src/components/ResultBanner.jsx
import { useGameStore } from '../store/useGameStore';
import { getBannerTop } from '../scene/fieldView';
import { getResultText } from './resultText';

export default function ResultBanner() {
  const { lastResult } = useGameStore();
  if (!lastResult) return null;

  const { text, color, big } = getResultText(lastResult);

  return (
    <>
      <style>{'@keyframes result-flash { 50% { opacity: 0.45; } }'}</style>
      <div data-testid="result-banner" style={{
        position: 'absolute',
        top: `${getBannerTop(lastResult) * 100}%`,
        left: '50%',
        transform: 'translateX(-50%)',
        fontSize: big ? 72 : 52,
        fontWeight: 900,
        fontFamily: 'sans-serif',
        color,
        textShadow: '0 0 24px currentColor, 0 2px 8px #000',
        pointerEvents: 'none',
        zIndex: 23, // 在聊天（22）之上：寬的大字不可被聊天訊息蓋住
        whiteSpace: 'nowrap',
        animation: big ? 'result-flash 0.5s ease-in-out infinite' : 'none',
      }}>
        {text}
      </div>
    </>
  );
}
