# Spec：測試基礎建設＋修正比分錯誤

- Track ID：`test-scoring_20261122`
- 類型：bug（附帶測試基礎建設）
- 建立日期：2026-11-22

## 1. 概述

本 track 做兩件事，順序固定：

1. **替 `server/` 建立測試基礎建設**，並在不改行為的前提下，用特性測試（characterization test）把現有邏輯固定下來。
2. **修正比分錯誤**：比分改以「穩定的玩家身分」為鍵，不再以角色為鍵；伺服器與用戶端的通訊協定同步調整，讓兩位玩家都能正確看到自己與對手的分數與勝負。

先有測試、再改行為。第 2 部分的每一項行為變更都必須先有失敗的測試。

## 2. 背景

### 2.1 現況

- `server/` 沒有任何測試框架，`npm test` 是佔位指令；根目錄沒有 `package.json`。
- `server/index.js` 在模組載入時就建立 `WebSocketServer`，而且沒有任何 export，`handleMessage` / `handleInningOver` / `handleDisconnect` 無法被測試直接呼叫。
- `server/room.js` 與 `server/gameEngine.js` 有 export，可以直接測試。

### 2.2 錯誤的成因

| 位置 | 現況 |
|---|---|
| `server/gameEngine.js` `initialCount` | `score` 是 `{ pitcher: 0, batter: 0 }`，以角色為鍵 |
| `server/gameEngine.js` `applyResult` | `hit` 一律 `score.batter += 1` |
| `server/index.js` `handleInningOver` | 上半局結束時交換 `room.pitcher` / `room.batter`，但 `score` 沒有跟著換 |
| `server/index.js` `handleInningOver` | 以 `score.pitcher` 對 `score.batter` 判定 `winner` |

結果：上下半局的得分全部累加在 `score.batter`，`score.pitcher` 永遠是 0。只要全場有人得分，`winner` 一定是 `'batter'`，也就是下半局的打者（建立房間的那一方）。

實際例子：上半局加入方打 1 分、下半局建立方打 2 分。正確結果應為建立方 2:1 獲勝；現況送出的是 `score: { pitcher: 0, batter: 3 }`、`winner: 'batter'`。若改成上半局 2 分、下半局 1 分，現況仍判建立方獲勝，結果相反。

### 2.3 讀程式碼時另外確認的事實

- 用戶端完全沒有使用 `game:over` 的 `winner` 欄位。`client/src/components/GameOver.jsx` 是用 `role` 加上 `score` 在用戶端自行推算勝負，這違反「伺服器是唯一判定來源」的原則，本 track 一併修正。
- `client/src/components/ScoreBoard.jsx` 以「投手 / 打者」標示比分，換局後同一欄代表的玩家會改變，即使伺服器資料正確，玩家也無法分辨哪一欄是自己的。
- `server/node_modules/nanoid` 是 6.0.1，為純 ESM 套件，`engines` 為 `^22 || ^24 || >=26`。`server/room.js` 以 `require('nanoid')` 載入，代表伺服器實際上已經需要 Node.js 22.12 以上（`require(esm)` 預設啟用的版本）。這一點影響測試框架的選擇，見 3.1。

## 3. 設計決定

### 3.1 測試框架：Node.js 內建 `node:test`

採用 `node:test` 搭配 `node:assert/strict`，覆蓋率使用 `--experimental-test-coverage`。

理由：

- **零新增相依套件。** `server/node_modules` 已被提交進版控，引入 Jest / Vitest / c8 會讓數百個檔案進入版控，也與「載入輕量」的原則不合。
- **可以強制 80% 門檻。** Node.js 22.8.0 起提供 `--test-coverage-lines`、`--test-coverage-branches`、`--test-coverage-functions`，未達門檻時行程以非 0 結束。這已涵蓋 workflow 的「回報」與「強制」兩項需求，不需要另外加 c8。
- **版本條件原本就成立。** 如 2.3 所述，伺服器已經需要 Node.js 22.12 以上，高於門檻旗標所需的 22.8.0。
- 伺服器是 CommonJS，`node:test` 可直接 `require`，不需要轉譯設定。

已知限制：

- `--experimental-test-coverage` 仍是實驗性旗標，執行時會印出 ExperimentalWarning，報表格式可能隨 Node.js 版本變動。
- 覆蓋率只計算測試行程實際載入的檔案。`server/index.js` 抽出邏輯後只剩啟動程式碼，只會在子行程中被端對端測試執行，**不會計入覆蓋率報表**。這是刻意的取捨，須在文件中寫明。

