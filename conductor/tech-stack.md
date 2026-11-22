# Tech Stack：Baseball 1v1

> 版本取自 `client/package.json` 與 `server/package.json`。選型理由見 `docs/pm/2025-08-19-adr.md`。
> 依 workflow 規定：變更技術棧前，先更新本檔並加上日期註記。

## 專案型態

兩個各自獨立的 npm 專案（`client/`、`server/`），根目錄沒有 `package.json`，沒有 workspace。

## 用戶端（`client/`，ESM）

| 類別 | 技術 | 版本 |
|---|---|---|
| 語言 | JavaScript + JSX（無 TypeScript） | — |
| UI 框架 | React / React DOM | ^19.0.0 |
| 建置工具 | Vite | 5.2.14 |
| React 外掛 | @vitejs/plugin-react | 4.3.3 |
| 3D 引擎 | three | ^0.175.0 |
| React 3D 綁定 | @react-three/fiber | ^9.0.0 |
| 3D 輔助元件 | @react-three/drei（`useFBX`、`useAnimations`） | ^10.0.0 |
| 狀態管理 | zustand | ^5.0.1 |
| 即時通訊 | 瀏覽器原生 `WebSocket` | — |
| 樣式 | inline style 物件 + 少量 CSS（`App.css`、`index.css`） | — |
| 3D 資產 | Mixamo FBX，放在 `client/public/models/` | — |

設定：`VITE_WS_URL`（`client/.env.development`，預設 `ws://localhost:8080`）；dev server 連接埠 5173。

## 伺服器（`server/`，CommonJS）

| 類別 | 技術 | 版本 |
|---|---|---|
| 執行環境 | Node.js | `>=22.12.0`（宣告於 `server/package.json` 的 `engines`） |
| WebSocket | ws | ^8.21.3 |
| 房間代碼 | nanoid | ^6.0.1 |
| 資料儲存 | in-memory `Map`（無資料庫、無持久化） | — |

設定：`PORT` 環境變數（預設 8080）。啟動方式為 `node index.js`，沒有 `start` script。

> 2026-11-22 註記：Node.js 版本需求定為 `>=22.12.0`。原因：nanoid 6 為純 ESM 套件，`server/room.js` 以 `require('nanoid')` 載入，需要預設啟用 `require(esm)` 的 Node.js 22.12 以上；這也高於覆蓋率門檻旗標所需的 22.8.0。本機實測版本為 v26.13.1。

## 架構

- 伺服器為唯一判定來源（authoritative server）；用戶端只送輸入、顯示結果。
- 通訊協定：JSON 訊息 `{ type, ...payload }`，完整訊息表見根目錄 `AGENTS.md`。
- 遊戲規則集中在 `server/gameEngine.js`，以純函式實作。

## 測試與品質工具

> 2026-11-22 註記：伺服器的測試工具選型由 track `test-scoring_20261122` 定案，採用 Node.js 內建工具，不新增任何 npm 套件（`server/node_modules` 已提交進版控）。選型理由見該 track 的 `spec.md` 3.1。

| 項目 | 現況 |
|---|---|
| 測試框架（`server/`） | Node.js 內建 `node:test`（`describe` / `it`）+ `node:assert/strict`；測試檔放在 `server/test/<模組名>.test.js` |
| 覆蓋率工具（`server/`） | Node.js 內建 `--experimental-test-coverage`（實驗性旗標，報表格式可能隨 Node.js 版本變動；v26.13.1 實測不會印出 ExperimentalWarning）；以 `--test-coverage-lines` / `--test-coverage-branches` / `--test-coverage-functions` 強制 line、branch、function 皆不低於 80%，未達門檻時行程以非 0 結束 |
| 測試框架（`client/`） | 無；以 `npm run build` 加手動對戰驗證 |
| Lint | `client/.oxlintrc.json` 存在，但 oxlint 未列入相依套件，也沒有 script |
| 型別檢查 | 無 |
| CI | 無 |

## 開發與部署

- 本機開發：`.vscode/launch.json` 的 compound 設定可同時啟動 server 與 client。
- 部署：尚未設定；PRD 規劃為可部署到 Render / Railway。
- 目標瀏覽器：Chrome 90+、Firefox 88+、Safari 14+（WebGL 2.0）。
