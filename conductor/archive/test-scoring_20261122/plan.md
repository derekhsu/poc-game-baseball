# Implementation Plan：測試基礎建設＋修正比分錯誤

- Track ID：`test-scoring_20261122`
- Spec：[./spec.md](./spec.md)

## 概述

共四個 Phase，依序執行，不可調換：

| Phase | 目標 | 是否改變對外行為 |
|---|---|---|
| 1 | 建立 `node:test` 測試基礎建設，固定 `gameEngine.js` 的現有行為 | 否 |
| 2 | 把訊息處理邏輯抽成可測試的模組，固定現有行為（含錯誤的比分） | 否 |
| 3 | 伺服器改以席位（`host` / `guest`）計分，更新通訊協定 | 是 |
| 4 | 用戶端改以席位顯示比分與勝負，同步文件 | 是 |

Phase 3 完成後、Phase 4 完成前，用戶端畫面上的比分會是空白，兩個 Phase 請連續完成。

## 執行規則

每個 task 依 `conductor/workflow.md` 的 Standard Task Workflow 執行（標記 `[~]`、提交、git notes、記錄 SHA）。本 track 另有以下規則：

1. **TDD 循環拆成兩個 task。** 標題以「測試：」開頭的 task 只寫測試，並確認新寫的測試失敗；緊接的「實作：」task 讓它們通過。「測試：」task 提交時，只允許該 task 新增或改寫的測試失敗；「實作：」task 完成時，`cd server && npm test` 必須全數通過。
2. **特性測試沒有 Red 階段。** 標題以「特性測試：」開頭的 task 寫完就應該通過。替代的確認方式：暫時改壞被測程式碼的一處（例如把 `<=` 改成 `<`），確認對應的測試失敗，再還原。還原後才提交。
3. **逐檔 `git add`。** 工作目錄有與本 track 無關的未提交變更（`client/src/components/Game.jsx`、`client/package.json`、`client/package-lock.json`、`docs/pm/2025-08-19-prd.md`、`assets/`、`client/public/models/`、`.DS_Store`）。只加入每個 task 列出的檔案，不得使用 `git add -A` 或 `git add .`。
4. **不新增 npm 套件。** 需要新增套件時停止並回報。
5. **測試指令。** Phase 1 完成後一律使用 `cd server && npm test` 與 `cd server && npm run test:coverage`。
6. **測試檔位置。** 測試放在 `server/test/<模組名>.test.js`，輔助程式放在 `server/test/helpers/`，使用 `node:test` 的 `describe` / `it` 與 `node:assert/strict`。

---

## Phase 1：測試基礎建設與 gameEngine 特性測試 [checkpoint: d196846]

目標：`server/` 有可執行的測試與覆蓋率指令，`gameEngine.js` 的現有行為被測試固定。本 Phase 不修改 `server/gameEngine.js`、`server/room.js`、`server/index.js`。

- [x] Task: 驗證 Node.js 版本與測試旗標
    - 執行 `node --version`，確認不低於 22.12.0。
    - 執行 `node --help | grep test-coverage`，確認有 `--test-coverage-lines`、`--test-coverage-branches`、`--test-coverage-functions`、`--test-coverage-exclude`。
    - 任一項不成立時停止，回報實際版本，等使用者決定（見 spec 3.1 的退路）。
    - 把實際版本記錄在本 task 下方。本 task 不修改檔案，不需要提交。
    - **驗證結果（2026-11-22）：** `node --version` 為 `v26.13.1`，不低於 22.12.0。`node --help | grep test-coverage` 列出 `--experimental-test-coverage`、`--test-coverage-lines`、`--test-coverage-branches`、`--test-coverage-functions`、`--test-coverage-exclude`，四個必要旗標皆存在（另有 `--test-coverage-include`、`--test-coverage-include-all`，本 track 未使用）。旗標的實際行為（排除樣式、門檻、測試 glob）在後續 task 以實際執行確認。
- [x] Task: 文件：在 `conductor/tech-stack.md` 記錄測試工具選型 [dd12280]
    - 檔案：`conductor/tech-stack.md`
    - 更新「測試與品質工具」表：測試框架為 `node:test` + `node:assert/strict`，覆蓋率工具為 `--experimental-test-coverage`，門檻 80%。
    - 更新「伺服器」表：Node.js 版本需求為 `>=22.12.0`，並說明原因（nanoid 6 為純 ESM，以 `require` 載入）。
    - 加上日期註記（2026-11-22）。此 task 必須先於下一個 task 完成（workflow Guiding Principle 2）。
