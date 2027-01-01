// client/src/components/Game.jsx
import { Canvas } from '@react-three/fiber';
import { Suspense, useState } from 'react';
import { useGameStore } from '../store/useGameStore';
import { getOpponentSeat } from '../store/scoreSelectors';
import { getPitcherSeat } from '../watching';
import BaseballField from '../scene/BaseballField';
import Ball from '../scene/Ball';
import BallTrail from '../scene/BallTrail';
import HitBall from '../scene/HitBall';
import Character from '../scene/Character';
import { BATTER_STANCE, getShownSwing } from '../scene/swingPose';
import PitcherCamera from '../scene/PitcherCamera';
import BatterCamera from '../scene/BatterCamera';
import FieldCamera from '../scene/FieldCamera';
import Outfield from '../scene/Outfield';
import PitchingUI from '../pitcher/PitchingUI';
import BattingUI from '../batter/BattingUI';
import ScoreBoard from './ScoreBoard';
import ResultBanner from './ResultBanner';
import ClosingNotice from './ClosingNotice';
import SpectatorBar from './SpectatorBar';
import SpectatorCount from './SpectatorCount';
import Chat from './Chat';

export default function Game() {
  const {
    role, isSpectator, inningHalf, incomingPitch, gameState, activePlay, lastResult,
    batterSwing, swingStartedAt, swingAim, practiceSwing, stance,
  } = useGameStore();
  const [fieldPlay, setFieldPlay] = useState(null); // 已經切到球場鏡頭的那一次擊球
  const [view, setView] = useState('pitcher'); // 觀戰者選的視角；玩家的視角由角色決定

  const cameraRole = role ?? view; // 目前是哪一個鏡頭（球場鏡頭除外）

  // 投來的球：打出去之後計數還在排隊，gameState 仍是 ball_in_flight，要另外排除，否則會同時看到兩顆球
  const showBall = gameState === 'ball_in_flight' && incomingPitch && !activePlay;
  // 鏡頭、球的大小、影子與守備圈都看這一個值，才會在同一格切換。以物件比對，擊球結束就自動切回
  const isFieldView = activePlay !== null && fieldPlay === activePlay;
  // 結果確定（大字出現）時亮起接到球的守備圈或整片內野
  const caughtBy = isFieldView && lastResult ? activePlay.play.by : null;

  // 由局數推得場上兩個角色各是哪個席位，隊伍顏色跟著席位走；觀戰者沒有席位，也適用
  const pitcherSeat = getPitcherSeat(inningHalf);
  const batterSeat = getOpponentSeat(pitcherSeat);

  // 投手動畫狀態：切到球場鏡頭時就回到待機，切回來時已經站好
  const pitcherAnim = gameState === 'ball_in_flight' && !isFieldView ? 'pitch' : 'idle';
  // 打者的揮棒：只看這一球有沒有揮棒，不看 gameState（判定後立刻變回 pitcher_turn）。
  // 打者的畫面在放開時就開始揮，投手的畫面在收到結果時
  const swing = getShownSwing(
    batterSwing && { name: batterSwing, startedAt: swingStartedAt, aim: swingAim },
    practiceSwing,
  );

  return (
    <div id="game-canvas" style={{ width: '100vw', height: '100vh', position: 'relative', background: '#1a1a2e' }}>
      <Canvas shadows>
        <Suspense fallback={null}>
          {isFieldView ? <FieldCamera activePlay={activePlay} /> : cameraRole === 'pitcher' ? <PitcherCamera /> : <BatterCamera />}
          <BaseballField />
          <Outfield seat={pitcherSeat} isFieldView={isFieldView} caughtBy={caughtBy} />

          {/* 投手角色：站在投手丘上，面朝本壘板 */}
          <Character
            role="pitcher"
            seat={pitcherSeat}
            animationState={pitcherAnim}
            pitchStartedAt={incomingPitch?.startedAt}
            position={[0, 0.2, -18.4]}
            rotation={0}
          />

          {/* 打者角色：站位見 BATTER_STANCE */}
          <Character
            role="batter"
            seat={batterSeat}
            animationState={swing?.name ?? 'idle'}
            swing={swing}
            stance={stance}
            position={BATTER_STANCE.position}
            rotation={BATTER_STANCE.rotation}
          />

          {/* 球體 + 軌跡殘影 */}
          {showBall && (
            <>
              <Ball key={JSON.stringify(incomingPitch)} pitch={incomingPitch} />
              <BallTrail pitch={incomingPitch} />
            </>
          )}
          {activePlay && (
            <HitBall
              activePlay={activePlay}
              pitch={incomingPitch}
              isFieldView={isFieldView}
              onFieldView={() => setFieldPlay(activePlay)}
            />
          )}
        </Suspense>
      </Canvas>

      {/* HTML overlays */}
      <ScoreBoard />
      <ResultBanner />
      {/* 記分板正下方，在好球帶與面板之上 */}
      <ClosingNotice style={{ position: 'absolute', top: 84, left: '50%', transform: 'translateX(-50%)', margin: 0, zIndex: 25 }} />
      {role === 'pitcher' && <PitchingUI />}
      {role === 'batter' && <BattingUI />}
      <SpectatorCount style={{ position: 'absolute', top: 16, left: 16, zIndex: 10 }} />
      {isSpectator && <SpectatorBar view={view} onChangeView={setView} />}
      {/* 放在最後、不跟著角色重新掛載 */}
      <Chat side={cameraRole === 'batter' ? 'right' : 'left'} isFieldView={isFieldView} />
    </div>
  );
}
