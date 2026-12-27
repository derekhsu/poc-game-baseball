# AGENTS.md

純瀏覽器的 1v1 棒球投打對戰 PoC：一人當投手、一人當打者，以房間代碼配對，透過 WebSocket 即時同步，3D 畫面用 React Three Fiber 呈現。

文件與程式註解以繁體中文為主，請沿用。

## 專案結構

兩個各自獨立的 npm 專案，根目錄沒有 `package.json`，也沒有 workspace 設定。

```
server/                 Node.js WebSocket 伺服器（CommonJS）
  index.js              啟動 WebSocketServer、事件接線與 JSON 解析（不含遊戲邏輯）
  messageHandler.js     訊息分派（handleMessage）、換局與結束判定、斷線處理
  room.js               房間的建立與加入、玩家離開（刪除房間），broadcast 與 sendTo
  gameEngine.js         純函式：initialCount（初始計數）、isValidPitch（投球檢查）、resolveAtBat（判定）、applyResult（計數）、determineWinner（勝負）
  battedBall.js         純函式：擊球方向、仰角、初速，落點與守備判定
  test/                 node:test 測試（*.test.js）；helpers/ 為測試輔助程式
client/                 Vite + React 19（ESM）
  src/connection.js     與伺服器的連線：中斷通知與自動重試（不碰 DOM 與 store）
  src/socket.js         分享連結自動加入、離開頁面時關閉連線，伺服器訊息 → store
  src/resultHold.js     判定後的停留（球飛行與大字）與訊息排隊（不碰 DOM 與 WebSocket）
  src/store/            zustand 全域狀態（useGameStore）
  src/store/scoreSelectors.js  純函式：席位 → 「你 / 對手」的分數與勝負
  src/components/       Lobby / Game / GameOver / ScoreBoard / ResultBanner
  src/components/resultText.js  純函式：判定結果 → 大字、顏色與揮棒動畫
  src/pitcher/          投手 UI、棒球虛影（AimBall）與 usePitching（自由選落點 → 球種 → 力量條）
  src/pitcher/pitchMenu.js  純函式：八種球的選單、數字鍵與箭頭方向
  src/batter/           打者 UI 與 useBatting（按住蓄力 → 放開揮棒）
  src/batter/swingInput.js  純函式：放開左鍵時算揮棒、取消或忽略，以及蓄力的起算點
  src/scene/            R3F 場景：球場、球、軌跡、角色、兩種攝影機
  src/scene/strikeZone.js   好球帶尺寸與球的落點（好球框、球路、瞄準共用）
  src/scene/pitchPath.js    純函式：球種參數、飛行時間、球的位置、自動判定的時限
  src/scene/pitchTiming.js  投球動畫時刻、出手位置，由 startedAt 換算離手後的秒數
  test/                     純函式的 node:test 測試（*.test.js）
  src/scene/batterView.js   純函式：打者鏡頭參數，畫面座標 → targetX / targetY、打擊框大小
  src/scene/pitcherView.js  純函式：投手鏡頭參數，畫面座標 ↔ 落點、可選範圍、面板版面
  src/scene/hitZone.js      純函式：蓄力換算、打擊框範圍（伺服器門檻的副本）
  src/scene/battedBall.js   純函式：打出去的球的位置、球場與守備員常數（伺服器的副本）
  src/scene/fieldView.js    純函式：球場鏡頭參數、大字要避開球的位置
  src/scene/HitBall.jsx     打出去的球與影子（不可命名為 BattedBall.jsx：macOS 不分大小寫，會和 battedBall.js 衝突）
  src/scene/Outfield.jsx    界外線、全壘打牆、守備員與守備圈；FieldCamera.jsx 為兩端共用的球場鏡頭
  src/scene/playerModel.js  假人依骨頭分區上色、背號、TEAMS 隊伍配色
  src/scene/playerGear.js   帽、頭盔、手套、球棒、手上的球與衣料外殼（three.js 幾何體，掛在骨頭上）
  public/models/        執行時載入的 Mixamo FBX 動畫（不進版控，取得方式見 README.md）
assets/                 FBX 原始檔（public/models 的來源，未被程式引用，不進版控）
docs/pm/                PRD、ADR、使用者故事等產品文件
docs/plans/             實作計畫
docs/qa/                實機測試報告與截圖
conductor/              Conductor 的開發流程文件：workflow.md（流程）、tech-stack.md、product.md、
                        tracks.md（track 總表）、code_styleguides/、archive/（已完成的 track）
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
cd client && npm test           # node:test，只測不依賴 DOM 的純函式
```