- [x] Task: 設定 `server/package.json` 的測試 script 與 `engines` [d41201d]
    - 檔案：`server/package.json`、`server/test/gameEngine.test.js`（新增）
    - 先確認現況：`cd server && npm test` 以非 0 結束（佔位指令）。
    - 新增 `server/test/gameEngine.test.js`，只放一個測試：`initialCount()` 回傳 `{ strikes: 0, balls: 0, outs: 0, score: { pitcher: 0, batter: 0 } }`。
    - `scripts.test` 改為 `node --test "test/**/*.test.js"`。
    - 新增 `scripts["test:coverage"]`：`node --test --experimental-test-coverage --test-coverage-lines=80 --test-coverage-branches=80 --test-coverage-functions=80 --test-coverage-exclude="test/**" "test/**/*.test.js"`。
    - 新增 `"engines": { "node": ">=22.12.0" }`。
    - 確認 `cd server && npm test` 以 0 結束，且沒有執行到 `node_modules` 內的測試檔。
- [x] Task: 特性測試：`initialCount` 與 `resolveAtBat` [946d717]
    - 檔案：`server/test/gameEngine.test.js`
    - `initialCount`：每次呼叫回傳新的物件，修改回傳值不影響下一次呼叫的結果。
    - `resolveAtBat` 未揮棒（`swing` 為 `null`）：好球帶中央為 `strike` / `STRIKE!`；`targetX` 為 `1` 與 `-1`、`targetY` 為 `1` 與 `-1` 時為 `strike`；`targetX` 為 `1.01` 或 `targetY` 為 `-1.01` 時為 `ball` / `BALL`。
    - `resolveAtBat` 揮棒：`timing: 1.0` 且 `directionX` 等於 `targetX` 為 `hit` / `HIT!`；`timing: 1.0` 且方向偏差 `0.5` 為 `foul` / `FOUL`；`timing: 1.4` 且方向正確為 `foul`；`timing: 1.6` 為 `strike`；`timing: 0.4` 為 `strike`；對好球帶外的球（`targetX: 1.5`）以 `timing: 1.6` 揮棒為 `strike`。
    - 門檻附近的數值請避開浮點誤差，用 `0.39` / `0.41`、`1.29` / `1.31`，不要用剛好等於門檻的值。
    - 依執行規則 2 做改壞確認。
- [x] Task: 特性測試：`applyResult` [a3ba6d5]
    - 檔案：`server/test/gameEngine.test.js`
    - 壞球：0→1、2→3 且 `event` 為 `null`；第四個壞球 `event` 為 `walk`，`balls` 與 `strikes` 歸零，`outs` 與 `score` 不變。
    - 好球：0→1 且 `event` 為 `null`；第三個好球 `event` 為 `out`，`strikes` 與 `balls` 歸零，`outs` 加 1；`outs` 為 2 時的第三個好球 `event` 為 `inning_over` 且 `outs` 為 3。
    - 安打：`score.batter` 加 1，`score.pitcher` 不變，`balls` 與 `strikes` 歸零，`outs` 不變，`event` 為 `hit`。
    - 界外：`strikes` 為 0 或 1 時加 1；為 2 時不變；`event` 皆為 `null`。
    - 未知的 `outcome`（例如 `'bunt'`）：計數不變，`event` 為 `null`。
    - 不可變性：以深度凍結的 `count` 呼叫各種 `outcome` 不會丟出例外；回傳的 `count` 與 `count.score` 不是輸入的同一個物件。
    - 依執行規則 2 做改壞確認。
- [x] Task: 驗證覆蓋率門檻，並在 `conductor/workflow.md` 寫入實際指令 [c0f0c09]
    - 檔案：`conductor/workflow.md`
    - 執行 `cd server && npm run test:coverage`，確認印出各檔案的 line / branch / function 百分比，`gameEngine.js` 三項皆不低於 80%，行程以 0 結束。
    - 確認門檻有效：暫時把 `--test-coverage-lines` 改為 `101`，確認行程以非 0 結束，再還原。
    - 確認報表不含 `server/test/` 與 `node_modules` 的檔案。
    - 更新「Project-Specific Settings」的 Project Notes：移除「測試框架尚未建立」那一條；新增伺服器測試指令 `cd server && npm test`、覆蓋率指令 `cd server && npm run test:coverage`、Node.js 版本需求、`server/index.js` 不計入覆蓋率的說明，以及 `client/` 目前沒有自動化測試、以 `cd client && npm run build` 加手動對戰驗證。
    - **實測紀錄與偏差（2026-11-22，Node.js v26.13.1）：**
        - `npm run test:coverage`：58 個測試通過，`gameEngine.js` line / branch / function 皆 100.00%，以 0 結束；報表只有 `gameEngine.js`。
        - 門檻 `101` 的確認方式無效：行程以 1 結束，但原因是旗標範圍檢查（`ERR_OUT_OF_RANGE`，只接受 0 到 100），測試根本沒有執行。改以 `--test-name-pattern="initialCount"` 只跑部分測試確認：line 21.43%、function 33.33%，印出 `does not meet threshold of 80%` 並以 1 結束。
        - 門檻比對的是「all files」合計值，不是逐檔。spec NFR-1 要求三個模組各自不低於 80%，`npm run test:coverage` 無法單獨強制這一點，Phase 2 須逐列檢查報表。
        - 不加 `--test-coverage-exclude="test/**"` 時，報表同樣不含 `test/*.test.js`；該旗標保留不動。
        - 執行覆蓋率時沒有印出 ExperimentalWarning（spec 3.1 預期會有）。
