// 部署前檢查動畫檔。它們不在 repo 裡，少了也能建置成功，但會做出不能玩的網站。
import { statSync } from 'node:fs';

const MODELS = new URL('../../client/public/models/', import.meta.url);
const NAMES = ['idle.fbx', 'pitcher.fbx', 'batter_hit.fbx', 'batter_strike.fbx'];

const missing = NAMES.filter((name) => !(statSync(new URL(name, MODELS), { throwIfNoEntry: false })?.size > 0));
if (missing.length > 0) {
  console.error(`缺少動畫檔：${missing.map((name) => `client/public/models/${name}`).join('、')}`);
  console.error('動畫檔不在 repo 裡，取得方式見 README.md 的「動畫檔」。');
  process.exit(1);
}