- 用戶端的伺服器位址來自 `VITE_WS_URL`。`client/.env.development` 只在 `npm run dev` 時生效；`npm run build` 要另外設定，否則會退回 `ws://localhost:8080`。
- VS Code 的 `🎮 Baseball 1v1 (Server + Client)` compound 設定可同時啟動兩者。
- **伺服器有自動化測試**（`node:test` + `node:assert/strict`，需要 Node.js `>=22.12.0`）。修改 `server/` 後執行 `cd server && npm run test:coverage`；line / branch / function 的 80% 門檻比對的是報表最後一列「all files」的合計值，不是逐檔比對，個別檔案是否達標要看報表中該檔案那一列。`server/index.js` 只在端對端測試的子行程中執行，不計入覆蓋率。
- **用戶端只有純函式的自動化測試**（`client/test/`）。畫面與互動仍要用 `cd client && npm run build` 加上實際開兩個瀏覽器視窗對戰來驗證；兩個視窗要並排，切到背景的分頁會停止更新畫面。
- 目前**沒有 lint 指令**（`client/.oxlintrc.json` 存在，但 oxlint 未列入相依套件）。

## 架構重點

**伺服器是唯一的判定來源。** 用戶端只送出輸入，結果一律由伺服器計算後廣播，不要在用戶端自行判定好壞球或安打。

房間狀態機（`room.state`）：`waiting → pitcher_turn ⇄ ball_in_flight → game_over`。伺服器會忽略與當前狀態不符的訊息，也只接受目前投手的 `pitch:throw`，以及目前打者的 `swing:attempt` 與 `pitch:no_swing`。

訊息格式為 `{ type, ...payload }` 的 JSON：

| 方向 | type | 內容 |
|---|---|---|
| C→S | `room:create` | — |
| C→S | `room:join` | `roomId` |
| C→S | `pitch:throw` | `pitchType`, `targetX`, `targetY`, `speed` |
| C→S | `swing:attempt` | `timing`, `directionX`, `directionY`, `power` |
| C→S | `pitch:no_swing` | — |
| S→C | `room:created` | `roomId`, `role`, `seat`（固定為 `host`） |
| S→C | `room:error` | `error`（`room_not_found` / `room_full`） |
| S→C | `game:ready` | `role`, `seat`（各自收到自己的席位） |
| S→C | `pitch:incoming`（打者）/ `pitch:confirmed`（投手） | 球路資料 / — |
| S→C | `hit:result` | `outcome`（`strike`/`ball`/`foul`/`hit`/`home_run`/`fly_out`/`ground_out`）, `label`, `swung`（有沒有揮棒）, `play`（球飛出去才有：`direction`, `angle`, `speed`, `height`, `airSec`, `rollSpeed`, `rollSec`, `sec`, `by`） |
| S→C | `count:update` | `strikes`, `balls`, `outs`, `score`（`{ host, guest }`） |
| S→C | `inning:switch` | `half`, `score`（`{ host, guest }`） |
| S→C | `game:over` | `winner`（`host` / `guest` / `draw`）, `score`（`{ host, guest }`） |
| S→C | `opponent:disconnected` | — |

`score` 一律是以席位為鍵的 `{ host, guest }`，`winner` 是 `host`、`guest` 或 `draw`，都由伺服器決定。

新增或修改訊息時，`server/messageHandler.js` 的 `handleMessage` 與 `client/src/socket.js` 的 `handleServerMessage` 必須同步更新。