- [x] Task: Conductor - User Manual Verification 'Phase 1：測試基礎建設與 gameEngine 特性測試' (Protocol in workflow.md)

---

## Phase 2：讓訊息處理邏輯可測試（不改變行為） [checkpoint: edd9c9a]

目標：`handleMessage`、`handleInningOver`、`handleDisconnect` 可以被測試直接呼叫，現有行為（包含錯誤的比分）被測試固定。本 Phase 結束時，伺服器對外行為與 Phase 開始前完全相同。

- [x] Task: 特性測試：端對端走完一場比賽（抽出邏輯前的安全網） [7e5c60a]
    - 檔案：`server/test/helpers/e2e.js`（新增）、`server/test/server.e2e.test.js`（新增）
    - `helpers/e2e.js`：用 `node:net` 取得空閒連接埠；用 `node:child_process` 以 `PORT=<連接埠>` 啟動 `node index.js`，等標準輸出出現 `WebSocket server running` 才繼續；提供建立 `ws` 用戶端並依序收集訊息的函式；提供關閉用戶端與子行程的函式。
    - 測試情境（一場完整比賽）：host 送 `room:create`，guest 送 `room:join`；上半局 guest 打 1 支安打（`pitch:throw` 的 `targetX: 0`、`targetY: 0`，接著 `swing:attempt` 的 `timing: 1.0`、`directionX: 0`），再以 9 次「好球帶內投球 + `pitch:no_swing`」結束上半局；下半局 host 打 2 支安打，再以 9 次未揮棒好球結束。
    - 斷言：`room:created` 的 `role` 為 `pitcher`；雙方 `game:ready` 的 `role`；上半局結束時雙方都收到 `inning:switch` 且 `half` 為 `bottom`；雙方收到的 `game:over` 為 `winner: 'batter'`、`score: { pitcher: 0, batter: 3 }`。
    - 在 `game:over` 的斷言上方加註解：這是已知錯誤的現況，Phase 3 會改寫。
    - `after` 鉤子必須關閉所有用戶端並結束子行程，測試不得留下殘存行程。
- [x] Task: 重構：把訊息處理邏輯抽到 `server/messageHandler.js` [c196847]
    - 檔案：`server/messageHandler.js`（新增）、`server/index.js`
    - 把 `handleMessage`、`handleInningOver`、`handleDisconnect` 原封不動搬到 `server/messageHandler.js` 並 export。只搬移，不改寫任何邏輯。
    - `server/index.js` 只保留：讀取 `PORT`、建立 `WebSocketServer`、啟動訊息、`connection` / `message` / `close` 的接線與 JSON 解析的 `try/catch`。
    - 確認 `server/test/server.e2e.test.js` 不經修改就通過。
    - 確認 `node -e "require('./messageHandler')"` 在 `server/` 下執行後立即結束、不佔用連接埠。
- [x] Task: 特性測試：`room.js` [9c69c62]
    - 檔案：`server/test/helpers/fakeWs.js`（新增）、`server/test/room.test.js`（新增）
    - `helpers/fakeWs.js`：建立假的連線物件，有 `readyState`（預設 `1`）、`send(raw)`（把 `JSON.parse(raw)` 存進 `sent` 陣列），以及取出最後一則或某個 `type` 的訊息的輔助函式。
    - `createRoom`：房間代碼為 6 個字元且全為大寫；`state` 為 `waiting`；`half` 為 `top`；`pitcher` 是傳入的連線、`batter` 為 `null`；連線的 `_roomId` 與 `_role` 被設定。
    - `joinRoom`：不存在的代碼回傳 `{ error: 'room_not_found' }`；已有打者時回傳 `{ error: 'room_full' }`；成功時設定 `batter`、`_role`、`_roomId`，`state` 變為 `pitcher_turn`。
    - `getRoom` / `getRoomByWs`：找得到與找不到的情況。
    - `removePlayer`：移除投手或打者後對應欄位為 `null` 並回傳房間；連線不屬於任何房間時回傳 `null`。
    - `broadcast` / `sendTo`：訊息為 `{ type, ...payload }`；`readyState` 不是 `1` 的連線不會收到；連線為 `null` 時不丟出例外。
    - 依執行規則 2 做改壞確認。