**退路：** 本規格撰寫時無法執行指令確認本機的 Node.js 版本。Phase 1 的第一個 task 必須實際驗證版本與旗標；若本機版本低於 22.8.0 且無法升級，停止實作並回報，由使用者決定要升級 Node.js 或改用 `c8`（`c8 --check-coverage --lines 80 node --test`）。不得自行引入 c8。

指令定案（寫入 `server/package.json`）：

| script | 指令 |
|---|---|
| `test` | `node --test "test/**/*.test.js"` |
| `test:coverage` | `node --test --experimental-test-coverage --test-coverage-lines=80 --test-coverage-branches=80 --test-coverage-functions=80 --test-coverage-exclude="test/**" "test/**/*.test.js"` |

測試檔放在 `server/test/`，檔名為 `<模組名>.test.js`；測試輔助程式放在 `server/test/helpers/`，檔名不含 `.test.`，因此不會被當成測試執行。

### 3.2 比分身分：席位（seat）`host` / `guest`

- `host`：建立房間的玩家。`guest`：加入房間的玩家。
- 席位在建立 / 加入房間時指定，房間存續期間不變。
- 角色（`pitcher` / `batter`）每半局交換；席位不交換。比分一律以席位為鍵。

選擇 `host` / `guest` 而不是隨機產生的玩家 id，理由是房間固定只有兩人、沒有重連與帳號，兩個固定鍵就足夠，測試與除錯時也看得懂。

伺服器端資料模型的變更：

| 位置 | 變更 |
|---|---|
| `ws._seat` | 新增，`'host'` 或 `'guest'`，由 `createRoom` / `joinRoom` 設定 |
| `room.battingSeat` | 新增，目前打擊方的席位。`createRoom` 設為 `'guest'`（建立方先投球），換局時反轉 |
| `room.count.score` | 由 `{ pitcher, batter }` 改為 `{ host, guest }` |
| `room.pitcher` / `room.batter` / `ws._role` | 維持不變，仍表示目前角色 |

`room.battingSeat` 存成明確的資料，而不是從 `room.batter._seat` 推導，是因為玩家斷線後 `room.batter` 可能為 `null`。

### 3.3 `gameEngine.js` 的 API 變更

維持純函式：不引用 `ws`、不修改傳入的物件。

| 函式 | 變更後 |
|---|---|
| `initialCount()` | 回傳 `{ strikes: 0, balls: 0, outs: 0, score: { host: 0, guest: 0 } }` |
| `applyResult(count, outcome, battingSeat)` | 新增第三個參數。`outcome === 'hit'` 時 `score[battingSeat] += 1`。`battingSeat` 不是 `'host'` 或 `'guest'` 時丟出 `RangeError` |
| `determineWinner(score)` | 新增。回傳 `'host'`、`'guest'` 或 `'draw'` |
| `resolveAtBat(pitch, swing)` | 不變 |

勝負判定由 `handleInningOver` 內的行內運算式移到 `determineWinner`，讓規則集中在 `gameEngine.js`。

### 3.4 通訊協定變更

| 方向 | type | 變更前 | 變更後 |
|---|---|---|---|
| S→C | `room:created` | `roomId`, `role` | `roomId`, `role`, **`seat`**（固定為 `'host'`） |
| S→C | `game:ready` | `role` | `role`, **`seat`**（各自收到自己的席位） |
| S→C | `count:update` | `score: { pitcher, batter }` | `score: { host, guest }` |
| S→C | `inning:switch` | `half`, `score: { pitcher, batter }` | `half`, `score: { host, guest }` |
| S→C | `game:over` | `winner: 'pitcher' \| 'batter' \| 'draw'`, `score: { pitcher, batter }` | `winner: 'host' \| 'guest' \| 'draw'`, `score: { host, guest }` |

其餘訊息（`room:join`、`room:error`、`pitch:*`、`swing:attempt`、`hit:result`、`opponent:disconnected`）不變。訊息的發送順序與時機不變。

這是不相容的變更：伺服器與用戶端必須一起更新。本專案沒有已部署的舊版用戶端，不需要相容層。

### 3.5 用戶端顯示

