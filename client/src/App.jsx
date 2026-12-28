// client/src/App.jsx
import { useGameStore } from './store/useGameStore';
import Lobby from './components/Lobby';
import Loading from './components/Loading';
import Game from './components/Game';
import GameOver from './components/GameOver';
import Watch from './components/Watch';

export default function App() {
  const { gamePhase, isSpectator, modelLoad } = useGameStore();
  if (gamePhase === 'game_over') return <GameOver />;
  // 比賽開始不等觀戰者載入；自己還沒載入完時先留在觀戰頁面
  if (gamePhase === 'watching' || (isSpectator && modelLoad.status !== 'ready')) return <Watch />;
  if (gamePhase === 'playing') return <Game />;
  if (gamePhase === 'loading') return <Loading />;
  return <Lobby />;
}
