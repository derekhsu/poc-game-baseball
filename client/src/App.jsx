// client/src/App.jsx
import { useGameStore } from './store/useGameStore';
import Lobby from './components/Lobby';
import Game from './components/Game';
import GameOver from './components/GameOver';

export default function App() {
  const { gamePhase } = useGameStore();
  if (gamePhase === 'game_over') return <GameOver />;
  if (gamePhase === 'playing') return <Game />;
  return <Lobby />;
}