- store 新增 `seat`（`'host' | 'guest' | null`）與 `winner`（`'host' | 'guest' | 'draw' | null`）；`score` 初始值改為 `{ host: 0, guest: 0 }`。
- 自己的分數是 `score[seat]`，對手的分數是另一個席位的值。
- `ScoreBoard.jsx`：比分欄位改標為「你」與「對手」，數值不隨換局對調；原本顯示角色圖示的欄位改標為「角色」。
- `GameOver.jsx`：勝負文案改由伺服器送來的 `winner` 與自己的 `seat` 比較得出，不再比較分數；比分列改為「你 X — Y 對手」。
- 換局時用戶端仍在本地反轉 `role`（現有做法），本 track 不改。

## 4. 功能需求

### FR-1 伺服器測試指令（P0）

`server/` 提供 `npm test` 與 `npm run test:coverage`，並在 `server/package.json` 宣告 `engines.node`。

驗收條件：

- `cd server && npm test` 執行 `server/test/` 下所有 `*.test.js`，全部通過時以 0 結束，有失敗時以非 0 結束。
- `cd server && npm run test:coverage` 印出各檔案的 line / branch / function 覆蓋率；任一項低於 80% 時以非 0 結束。
- `server/package.json` 的 `dependencies` 與 `devDependencies` 沒有新增任何套件。
- `engines.node` 為 `>=22.12.0`。

### FR-2 `gameEngine.js` 特性測試（P0）

在修改行為之前，以測試固定 `initialCount`、`resolveAtBat`、`applyResult` 的現有行為。

驗收條件：

- `resolveAtBat` 涵蓋：未揮棒且在好球帶內為 `strike`（含邊界 `|targetX| === 1`、`|targetY| === 1`）；未揮棒且在好球帶外為 `ball`；揮棒命中為 `hit`；時機尚可但方向偏差為 `foul`；時機偏差過大為 `strike`；對好球帶外的球揮空為 `strike`。
- `applyResult` 涵蓋：壞球累計；第四個壞球回傳 `walk` 並重置球數、不加分；好球累計；第三個好球回傳 `out`；第三個出局回傳 `inning_over` 且 `outs` 為 3；`hit` 加 1 分並重置球數、`outs` 不變；兩好球前的界外加一個好球；兩好球後的界外不變；未知的 `outcome` 不改變計數且 `event` 為 `null`。
- 有測試以凍結的輸入物件驗證 `applyResult` 不修改傳入的 `count` 與 `count.score`。
- 這些測試在未修改 `gameEngine.js` 的情況下通過。

### FR-3 訊息處理邏輯可測試（P0）

把 `handleMessage`、`handleInningOver`、`handleDisconnect` 從 `server/index.js` 抽到 `server/messageHandler.js` 並 export；`server/index.js` 只保留建立 `WebSocketServer` 與事件接線。此步驟不得改變任何對外行為。

驗收條件：

- 抽出之前，先有一支端對端特性測試以子行程啟動 `server/index.js`，用 `ws` 用戶端走完整場比賽，並把現有（含錯誤的）比分與勝負輸出固定下來。
- 抽出前後，該端對端測試不經修改就通過。
- `require('./messageHandler')` 不會開啟任何連接埠。
- `cd server && node index.js` 仍能啟動伺服器，啟動訊息與連接埠行為不變。
- `messageHandler.js` 與 `room.js` 有以假的 `ws` 物件撰寫的單元特性測試，涵蓋：建立房間、加入房間（含 `room_not_found`、`room_full`）、與房間狀態不符的訊息被忽略、投球分送給投打雙方、揮棒與未揮棒的判定與廣播、換局時角色交換與計數重置、比賽結束、斷線通知。

### FR-4 比分以席位為鍵（P0）

依 3.2 與 3.3 修改伺服器。

驗收條件：

- 建立房間的連線 `_seat` 為 `'host'`，加入的連線為 `'guest'`；換局後兩者的 `_seat` 不變。
- 上半局的安打只增加 `score.guest`；下半局的安打只增加 `score.host`。
- 換局時 `room.battingSeat` 由 `'guest'` 變為 `'host'`，`score` 的值原封不動。
- `applyResult` 收到不合法的 `battingSeat` 時丟出 `RangeError`，且不修改輸入。
- `gameEngine.js` 仍然不引用 `ws` 或 `room.js`。

### FR-5 勝負判定正確（P0）