用戶端有兩層狀態：`gamePhase`（`lobby`/`waiting`/`playing`/`game_over`，決定 `App.jsx` 顯示哪個畫面）與 `gameState`（`pitcher_turn`/`ball_in_flight`，對應伺服器的房間狀態）。

場景座標：本壘在原點附近，投手丘在 `z = -18.4`，打者站在 `[-1.18, 0, 0.5]`（動畫是右打，所以站在 -x 側）。`targetX` / `targetY` 是好球帶正規化座標，`[-1, 1]` 內為好球。相機預設朝 -z。打者鏡頭架在本壘正後方偏高處 `[0.75, 2.55, 10]`，以長焦（fov 22.5）看向本壘，+x 在畫面右側，畫面看得到自己的打者、完整好球帶與投手；投手鏡頭仿轉播的中外野鏡頭，架在離本壘 120 公尺、偏左外野 5 度處，以極長焦（fov 2.35）看向本壘，投手與打者的大小接近；`near` 60、`far` 200，範圍外的東西不會畫出來。

## 已知問題與注意事項

完整的實機測試結果、重現步驟與截圖見 `docs/qa/2026-12-24-playtest/report.md`（以下以「QA」加編號引用）。卡死問題修復後的回歸結果見同目錄的 `regression-softlock.md`。