- [x] Task: 特性測試：`messageHandler.js` 的房間與投球流程 [d9c5653]
    - 檔案：`server/test/messageHandler.test.js`（新增）
    - `room:create`：送出者收到 `room:created`，帶 `roomId` 與 `role: 'pitcher'`。
    - `room:join`：成功時雙方各收到 `game:ready` 與各自的 `role`；代碼不存在時送出者收到 `room:error` / `room_not_found`；房間已滿時收到 `room:error` / `room_full`。
    - `pitch:throw`：房間狀態為 `pitcher_turn` 時，打者收到 `pitch:incoming`（含 `pitchType`、`targetX`、`targetY`、`speed`），投手收到 `pitch:confirmed`，房間狀態變為 `ball_in_flight`；狀態不符或連線不屬於任何房間時沒有任何訊息送出、狀態不變。
    - `swing:attempt` 與 `pitch:no_swing`：狀態為 `ball_in_flight` 時雙方依序收到 `hit:result` 與 `count:update`，房間狀態回到 `pitcher_turn`；狀態不符時被忽略。
    - 未知的 `type` 不丟出例外、不送出訊息。
    - 依執行規則 2 做改壞確認。
- [x] Task: 特性測試：`messageHandler.js` 的換局、結束與斷線 [ef21e53]
    - 檔案：`server/test/messageHandler.test.js`
    - 上半局第三個出局：`half` 變為 `bottom`；`room.pitcher` 與 `room.batter` 交換，兩個連線的 `_role` 跟著更新；`outs`、`strikes`、`balls` 歸零；房間狀態為 `pitcher_turn`；雙方收到 `inning:switch`，帶 `half: 'bottom'` 與 `score`。
    - 下半局第三個出局：房間狀態為 `game_over`；雙方收到 `game:over`。
    - 固定錯誤的現況：上半局 1 支安打、下半局 2 支安打，`game:over` 為 `winner: 'batter'`、`score: { pitcher: 0, batter: 3 }`；全場無安打時 `winner` 為 `draw`。加註解說明這是已知錯誤，Phase 3 會改寫。
    - `handleDisconnect`：一方斷線時另一方收到 `opponent:disconnected`；連線不屬於任何房間時不丟出例外；房間只有一人時斷線不送出訊息。
    - 執行 `cd server && npm run test:coverage`，確認 `gameEngine.js`、`room.js`、`messageHandler.js` 三項覆蓋率皆不低於 80%。
    - 依執行規則 2 做改壞確認。
    - **實測紀錄與發現（2026-11-22，Node.js v26.13.1）：**
        - `npm run test:coverage`：137 個測試通過，以 0 結束。逐列檢查：`gameEngine.js`、`messageHandler.js`、`room.js` 的 line / branch / function 皆為 100.00%。報表不含 `server/index.js`、`server/test/helpers/` 與 `node_modules`，排除樣式不需要調整。
        - `winner: 'pitcher'` 的分支經由訊息流程走不到（`score.pitcher` 永遠是 0），測試以直接呼叫 `handleInningOver` 固定它。
        - 讀程式碼時發現的現有缺陷（本 track 不修，已用測試固定）：上半局有一方斷線後，留下的一方若讓第三個出局成立，`handleInningOver` 交換角色後會對 `null` 設定 `_role` 而丟出 `TypeError`；`half`、計數與角色已被改掉，`inning:switch` 不會送出。在真正的伺服器上，例外會被 `server/index.js` 的 `try/catch` 接住並印成 `Invalid message`。Phase 3 在同一段程式反轉 `battingSeat` 時須留意這個測試。
- [x] Task: 重構：合併 `swing:attempt` 與 `pitch:no_swing` 的重複邏輯 [ee93a3d]
    - 檔案：`server/messageHandler.js`
    - 兩個 `case` 除了 `swing` 的值以外完全相同。抽成同一個檔案內的函式 `resolvePitch(room, swing)`，兩個 `case` 改為呼叫它。Phase 3 的修正因此只需要改一處。
    - 不改變行為：`cd server && npm test` 的所有測試不經修改就通過。
- [x] Task: Conductor - User Manual Verification 'Phase 2：讓訊息處理邏輯可測試（不改變行為）' (Protocol in workflow.md)

---

## Phase 3：伺服器改以席位計分 [checkpoint: f4ac3eb]