驗收條件（皆以自動化測試驗證）：

| 上半局 guest 得分 | 下半局 host 得分 | `game:over` |
|---|---|---|
| 1 | 2 | `winner: 'host'`, `score: { host: 2, guest: 1 }` |
| 2 | 1 | `winner: 'guest'`, `score: { host: 1, guest: 2 }` |
| 1 | 1 | `winner: 'draw'`, `score: { host: 1, guest: 1 }` |
| 0 | 0 | `winner: 'draw'`, `score: { host: 0, guest: 0 }` |

### FR-6 通訊協定更新（P0）

依 3.4 修改伺服器送出的訊息。

驗收條件：

- `room:created` 帶有 `seat: 'host'`。
- `game:ready` 送給建立方時帶 `seat: 'host'`，送給加入方時帶 `seat: 'guest'`。
- `count:update`、`inning:switch`、`game:over` 的 `score` 只有 `host` 與 `guest` 兩個鍵。
- `AGENTS.md` 的訊息表與實作一致。

### FR-7 用戶端正確顯示比分與勝負（P0）

依 3.5 修改 `client/src/store/useGameStore.js`、`client/src/socket.js`、`client/src/components/ScoreBoard.jsx`、`client/src/components/GameOver.jsx`。

驗收條件：

- 比賽中，兩位玩家的比分板上「你」都是自己的分數、「對手」都是對方的分數；換局後這兩欄的數值不對調。
- 比賽結束畫面：`winner` 等於自己的席位時顯示「你贏了！」，等於對方席位時顯示「你輸了」，`'draw'` 時顯示「平局」。
- 兩位玩家看到的比分互為鏡像（A 看到 2 — 1，B 看到 1 — 2）。
- 用戶端程式碼不再讀取 `score.pitcher` 或 `score.batter`。
- `cd client && npm run build` 成功。

### FR-8 文件同步（P1）

驗收條件：

- `conductor/tech-stack.md` 的「測試與品質工具」記載實際採用的框架、覆蓋率工具與 Node.js 版本需求，並加上日期註記。此更新須在實作測試設定之前完成（workflow 的 Guiding Principle 2）。
- `conductor/workflow.md` 的「Project-Specific Settings」記載實際可執行的測試與覆蓋率指令，並移除「測試框架尚未建立」的說明。
- `AGENTS.md` 更新指令、專案結構、訊息表，並移除「比分以角色為鍵」這項已知問題。
- `conductor/product.md` 的「目前狀態」移除已解決的兩項缺口。

## 5. 非功能需求

- **NFR-1 覆蓋率：** `server/gameEngine.js`、`server/room.js`、`server/messageHandler.js` 的 line、branch、function 覆蓋率皆不低於 80%，由 `npm run test:coverage` 強制。
- **NFR-2 相依套件：** 不新增任何 npm 套件。
- **NFR-3 測試速度與穩定性：** 單元測試不開連接埠、不依賴計時器。端對端測試使用動態取得的空閒連接埠，不佔用 8080，並在結束時關閉子行程。
- **NFR-4 純函式：** `gameEngine.js` 不引用 `ws`，不修改傳入的物件。
- **NFR-5 型別說明：** 專案沒有 TypeScript，新增或變更簽章的 export 函式以 JSDoc 註解說明參數與回傳值。

## 6. 使用者故事

**US-1** 身為玩家，我希望比賽結束時看到的勝負與實際得分一致，這樣比賽結果才有意義。

- Given 我建立房間、朋友加入，上半局朋友打 2 分，下半局我打 1 分
- When 下半局第三個出局數出現
- Then 我看到「你輸了」與「你 1 — 2 對手」，朋友看到「你贏了！」與「你 2 — 1 對手」

**US-2** 身為玩家，我希望比賽進行中能一眼看出自己與對手各得幾分，換局後也不會混淆。

- Given 上半局我是投手，對手已得 1 分
- When 換到下半局，我成為打者
- Then 比分板上「你」仍是 0、「對手」仍是 1

**US-3** 身為開發者，我希望修改伺服器邏輯後能用一個指令確認沒有弄壞既有行為。

- Given 我修改了 `server/` 的程式碼
- When 我執行 `cd server && npm run test:coverage`
- Then 我看到測試結果與覆蓋率，覆蓋率不足 80% 時指令失敗

## 7. 技術考量與風險