- **席位（seat）與角色（role）是兩件事。** 席位是玩家的固定身分：建立房間的是 `host`，加入的是 `guest`，房間存續期間不變。角色是目前的攻守：`pitcher` 或 `batter`，每半局交換（`host` 先投球）。比分與勝負一律以席位為鍵；伺服器用 `room.battingSeat` 記錄目前打擊方的席位，換局時反轉。用戶端把自己的 `seat` 存在 store，透過 `scoreSelectors.js` 換算成「你 / 對手」；收到 `inning:switch` 時只在本地反轉 `role`，不得更動 `seat`。
- **揮棒判定看時機、左右與高低，差太多會揮空。** `timing` 是放開左鍵與球抵達本壘的時間差（1 為剛好，每 0.25 秒為 1）；按住不到 0.15 秒算輕點（`swingInput.js` 的 `TAP_MAX_MS`），改取按下的時間且不蓄力，`directionX` / `directionY` 是打擊框中心。球心在打擊框內、時機 125 毫秒內，球會飛出去；球心在框外但再加約一個球的半徑碰得到，是擦棒界外；其餘揮空。按住 0.1 到 0.6 秒由輕點到蓄滿（`power` 0–1），蓄滿時框縮為六成，但初速較快。任一欄缺少或不合法時伺服器判揮空，不可忽略，否則雙方會停在 `ball_in_flight`。（QA S2-3 的修正）
- **打中後由落點決定結果，沒有亂數**（`server/battedBall.js`，規則見 `docs/plans/2026-12-25-batted-ball-design.md`）。揮早往左外野、揮晚往右外野，75 毫秒剛好到界外線；球在框的上半部飛高、下半部滾地；蓄力與精準度決定初速。`by` 為 `infield` 表示不在守備圈內、由整片內野處理的出局。兩端都用 `play` 與 `getBattedPosition` 畫球，用戶端不自行判斷結果。
- **球場、守備員、重力與滾動減速在兩端 `battedBall.js` 各有一份**，伺服器的擊球高度也依賴好球帶尺寸，都有測試比對，要一起改。調整參數後用規格第 4 節的方式重跑平衡模擬。
- **每一球恰好回應一次。** 按住左鍵蓄力，放開就揮棒並鎖定框，球棒立刻揮，訊息等球到本壘才送出 `swing:attempt`；球離手前放開是取消，仍可再按。球抵達本壘約 0.3 秒後仍未放開或沒按，`useBatting` 會自動送出 `pitch:no_swing`。按下的時間（`pressedAt`）隨時都會記錄，所以球來之前就能先按住，蓄力從按下與 `startedAt` 較晚者起算；自動判定、失去焦點、放開事件遺失與 Control＋點擊都只清掉它，不可當成揮棒。同一球的 `swing:attempt` 與 `pitch:no_swing` 合計只能送一次，以 `answeredPitch` 記錄。伺服器沒有逾時判定，用戶端漏送就會讓雙方永遠停在 `ball_in_flight`（QA S1-1、S1-2，已修復）。
- **瞄準以打者鏡頭換算。** 滑鼠事件掛在 `window`，整個畫面都能瞄準、蓄力與揮棒，只收左鍵；`batterView.js` 的 `screenToTarget` 由游標視線與球抵達平面的交點求出 `directionX` 與 `directionY`，所以畫面上對準球就是送出那顆球的 `targetX` 與 `targetY`。鏡頭參數只能改 `BATTER_VIEW`，`BatterCamera.jsx` 與換算共用。算不出有限數字時不揮棒，由自動判定回應。（QA S1-3、S2-2 的修正）
- **打擊框是球會飛出去的範圍，不等於安打。** 當打者時一直顯示並跟著游標（滑鼠還沒動過時在好球帶中央），只有 `activePlay` 時隱藏；揮棒後記的是落點而不是像素，縮放視窗時才會重新換算。 門檻在 `server/gameEngine.js` 與 `client/src/scene/hitZone.js` 各有一份，要一起改，伺服器測試會匯入 `hitZone.js` 比對（所以它不可引用其他檔案，覆蓋率報表也會出現它）。框不能放回 `BattingUI` 的面板裡：面板的 `transform` 會讓定位改以面板為基準。
- **揮棒動畫由 store 的 `batterSwing` 決定**，到下一球開始才清除。打者的畫面在放開時由 `useBatting` 設定（還不知道結果，一律播打擊），收到結果時已有值就不可再改，否則會重播；投手的畫面收到結果才設定：有 `play` 播打擊，`swung` 為真但沒有 `play`（揮空、擦棒）播揮空，沒揮棒不播。`swingStartedAt` 與它一起改。起播點 `SWING_CLIP_START` 在 `pitchTiming.js`，打擊動畫的裁切長度 `HIT_FRAMES` 在 `Character.jsx`，換動畫檔時要重新量。
- **投手畫面的左右與世界座標相反。** 投手鏡頭朝 +z，世界座標 +x 在畫面左側，所以滑鼠往右 `targetX` 變小。`targetX` 一律是世界座標（+1 為打者畫面右側）。（QA S2-1 的修正）
- **投手自由選落點，也投得出壞球。** 棒球虛影就是球抵達的位置，範圍 ±1.6（框外最多 0.18 與 0.21 公尺），取到 0.01，畫面顯示與送出用同一個值。鏡頭參數只能改 `pitcherView.js` 的 `PITCHER_VIEW`，`PitcherCamera.jsx` 與換算共用。虛影不標示好壞球（使用者決定），也只畫在投手畫面。
- **投手操作有點擊保護。** 大字停留結束後再等 0.25 秒才能選落點，換局時原打者遲到的點擊才不會替自己選好落點；「重選落點」或 Esc 後 0.3 秒內忽略點擊；點球種或重選後進入力量條的 0.25 秒內不能投出，連點兩下才不會直接投出（數字鍵沒有這個限制）；同一段時間也不能按「重選落點」按鈕，Esc 不受限制。
- **投手丘平台要蓋住整個跨步動作**，否則投手的腳會懸空；外形在 `BaseballField.jsx`，換投球動畫時要重新量。
- **打出去的球只有一個時鐘：`activePlay.startedAt`。** `contactSec` 是收到結果後幾秒球才離棒：投手 0.05 秒，打者多半已經揮過，為 0。 鏡頭、球的大小、影子與守備圈都由 `Game.jsx` 的 `isFieldView` 決定，不可各自判斷。球飛行時 `BattingUI` 只能回傳 `null`，不可卸載，否則 `useBatting` 會忘記已回應過這一球。
- **球場的顏色與範圍有用途。** 內野土與牆用深色，白球才看得清楚；草地不可往本壘後方延伸，否則投手畫面好球帶後的深色背景會變成草地。
- **四壞球讓打擊方得 1 分**並重置球數，大字顯示 `WALK`（`outcome` 仍是 `ball`）；遊戲沒有壘包概念，安打直接算 1 分、全壘打 2 分，分數集中在 `gameEngine.js` 的 `RUNS`。
- **判定後有結果停留**（`resultHold.js`），期間 `inning:switch`、`game:over` 與 `pitch:incoming` 排隊，時間到才依序處理。沒有 `play` 時大字立刻出現並停 1.5 秒，`count:update` 照常立刻處理。有 `play` 時：`contactSec` 後球飛出、0.35 秒切到球場鏡頭、0.05 + `sec` 秒（界外的 `sec` 最多算 1.2，且最早 0.45 秒）出大字，再 1 秒後切回；`count:update` 也排隊，比分才不會先跳。
- **停留狀態只能用 store 的動作改**：沒有 `play` 用 `showResult`；有 `play` 先 `startPlay`（設定 `activePlay` 與 `resultHold`），球落地才由 `revealResult` 設定大字；`clearResult` 一次清掉三者。球飛行時 `gameState` 仍是 `ball_in_flight`，讀它的新程式要同時看 `activePlay`，否則會同時出現兩顆球。斷線、新的一場、連線中斷與從上一頁還原都要呼叫 `cancelResultHold`，新增離開比賽的途徑時也一樣。
- **伺服器忽略不合法的投球**（`isValidPitch`：八種球、落點 ±1.6、力道 0–1），房間留在 `pitcher_turn`，但送出的投手畫面會停在「等待判定」；正常操作送不出不合法的值，由 `client/test/pitchMenu.test.js` 比對，這個測試會匯入 `server/gameEngine.js`。
- **伺服器只把球路送給打者**（`pitch:incoming`）。投手端在 `usePitching.confirmPitch` 自行把這一球寫進 `incomingPitch`，才看得到球飛出去。
- **一球只有一個時鐘：`incomingPitch.startedAt`。** `socket.js` 在 `ball_in_flight` 之前寫入（打者在 `pitch:incoming`，投手在 `pitch:confirmed`），球、軌跡、手上的球、投球動畫與自動判定都由它推算。畫面更新一律用 `pitchTiming.js` 的 `getFrameTime` 取同一格的時間，不可各自呼叫 `performance.now()`，也不可呼叫 `clock.getElapsedTime()`，否則出手瞬間可能出現兩顆球或沒有球。打者以物件辨識每一球，`incomingPitch` 設定後到判定前不可換成新物件，否則同一球會回應兩次。
- **球在開始 0.9 秒後才離手。** 投球動畫從第 1.2 秒播起、第 2.1 秒出手，之前球在手上（`Character.jsx`），之後才由 `Ball.jsx` 顯示。待機時不顯示手上的球（右手垂在腿邊，球會陷進大腿）。這些數值與出手位置 `RELEASE_POINT` 集中在 `pitchTiming.js`，換動畫檔時要重新量。
- **好球帶尺寸只定義在 `client/src/scene/strikeZone.js`**（寬 0.6 m、高 0.7 m、離地 0.5 到 1.2 m，位於 `z = 0.1`），好球框、球的終點與瞄準換算都從這裡取值；`targetX` / `targetY` 的 ±1 對應框的邊緣。
- **球路只定義在 `client/src/scene/pitchPath.js`。** 球一定抵達 `targetX` / `targetY`，過本壘再飛 0.8 m 後隱藏。新增或改名球種時，`pitchPath.js`、`pitchMenu.js` 與 `server/gameEngine.js` 的清單要一起改（測試會比對）；落點上限 1.6 也在 `gameEngine.js` 與 `pitcherView.js` 各有一份。
- `Character.jsx` 以 `idle.fbx` 的骨架當模型，其餘 FBX 只取動畫片段；新增動畫時需使用同一套 Mixamo 骨架。`idle.fbx` 是打者的握棒姿勢，投手待機改用 `pitcher.fbx` 開頭的站姿。複製模型必須用 `SkeletonUtils.clone`，`Object3D.clone()` 不會重新綁定骨架，角色會以原始比例停在原點且不會動。
- **隊伍顏色與背號跟著席位，不跟著角色。** `Game.jsx` 由 `role` 與 `seat` 推得投手、打者各是哪個席位，`TEAMS` 定義 `host`（紅 18）與 `guest`（藍 27）；換局時只換顏色，不重建模型。球具位置、分區界線與球棒握點都是依現有假人的綁定姿勢（公分）與三段動畫量出來的，換模型或動畫時要重新量。
- **repo 是公開的，Mixamo 的 FBX 不可提交**（授權不允許散布原始檔），根目錄的 `.gitignore` 已排除 `*.fbx`；轉成其他格式的動畫檔也一樣。提交前確認沒有密碼、金鑰或個人資料。
- `server/node_modules` 已被提交進版控，`server/` 沒有自己的 `.gitignore`。
- **分享連結只自動加入一次。** `socket.js` 在載入頁面時讀取 `?room=`，連線成功後送出一次 `room:join`，並把 `?room=` 從網址移除，所以斷線回到大廳或重新整理都不會再加入。代碼轉大寫只在用戶端做，伺服器是完全比對。（QA S2-4 的修正）
- **任何一方離開，房間就會刪除，也沒有重連機制。** 斷線、建立新房或加入別的房間都算離開（`messageHandler.js` 的 `leaveRoom`）：另一方收到 `opponent:disconnected` 並回到大廳，舊代碼之後得到 `room_not_found`。加入失敗時保留原本的房間；加入自己的房間會得到 `room_full`。（QA S1-5、S2-5 的修正）
- **離開頁面要主動關閉連線。** 瀏覽器可能把頁面放進上一頁快取（bfcache），連線不會自己關閉，所以 `socket.js` 在 `pagehide` 時關閉，從快取還原（`pageshow` 且 `persisted`）時回到大廳並重新連線。伺服器沒有心跳檢查，斷網等不會送出關閉訊號的情況，雙方都不會知道，仍可能一直等。
- **自己的連線中斷時回到大廳並顯示提示**（store 的 `connectionLost`），等待對手與比賽中都一樣；結束畫面保留結果，但最後一球的大字停留中斷線會直接回大廳。只有連上後意外中斷才算，連不上、主動關閉與舊連線遲到的事件都不算。大廳依 `connectionStatus` 停用按鈕，自動重試間隔在 `connection.js` 的 `RETRY_DELAYS_MS`。`send` 在沒連上時會直接丟掉訊息，新增操作時要確定斷線後不會停在等待畫面。
- **「再來一局」會把對手踢回大廳（QA S2-6，尚未修正）。** 它只是重新整理頁面，等同離開房間，還在看結果的對手會跳出斷線提示。
- **新的一場從 `resetMatch` 開始。** 斷線或打完後可以不重新整理就再開一場，所以收到 `game:ready` 時由 store 的 `resetMatch` 清掉上一場的狀態；store 新增與單場比賽有關的欄位時，要一併加進 `resetMatch`（QA S1-4，已修復）。
- `client/README.md`、`client/src/index.css`、`client/src/App.css` 與 `client/src/assets/` 都是 Vite 範本留下的檔案，程式沒有引用；實際樣式寫在各元件的 inline style 與 `client/index.html`。

## 慣例

- 伺服器用 CommonJS（`require`），用戶端用 ESM，不要混用。
- 遊戲規則放在 `gameEngine.js` 並維持純函式（不碰 ws、不改傳入的物件）；修改時同步更新 `server/test/gameEngine.test.js`。
- 互動邏輯寫成 hook（`usePitching` / `useBatting`），元件只負責畫面；3D 物件放 `scene/`，HTML 疊加層放 `components/`。
- 以 Conductor track 進行的工作依 `conductor/workflow.md` 執行（先寫測試、逐項任務 commit）；變更技術棧前先更新 `conductor/tech-stack.md`。
- commit 標題用 Conventional Commits 的英文 type，說明用繁體中文，例如 `fix(client): 判定結束後重設投球面板`。
- 範圍以 `docs/pm/2025-08-19-prd.md` 為準：帳號、配對、觀戰、AI 對手、行動裝置最佳化都不在 MVP 內。