目標：比分以 `host` / `guest` 為鍵，`game:over` 的 `winner` 與 `score` 正確，通訊協定依 spec 3.4 更新。本 Phase 的手動驗證只驗伺服器輸出；用戶端畫面在 Phase 4 完成前會顯示空白比分，屬預期。

- [x] Task: 測試：`room.js` 指定席位與打擊方 [44ad2b0]
    - 檔案：`server/test/room.test.js`
    - `createRoom`：傳入的連線 `_seat` 為 `'host'`；`room.battingSeat` 為 `'guest'`。
    - `joinRoom`：加入的連線 `_seat` 為 `'guest'`；加入失敗時不設定 `_seat`。
    - 確認新測試失敗。
    - **實測紀錄（2026-11-22）：** 新增 5 個測試，提交時 4 個失敗（`undefined` 不等於 `'host'` / `'guest'`）。「代碼不存在時不設定 `_seat`」是防護測試，實作前就通過；在下一個 task 以改壞確認。
- [x] Task: 實作：`room.js` 指定席位與打擊方 [eadc71f]
    - 檔案：`server/room.js`
    - `createRoom` 設定 `pitcherWs._seat = 'host'` 與 `room.battingSeat = 'guest'`；`joinRoom` 設定 `batterWs._seat = 'guest'`。
    - 更新 `room` 物件旁的註解，說明 `battingSeat` 的意義。
    - 這是純新增，既有測試不應受影響。`cd server && npm test` 全數通過。
- [x] Task: 測試：`room:created` 與 `game:ready` 帶有 `seat` [5eb7787]
    - 檔案：`server/test/messageHandler.test.js`
    - `room:created` 帶 `seat: 'host'`。
    - 建立方收到的 `game:ready` 為 `{ role: 'pitcher', seat: 'host' }`；加入方收到的為 `{ role: 'batter', seat: 'guest' }`。
    - 確認新測試失敗。
    - **實測紀錄與偏差（2026-11-22）：**
        - 提交時 5 個測試失敗（4 個單元測試、1 個端對端測試），皆為訊息缺少 `seat` 的斷言失敗。
        - 偏差：本 task 另外修改了 `server/test/server.e2e.test.js`。端對端測試原本以完整的鍵集合斷言 `room:created`、以 `deepEqual` 斷言 `game:ready`，下一個實作 task 一加上 `seat` 就會失敗，與執行規則 1 衝突，所以把 `seat` 的斷言從「測試：`messageHandler.js` 的比分歸屬與勝負判定」提前到這裡；`game:over` 與比分的改寫仍留在該 task。
        - 另外新增兩個測試：`seat` 取自連線的 `_seat`；建立方已斷線的房間仍可加入且不丟出例外（實作讀取 `room.pitcher._seat` 時不可對 `null` 取值）。
- [x] Task: 實作：`room:created` 與 `game:ready` 帶有 `seat` [2ea558b]
    - 檔案：`server/messageHandler.js`
    - `seat` 取自連線的 `_seat`，不寫死字串。
    - `cd server && npm test` 全數通過。
- [x] Task: 測試：`gameEngine.js` 以席位計分與 `determineWinner` [aa6b52f]
    - 檔案：`server/test/gameEngine.test.js`
    - 改寫 `initialCount` 的測試：`score` 為 `{ host: 0, guest: 0 }`。
    - 改寫 `applyResult` 的安打測試：`applyResult(count, 'hit', 'guest')` 只讓 `score.guest` 加 1；`applyResult(count, 'hit', 'host')` 只讓 `score.host` 加 1。
    - 新增：`battingSeat` 為 `undefined`、`'pitcher'` 或 `'batter'` 時丟出 `RangeError`，且輸入的 `count` 不被修改。
    - 其餘 `applyResult` 測試補上第三個參數，預期結果不變；不可變性測試保留。
    - 新增 `determineWinner`：`{ host: 2, guest: 1 }` 為 `'host'`；`{ host: 1, guest: 2 }` 為 `'guest'`；`{ host: 1, guest: 1 }` 與 `{ host: 0, guest: 0 }` 為 `'draw'`。
    - 確認改寫與新增的測試失敗。
    - **實測紀錄與偏差（2026-11-22）：**
        - 提交時 196 個測試中 53 個失敗：`initialCount` 與安打的 `deepEqual` 6 個、缺少 `RangeError` 42 個、`determineWinner is not a function` 5 個。只補上第三個參數的既有測試全數通過。
        - 不合法的 `battingSeat` 除了 plan 列的三個值，另外涵蓋 `null`、`''`、`'HOST'`、`'toString'`、`'__proto__'`，且對 5 種 `outcome` 都驗證（驗證在函式開頭，與 `outcome` 無關）。
        - 偏差：本 task 另外修改了 `server/test/room.test.js` 的一行。該檔有一個既有測試斷言 `room.count.score` 為 `{ pitcher: 0, batter: 0 }`，Phase 3 沒有 task 列出要改它；不改的話合併的實作 task 無法全數通過。只改鍵名。
