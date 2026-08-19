// client/src/components/Game.jsx
import { Canvas } from '@react-three/fiber';
import { Suspense, useState } from 'react';
import { useGameStore } from '../store/useGameStore';
import BaseballField from '../scene/BaseballField';
import Ball from '../scene/Ball';
import PitcherCamera from '../scene/PitcherCamera';
import BatterCamera from '../scene/BatterCamera';
import PitchingUI from '../pitcher/PitchingUI';
import BattingUI from '../batter/BattingUI';
import ScoreBoard from './ScoreBoard';
import ResultBanner from './ResultBanner';

export default function Game() {
  const { role, incomingPitch, gameState } = useGameStore();
  const [ballVisible, setBallVisible] = useState(false);

  // 當新球投出時顯示球，判定後隱藏
  const showBall = gameState === 'ball_in_flight' && incomingPitch;

  return (
    <div id="game-canvas" style={{ width: '100vw', height: '100vh', position: 'relative', background: '#1a1a2e' }}>
      <Canvas shadows>
        <Suspense fallback={null}>
          {role === 'pitcher' ? <PitcherCamera /> : <BatterCamera />}
          <BaseballField />
          {showBall && (
            <Ball
              key={JSON.stringify(incomingPitch)}
              pitch={incomingPitch}
              onArrival={() => setBallVisible(false)}
            />
          )}
        </Suspense>
      </Canvas>

      {/* HTML overlays */}
      <ScoreBoard />
      <ResultBanner />
      {role === 'pitcher' && <PitchingUI />}
      {role === 'batter' && <BattingUI />}
    </div>
  );
}
