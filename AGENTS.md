# AGENTS.md

純瀏覽器的 1v1 棒球投打對戰 PoC：一人當投手、一人當打者，以房間代碼配對，透過 WebSocket 即時同步，3D 畫面用 React Three Fiber 呈現。

文件與程式註解以繁體中文為主，請沿用。

## 專案結構

兩個各自獨立的 npm 專案，根目錄沒有 `package.json`，也沒有 workspace 設定。

```
server/                 Node.js WebSocket 伺服器（CommonJS）
  index.js              啟動 WebSocketServer、事件接線與 JSON 解析（不含遊戲邏輯）
  messageHandler.js     訊息分派（handleMessage）、換局與結束判定、斷線處理
  room.js               房間的建立 / 加入 / 移除，broadcast 與 sendTo
  gameEngine.js         純函式：resolveAtBat（判定）、applyResult（計數）、determineWinner（勝負）
  test/                 node:test 測試（*.test.js）；helpers/ 為測試輔助程式
client/                 Vite + React 19（ESM）
  src/socket.js         WebSocket 連線，伺服器訊息 → store
  src/store/            zustand 全域狀態（useGameStore）
  src/store/scoreSelectors.js  純函式：席位 → 「你 / 對手」的分數與勝負
  src/components/       Lobby / Game / GameOver / ScoreBoard / ResultBanner
  src/pitcher/          投手 UI 與 usePitching（選位置 → 球種 → 力量條）
  src/batter/           打者 UI 與 useBatting（蓄力 → 瞄準 → 揮棒）
  src/scene/            R3F 場景：球場、球、軌跡、角色、兩種攝影機
  public/models/        執行時載入的 Mixamo FBX 動畫
assets/                 FBX 原始檔（public/models 的來源，未被程式引用）
docs/pm/                PRD、ADR、使用者故事等產品文件
docs/plans/             實作計畫
```

## 指令

```bash
# 伺服器（預設 ws://localhost:8080，可用 PORT 覆寫）
cd server && npm install && node index.js
cd server && npm test                 # node:test，執行 test/**/*.test.js
cd server && npm run test:coverage    # 加上覆蓋率報表與 80% 門檻

# 用戶端（http://localhost:5173）
cd client && npm install && npm run dev
cd client && npm run build      # 產出 dist/
```

- 用戶端的伺服器位址來自 `client/.env.development` 的 `VITE_WS_URL`。
- VS Code 的 `🎮 Baseball 1v1 (Server + Client)` compound 設定可同時啟動兩者。
- **伺服器有自動化測試**（`node:test` + `node:assert/strict`，需要 Node.js `>=22.12.0`）。修改 `server/` 後執行 `cd server && npm run test:coverage`；line / branch / function 的 80% 門檻比對的是報表最後一列「all files」的合計值，不是逐檔比對，個別檔案是否達標要看報表中該檔案那一列。`server/index.js` 只在端對端測試的子行程中執行，不計入覆蓋率。
- **用戶端沒有自動化測試**，驗證變更的方式是 `cd client && npm run build` 加上實際開兩個瀏覽器分頁對戰。
- 目前**沒有 lint 指令**（`client/.oxlintrc.json` 存在，但 oxlint 未列入相依套件）。

## 架構重點

**伺服器是唯一的判定來源。** 用戶端只送出輸入，結果一律由伺服器計算後廣播，不要在用戶端自行判定好壞球或安打。

房間狀態機（`room.state`）：`waiting → pitcher_turn ⇄ ball_in_flight → game_over`。伺服器會忽略與當前狀態不符的訊息。

訊息格式為 `{ type, ...payload }` 的 JSON：