- [x] Task: 測試：`messageHandler.js` 的比分歸屬與勝負判定 [f7db36f]
    - 檔案：`server/test/messageHandler.test.js`、`server/test/server.e2e.test.js`
    - `count:update` 的 `score` 只有 `host` 與 `guest` 兩個鍵。
    - 上半局的安打只增加 `score.guest`；下半局的安打只增加 `score.host`。
    - 換局時 `room.battingSeat` 由 `'guest'` 變為 `'host'`；兩個連線的 `_seat` 不變；`inning:switch` 的 `score` 與換局前的值相同。
    - 改寫 Phase 2 固定錯誤現況的測試，改為 spec FR-5 的四個情境：guest 1 / host 2 為 `winner: 'host'`、`{ host: 2, guest: 1 }`；guest 2 / host 1 為 `winner: 'guest'`、`{ host: 1, guest: 2 }`；1 / 1 與 0 / 0 為 `'draw'`。
    - 改寫 `server/test/server.e2e.test.js` 的 `game:over` 斷言為 `winner: 'host'`、`score: { host: 2, guest: 1 }`，並斷言 `room:created` 與 `game:ready` 的 `seat`；移除「已知錯誤」的註解。
    - 確認改寫與新增的測試失敗。
    - **實測紀錄與偏差（2026-11-22）：**
        - 提交時 205 個測試中 83 個失敗：本 task 30 個（`messageHandler.test.js` 29 個、端對端 1 個，皆為斷言失敗），加上前一個測試 task 留下的 53 個。
        - 本 task 的 29 個單元測試失敗中，15 個是只改鍵名的既有測試（`countUpdate` 輔助函式與行內的 `score`），14 個是改寫或新增的測試。新增的「非 0 同分為 `draw`」在實作前就通過，屬防護測試。
        - 端對端測試的 `seat` 斷言已在「測試：`room:created` 與 `game:ready` 帶有 `seat`」提前完成，本 task 只改比分與 `game:over`。
        - 斷線後第三個出局丟出 `TypeError` 的測試只改了 `score` 的鍵名，沒有加上 `battingSeat` 的斷言。
- [x] Task: 實作：以席位計分並修正勝負判定 [e7d7e1a]
    - 檔案：`server/gameEngine.js`、`server/messageHandler.js`
    - `gameEngine.js`：`initialCount` 的 `score` 改為 `{ host: 0, guest: 0 }`；`applyResult(count, outcome, battingSeat)` 在函式開頭驗證 `battingSeat`，不合法時丟出 `RangeError`，`hit` 時 `next.score[battingSeat] += 1`；新增並 export `determineWinner(score)`。三個函式補上 JSDoc。
    - `messageHandler.js`：`resolvePitch` 呼叫 `applyResult(room.count, outcome, room.battingSeat)`；`handleInningOver` 換局時在交換角色的同一段程式反轉 `room.battingSeat`；比賽結束時以 `determineWinner(room.count.score)` 取代行內判定。
    - `gameEngine.js` 不得引用 `ws` 或 `room.js`，不得修改傳入的物件。
    - `gameEngine.js` 與 `messageHandler.js` 必須在同一個提交內一起修改：`count.score` 會原樣送上線路，分開提交會讓測試套件在中間狀態失敗。
    - `cd server && npm test` 全數通過；`cd server && npm run test:coverage` 以 0 結束。
    - **實測紀錄（2026-11-22，Node.js v26.13.1）：**
        - `npm test`：205 個測試全數通過，以 0 結束；連續執行 5 次皆通過，每次結束後沒有殘存的 `node index.js` 行程。
        - `npm run test:coverage`：以 0 結束。逐列檢查：`gameEngine.js`、`messageHandler.js`、`room.js` 的 line / branch / function 皆為 100.00%。
        - 以真正的伺服器走一場 guest 1 分、host 2 分的比賽，`game:over` 為 `{"winner":"host","score":{"host":2,"guest":1}}`。
        - `battingSeat` 的反轉放在交換 `room.pitcher` / `room.batter` 之後、設定 `_role` 之前。Phase 2 固定的缺陷（斷線後第三個出局丟出 `TypeError`）行為不變；丟出例外時 `battingSeat` 已是 `'host'`，與已改為 `'bottom'` 的 `half` 一致。固定該缺陷的測試沒有斷言 `battingSeat`。
