// client/src/scene/playerAssets.js
// 球員的模型與動畫（public/models/ 的 FBX，取得方式見 README.md）。整個頁面只載入一次，換局與再開一場都沿用。
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { createModelLoader } from '../modelLoader';
import { useGameStore } from '../store/useGameStore';

const loader = createModelLoader({
  urls: {
    idle: '/models/idle.fbx',
    pitch: '/models/pitcher.fbx',
    hit: '/models/batter_hit.fbx',
    strike: '/models/batter_strike.fbx',
  },
  fetchFn: (...args) => fetch(...args),
  parse: (data) => new FBXLoader().parse(data, '/models/'),
  onChange: (state) => useGameStore.getState().setModelLoad(state),
});

export const loadPlayerModels = loader.load;
export const getPlayerModel = loader.get;