- **特性測試沒有 Red 階段。** 特性測試描述的是既有行為，寫完就會通過。替代做法：每組特性測試完成後，暫時改壞對應的程式碼，確認測試會失敗，再還原。
- **測試 task 與實作 task 分開提交。** 依本 track 的格式要求，每個 TDD 循環拆成「寫失敗測試」與「實作」兩個 task。寫測試的 task 提交時，新加入的測試預期為失敗，這與 workflow 的 Quality Gate「All tests pass」字面上衝突。本 track 的規則是：寫測試的 task 只允許「該 task 新增或改寫的測試」失敗；其後的實作 task 完成時，整個測試套件必須全數通過。
- **伺服器修正與用戶端更新之間有一段不一致。** Phase 3 完成後、Phase 4 完成前，伺服器送出 `{ host, guest }`，用戶端仍讀 `score.pitcher` / `score.batter`，畫面上的比分會是空白。Phase 3 的手動驗證只驗伺服器輸出；兩個分頁的完整對戰驗證放在 Phase 4。兩個 Phase 應在同一個分支內連續完成。
- **`server/room.js` 的 `rooms` 是模組層級的 `Map`，沒有清除的 API。** 測試每次都建立新房間，不依賴 `Map` 的內容，本 track 不為了測試新增清除 API。
- **端對端測試的覆蓋率歸屬未確認。** 子行程中執行的 `server/index.js` 是否計入覆蓋率，取決於 Node.js 版本的行為。覆蓋率門檻不得依賴端對端測試，三個模組的覆蓋率必須由單元測試達成。
- **工作目錄有未提交的變更。** 目前 `client/src/components/Game.jsx`、`client/package.json`、`client/package-lock.json`、`docs/pm/2025-08-19-prd.md` 有與本 track 無關的修改，另有未追蹤的 `assets/`、`client/public/models/`、`.DS_Store`。每個 task 提交時必須逐檔 `git add`，不得使用 `git add -A` 或 `git add .`。
- **檔名慣例。** `conductor/code_styleguides/javascript.md` 建議模組檔名用 kebab-case、採用 ES modules 與 Jest。伺服器現有檔案是 camelCase（`gameEngine.js`）與 CommonJS，本 track 沿用現有慣例，新檔命名為 `messageHandler.js`。

## 8. 不在範圍內

- 揮棒時機（`timing` 目前固定為 1.0）
- 投手端的球路飛行動畫
- 四壞球推進跑者或得分
- 斷線重連
- 移除已提交進版控的 `server/node_modules`
- Lint 設定
- 用戶端測試框架（見 9.1）
- 驗證訊息發送者的角色（目前任一方都能送出 `pitch:throw` 或 `swing:attempt`）
- `room:join` 時 `roomId` 的大小寫正規化、房間的回收與清除
- 由伺服器在 `inning:switch` 指定新角色（用戶端維持本地反轉）

## 9. 待確認事項

### 9.1 用戶端變更沒有自動化測試

用戶端的四個檔案可以用 `npm run build` 加上兩個分頁實際對戰來驗證，這也是 `AGENTS.md` 目前記載的驗證方式，因此本 track 不建立用戶端測試框架。

這與 workflow 有兩處衝突，需要使用者同意豁免：

- Phase 4 的 task 不是「失敗測試 → 實作」的循環，而是「實作 → 建置 → 手動驗證」。
- Phase Completion Protocol 的步驟 2.3 要求每個變更過的程式碼檔案都有對應的測試檔；`client/` 的檔案在本 track 不適用。

為了降低風險，席位到「你 / 對手」的對應邏輯集中在一個不依賴 React 的純函式檔 `client/src/store/scoreSelectors.js`。若使用者不同意豁免，最小的替代方案是在 `client/` 也用零相依的 `node --test` 只測這一個檔案，約增加一個 task。

### 9.2 Node.js 版本

本機實際的 Node.js 版本尚未確認，見 3.1 的退路。

### 9.3 比分板標籤語言

`conductor/product-guidelines.md` 寫「比分板的欄位標籤用英文小字大寫」，但現有比分板已混用中文標籤（「局」、「投手」、「打者」、「你」）。本規格沿用中文（「你」、「對手」、「角色」）。若要改成英文（`YOU` / `OPP` / `ROLE`），在 Phase 4 手動驗證時提出即可。