- [x] Task: Conductor - User Manual Verification 'Phase 3：伺服器改以席位計分' (Protocol in workflow.md)
    - 手動驗證範圍：`cd server && npm run test:coverage` 的輸出，以及端對端測試中 `game:over` 的內容。兩個分頁的對戰驗證留到 Phase 4。

---

## Phase 4：用戶端改以席位顯示比分並同步文件 [checkpoint: ae4c3b9]

目標：兩位玩家在比賽中與結束畫面都看到正確的「你 / 對手」比分與勝負；文件與實作一致。

本 Phase 沒有自動化測試：使用者已於 2026-11-22 同意豁免 workflow 的 TDD 循環與 Phase Completion Protocol 步驟 2.3（見 spec 9.1）。每個 task 的驗證方式是 `cd client && npm run build` 成功；整體行為在 Phase 結尾以兩個分頁手動驗證。

- [x] Task: 實作：store 新增 `seat` 與 `winner`，並新增比分選取函式 [3e274e3]
    - 檔案：`client/src/store/useGameStore.js`、`client/src/store/scoreSelectors.js`（新增）
    - `useGameStore.js`：新增 `seat: null`、`winner: null`、`setSeat`、`setWinner`；`score` 初始值改為 `{ host: 0, guest: 0 }`；更新欄位註解。`setRoom` 的簽章不變。
    - `scoreSelectors.js`：不引用 React 與 zustand 的純函式。`getOpponentSeat(seat)`；`getMyScore(score, seat)`；`getOpponentScore(score, seat)`；`getMatchResult(winner, seat)` 回傳 `'win'`、`'lose'` 或 `'draw'`。`seat` 為 `null` 時分數回傳 `0`。補上 JSDoc。
    - `cd client && npm run build` 成功。
    - **實測紀錄與偏差（2026-11-22）：**
        - `npm run build` 成功，只有既有的 chunk 大於 500 kB 警告。
        - 以版控外的一次性 `node` 腳本實際呼叫四個函式：`getMatchResult` 的席位 × `winner` 全部組合、分數函式對 `host` / `guest` / `null`，結果皆符合預期。
        - plan 沒有規定 `winner` 或 `seat` 無法辨識（`null`、舊協定的 `'batter'` 等）時 `getMatchResult` 的回傳值；實作回傳 `'draw'`，不會誤判為勝或負。
- [x] Task: 實作：`socket.js` 處理 `seat`、新的 `score` 與 `winner` [659cdae]
    - 檔案：`client/src/socket.js`
    - `room:created` 與 `game:ready`：呼叫 `store.setSeat(msg.seat)`。
    - `count:update`：`store.setScore(msg.score)` 維持不變，確認沒有任何地方假設 `score` 的鍵。
    - `inning:switch`：新增 `store.setScore(msg.score)`；本地反轉 `role` 的做法不變，`seat` 不得被修改。
    - `game:over`：呼叫 `store.setWinner(msg.winner)` 與 `store.setScore(msg.score)`，再切換 `gamePhase`。
    - `cd client && npm run build` 成功。
    - **實測紀錄與偏差（2026-11-22）：**
        - `npm run build` 成功。
        - 偏差：`game:ready` 另外呼叫 `store.setScore({ host: 0, guest: 0 })` 與 `store.setWinner(null)`。`opponent:disconnected` 只把 `gamePhase` 設回 `lobby`，store 沒有重置路徑；玩家不重新整理就再開一場時，上一場的比分會留在比分板上，直到第一個 `count:update`。`game:ready` 是進入 `playing` 的唯一入口，所以在這裡用既有的 setter 重置，沒有新增 store 的 action。`seat` 由 `room:created` 與 `game:ready` 覆寫，不需另外重置。
        - 既有問題（未處理）：`count`、`inningHalf`、`gameState`、`incomingPitch` 在新比賽開始時同樣不會重置。
- [x] Task: 實作：`ScoreBoard.jsx` 顯示「你 / 對手」 [c668251]
    - 檔案：`client/src/components/ScoreBoard.jsx`
    - 從 store 取出 `seat`，用 `getMyScore` / `getOpponentScore` 取值。
    - 比分欄位改為「你」與「對手」；原本標為「你」的角色圖示欄位改標為「角色」。
    - 樣式、色碼與版面不變。
    - `cd client && npm run build` 成功。
