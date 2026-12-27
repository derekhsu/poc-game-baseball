// client/src/components/ModelLoadStatus.jsx
import { loadPlayerModels } from '../scene/playerAssets';
import { useGameStore } from '../store/useGameStore';
import { getLoadErrorText } from './errorText';

/** 自己的模型載入狀態；失敗時顯示原因與重試按鈕 */
export default function ModelLoadStatus() {
  const { status, progress, error } = useGameStore((state) => state.modelLoad);

  if (status === 'error') {
    return (
      <div role="alert" data-testid="model-status" style={{ ...row, color: '#ff6b6b' }}>
        {getLoadErrorText(error)}
        <button type="button" onClick={loadPlayerModels} style={retryBtn}>重試</button>
      </div>
    );
  }
  const percent = progress === null ? '' : ` ${Math.floor(progress * 100)}%`;
  return (
    <div data-testid="model-status" style={row}>
      {status === 'ready' ? '球員模型已載入' : `正在載入球員模型...${percent}`}
    </div>
  );
}

const row = { display: 'flex', alignItems: 'center', gap: 8, height: 32, fontSize: 14, color: '#ccc' };
const retryBtn = { padding: '4px 12px', fontSize: 13, cursor: 'pointer', borderRadius: 6, border: '1px solid #ffffff44', background: '#ffffff22', color: '#fff' };