| 方向 | type | 內容 |
|---|---|---|
| C→S | `room:create` | — |
| C→S | `room:join` | `roomId` |
| C→S | `pitch:throw` | `pitchType`, `targetX`, `targetY`, `speed` |
| C→S | `swing:attempt` | `timing`, `directionX` |
| C→S | `pitch:no_swing` | — |
| S→C | `room:created` | `roomId`, `role`, `seat`（固定為 `host`） |
| S→C | `room:error` | `error`（`room_not_found` / `room_full`） |
| S→C | `game:ready` | `role`, `seat`（各自收到自己的席位） |
| S→C | `pitch:incoming`（打者）/ `pitch:confirmed`（投手） | 球路資料 / — |
| S→C | `hit:result` | `outcome`（`strike`/`ball`/`hit`/`foul`）, `label` |
| S→C | `count:update` | `strikes`, `balls`, `outs`, `score`（`{ host, guest }`） |
| S→C | `inning:switch` | `half`, `score`（`{ host, guest }`） |
| S→C | `game:over` | `winner`（`host` / `guest` / `draw`）, `score`（`{ host, guest }`） |
| S→C | `opponent:disconnected` | — |

`score` 一律是以席位為鍵的 `{ host, guest }`，`winner` 是 `host`、`guest` 或 `draw`，都由伺服器決定。

新增或修改訊息時，`server/messageHandler.js` 的 `handleMessage` 與 `client/src/socket.js` 的 `handleServerMessage` 必須同步更新。

用戶端有兩層狀態：`gamePhase`（`lobby`/`waiting`/`playing`/`game_over`，決定 `App.jsx` 顯示哪個畫面）與 `gameState`（`pitcher_turn`/`ball_in_flight`，對應伺服器的房間狀態）。

場景座標：本壘在原點附近，投手丘在 `z = -18.4`，打者站在 `[0.7, 0, 0.5]`。`targetX` / `targetY` 是好球帶正規化座標，`[-1, 1]` 內為好球。

## 已知問題與注意事項

- **席位（seat）與角色（role）是兩件事。** 席位是玩家的固定身分：建立房間的是 `host`，加入的是 `guest`，房間存續期間不變。角色是目前的攻守：`pitcher` 或 `batter`，每半局交換（`host` 先投球）。比分與勝負一律以席位為鍵；伺服器用 `room.battingSeat` 記錄目前打擊方的席位，換局時反轉。用戶端把自己的 `seat` 存在 store，透過 `scoreSelectors.js` 換算成「你 / 對手」；收到 `inning:switch` 時只在本地反轉 `role`，不得更動 `seat`。
- **上半局有人斷線後，第三個出局會讓伺服器丟出例外。** 一方在上半局斷線、留下的一方又讓第三個出局成立時，`handleInningOver` 交換角色後會對 `null` 設定 `_role` 而丟出 `TypeError`，`inning:switch` 不會送出（例外被 `server/index.js` 的 `try/catch` 接住，印成 `Invalid message`）。現況已有測試固定，尚未修正。
- **揮棒時機尚未實作。** `useBatting` 送出的 `timing` 固定為 `1.0`，判定實際上只看 `directionX`。
- **四壞球不會得分或推進**，只重置球數；遊戲目前沒有壘包概念，安打直接算 1 分。
- **只有打者端收得到球路資料**（`pitch:incoming`），投手端的 `incomingPitch` 為空，因此看不到球的飛行動畫。
- `Game.jsx` 裡的紅、藍方塊是定位用的診斷物件，不是正式內容。
- `Character.jsx` 以 `idle.fbx` 的骨架當模型，其餘 FBX 只取動畫片段；新增動畫時需使用同一套 Mixamo 骨架。
- `server/node_modules` 已被提交進版控，且根目錄與 `server/` 都沒有 `.gitignore`；`git add` 時留意 `.DS_Store` 與體積大的 FBX。
- 斷線後房間即失效，沒有重連機制；房間只存在記憶體中，重啟伺服器會全部消失。
- `client/README.md` 是 Vite 範本原文，與本專案無關。

## 慣例

- 伺服器用 CommonJS（`require`），用戶端用 ESM，不要混用。
- 遊戲規則放在 `gameEngine.js` 並維持純函式（不碰 ws、不改傳入的物件），方便日後補測試。
- 互動邏輯寫成 hook（`usePitching` / `useBatting`），元件只負責畫面；3D 物件放 `scene/`，HTML 疊加層放 `components/`。
- 範圍以 `docs/pm/2025-08-19-prd.md` 為準：帳號、配對、觀戰、AI 對手、行動裝置最佳化都不在 MVP 內。