- [x] Task: 實作：`GameOver.jsx` 依伺服器的 `winner` 顯示勝負 [20ff90c]
    - 檔案：`client/src/components/GameOver.jsx`
    - 勝負文案由 `getMatchResult(winner, seat)` 決定，不再比較分數。
    - 比分列改為「你 {我的分數} — {對手分數} 對手」，移除以 `role` 決定標籤的寫法。
    - 以 Grep 確認 `client/src` 內不再出現 `score.pitcher` 與 `score.batter`。
    - `cd client && npm run build` 成功。
    - **實測紀錄（2026-11-22，Node.js v26.13.1）：**
        - Grep `client/src`：`score.pitcher`、`score.batter` 皆無結果。`npm run build` 成功，只有既有的 chunk 大於 500 kB 警告。
        - 以版控外的一次性腳本在空閒連接埠啟動真正的伺服器，把實際收到的訊息餵給 `socket.js` 內 `handleServerMessage` 的原文（搭配真正的 store 與 `scoreSelectors.js`），連續走三場：
            - 第一場（加入方 2 分、建立方 1 分）：換局後雙方 `seat` 不變、`role` 反轉、「你 / 對手」數值不對調；結束時建立方為 `lose`、「你 1 — 2 對手」，加入方為 `win`、「你 2 — 1 對手」。
            - 第二場（對手斷線後不重新整理再建房，雙方不得分）：`game:ready` 後 `score` 為 0 比 0、`winner` 為 `null`，上一場的值沒有帶進來；結束時雙方皆為 `draw`、「你 0 — 0 對手」。
            - 第三場（上一場的加入方改為建立房間）：`seat` 由 `guest` 被覆寫為 `host`，勝負與比分正確。
        - 各 handler 讀取的 `msg` 欄位都在伺服器實際送出的鍵之內（`room:error` 本次未觸發，欄位 `error` 以 `server/messageHandler.js` 的原始碼確認）。伺服器行程已結束，沒有殘存行程，8080 未被佔用。
        - 這項檢查只涵蓋狀態與選取函式，不含 React 的實際畫面；畫面仍須以兩個分頁手動驗證。
        - 同一項檢查觀察到的既有問題（未處理）：斷線後不重新整理再開一場時，`inningHalf` 仍是上一場的值（比分板顯示 ▼），直到換局才更新。
- [x] Task: 文件：同步 `AGENTS.md` 與 `conductor/product.md` [4958212]
    - 檔案：`AGENTS.md`、`conductor/product.md`
    - `AGENTS.md`「專案結構」：加入 `server/messageHandler.js` 與 `server/test/`，修正 `server/index.js` 的說明，加入 `client/src/store/scoreSelectors.js`。
    - `AGENTS.md`「指令」：加入 `cd server && npm test` 與 `cd server && npm run test:coverage`；改寫「目前沒有測試」那一條，說明伺服器有測試、用戶端仍以建置加手動對戰驗證。
    - `AGENTS.md` 訊息表：依 spec 3.4 更新 `room:created`、`game:ready`、`count:update`、`inning:switch`、`game:over`；說明 `score` 為 `{ host, guest }`、`winner` 為 `host` / `guest` / `draw`；把「`handleMessage` 在 `server/index.js`」改為 `server/messageHandler.js`。
    - `AGENTS.md`「已知問題」：移除「比分以角色為鍵」那一條；新增一段說明席位與角色的差別。
    - `conductor/product.md`「目前狀態」：移除「比分以角色為鍵，換局後勝負判定不正確」；把「沒有任何自動化測試」改為「用戶端沒有自動化測試」。
    - **紀錄與偏差（2026-11-22）：**
        - `AGENTS.md` 先前從未進版控，本 task 的提交加入的是整個檔案。
        - 「席位與角色的差別」放在「已知問題與注意事項」的第一條；訊息表下方另有一句說明 `score` 與 `winner` 的格式。
        - 超出上列條目的內容：`gameEngine.js` 的說明補上 `determineWinner`；「已知問題」新增 Phase 2 發現的缺陷（上半局斷線後第三個出局丟出 `TypeError`）；覆蓋率門檻寫明比對的是「all files」合計值。
        - 未更動：「慣例」一節的「方便日後補測試」字樣。
- [x] Task: Conductor - User Manual Verification 'Phase 4：用戶端改以席位顯示比分並同步文件' (Protocol in workflow.md)
    - 手動驗證至少包含以下兩場，啟動方式為 `cd server && node index.js` 與 `cd client && npm run dev`，開兩個瀏覽器分頁：
    - 第一場：上半局加入方得 2 分、下半局建立方得 1 分。預期換局後雙方比分板的「你 / 對手」數值不對調；結束時加入方看到「你贏了！」與「你 2 — 1 對手」，建立方看到「你輸了」與「你 1 — 2 對手」。
    - 第二場：雙方都不得分。預期雙方都看到「平局」與「你 0 — 0 對手」。
