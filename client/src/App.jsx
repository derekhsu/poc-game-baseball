// client/src/App.jsx
import { useGameStore } from './store/useGameStore';
import Lobby from './components/Lobby';
import Loading from './components/Loading';
import Game from './components/Game';
import GameOver from './components/GameOver';

export default function App() {
  const { gamePhase } = useGameStore();
  if (gamePhase === 'game_over') return <GameOver />;
  if (gamePhase === 'playing') return <Game />;
  if (gamePhase === 'loading') return <Loading />;
  return <Lobby />;
}
