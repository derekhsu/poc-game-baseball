# AGENTS.md

純瀏覽器的 1v1 棒球投打對戰 PoC：一人當投手、一人當打者，以房間代碼配對，房主可以開放觀戰，透過 WebSocket 即時同步，3D 畫面用 React Three Fiber 呈現。

文件與程式註解以繁體中文為主，請沿用。

## 專案結構

三個各自獨立的 npm 專案，根目錄沒有 `package.json`，也沒有 workspace 設定。

```
server/                 遊戲伺服器（CommonJS）；除了 index.js 與 swingLogFile.js，都與 cloudflare/ 共用
  index.js              本機的 Node.js 伺服器：把 ws 套件接到 gameServer.js、處理 SIGTERM
  gameServer.js         組成一個遊戲伺服器（連線、訊息、心跳、揮棒紀錄），不碰網路
  connections.js        每條連線的管理：心跳、人數與訊息頻率上限、壞掉的輸入、關閉的原因
  config.js             所有上限與間隔的預設值，可用環境變數覆寫
  nickname.js           純函式：暱稱的整理（cleanName；與聊天共用 cleanText）；連線的身分（帳號編號、名字、是否登入）只在這裡設定
  rateLimit.js、limitedLog.js  訊息頻率限制；限量的錯誤紀錄
  swingRecord.js        純函式：把一球整理成一筆匿名的揮棒紀錄
  swingLogFile.js       把揮棒紀錄附加到檔案（只有 Node.js 伺服器使用）
  messageHandler.js     訊息分派（handleMessage）、換局與結束判定、再來一局、斷線處理
  room.js               房間的建立與加入、玩家離開（保留或刪除房間），broadcast（含觀戰者）與 sendTo
  spectators.js         觀戰的開關、進出、快照與人數通知
  publicRooms.js        公開房間的開關、首頁列表的內容與推送
  matchQueue.js         比賽名額與排隊
  roomLimits.js         等對手太久與比賽沒有進展的房間，預告後關閉
  chat.js               比賽中的文字聊天：身分、頻率限制與轉送（不儲存）
  dailyUsage.js         每日請求用量的估算與兩段保護
  safeSend.js           送出訊息；失敗時不丟例外，改為要求關閉那條連線
  gameEngine.js         純函式：initialCount（初始計數）、isValidPitch（投球檢查）、resolveAtBat（判定）、applyResult（計數）、determineWinner（勝負）
  battedBall.js         純函式：擊球方向、仰角、初速，落點與守備判定
  test/                 node:test 測試（*.test.js）；helpers/ 為測試輔助程式
cloudflare/             線上版的轉接層與部署設定（ESM），wrangler 只裝在這裡
  src/index.js          Worker 與 Durable Object：把 Cloudflare 的 WebSocket 接到 gameServer.js
  src/swingLogDb.js     揮棒紀錄寫進 SQLite 與匯出
  src/usageDb.js        每日用量存在 SQLite，只有一列
  src/address.js        純函式：網路位址 → 同一來源的計數鍵
  src/auth.js           純函式：登入設定、簽章的 cookie、ID token 的檢查、刪除帳號用的代碼
  src/authRoutes.js     /auth/login、/auth/callback、/auth/logout、/auth/delete
  src/accountsDb.js     帳號與戰績的資料表、寫入上限
  wrangler.jsonc        Cloudflare 的設定
  pages/                自己的網域使用的 Pages 網站：同一份網頁，/ws 轉給上面的 Worker
  scripts/              部署前檢查動畫檔與設定檔
  test/                 單元測試與本機模擬環境的端對端測試；helpers/ 有 wrangler 啟動程式與假的 Google
client/                 Vite + React 19（ESM）
  src/connection.js     與伺服器的連線：斷網偵測、中斷通知與自動重試（不碰 DOM 與 store）
  src/serverUrl.js      純函式：伺服器的 WebSocket 位址
  src/modelLoader.js    下載檔案的進度、停滯逾時與重試（不碰 DOM 與 three.js）
  src/socket.js         分享連結自動加入、離開頁面時關閉連線，伺服器訊息 → store
  src/resultHold.js     判定後的停留（球飛行與大字）與訊息排隊（不碰 DOM 與 WebSocket）
  src/titleNotice.js    房主的分頁在背景時有人加入，改分頁標題提醒
  src/nickname.js       暱稱的整理（伺服器的副本）、存在瀏覽器與送出的時機（不碰 DOM 與 WebSocket）
  src/greeting.js       每次連上時送出訊息的順序
  src/account.js        純函式：第一則心跳的帳號、登入失敗的網址記號、登入連結
  src/profile.js        個人頁面資料的送出、逾時與整理（不碰 DOM 與 WebSocket）
  src/rematch.js        打完後「再來一局」的送出、等回覆與停止等待（不碰 DOM 與 WebSocket）
  src/watching.js       觀戰端的流程：進場、快照、斷線後回來與結束（不碰 DOM 與 WebSocket）
  src/store/            zustand 全域狀態（useGameStore）
  src/store/scoreSelectors.js  純函式：席位 → 「你 / 對手」的分數與勝負
  src/components/       Lobby / Loading（等雙方載入）/ Game / GameOver / ScoreBoard / ResultBanner / ConnectionStatus
                        公開房間：PublicControl（房主的開關）/ PublicRoomList（首頁的列表）
                        觀戰：SpectatingControl（房主的開關）/ SpectatorCount（玩家看到的人數）/ Watch / SpectatorBar
  src/components/Invite.jsx、NicknameField.jsx  邀請連結的暱稱小畫面；首頁與它共用的暱稱欄位
  src/components/HowToPlay.jsx  首頁的「怎麼玩」：按下才載入 YouTube 播放器的彈出視窗
  src/components/AccountCorner.jsx、ProfilePage.jsx、VerifiedBadge.jsx  右上角的登入按鈕、個人頁面、藍色勾勾
  src/components/useClickGuard.js  畫面剛出現時，危險按鈕先不能按
  src/components/Chat.jsx  比賽、觀戰與結果畫面的聊天
  src/chat.js           純函式：聊天的文字整理、可不可以送、顯示哪幾則、稱呼、按鍵屬於誰
  src/store/useChatStore.js  對話、草稿與隱藏開關（刻意不在 useGameStore）
  src/components/profileText.js 純函式：勝率、日期、勝敗與對手的顯示文字
  src/components/playerNames.js 純函式：暱稱 → 「對手」與隊伍的稱呼
  src/components/watchText.js   純函式：觀戰頁面的狀態與結束原因 → 中文說明
  src/components/roomRows.js    純函式：公開房間列表的各列，游標在列表內時維持順序
  src/components/rematchView.js 純函式：結果畫面的「再來一局」可不可以按與說明
  src/components/waitedText.js  純函式：等了多久 → 中文說明
  src/components/QueueSlot.jsx  首頁「建立房間」的位置：按鈕、排隊順位、輪到後的「開始」
  src/components/queueText.js 純函式：排隊順位、倒數、關閉預告與每日上限的說明
  src/components/ClosingNotice.jsx  房間即將被關閉的預告（等待、載入與比賽畫面共用）
  src/components/errorText.js   純函式：錯誤代碼 → 中文說明
  src/components/resultText.js  純函式：判定結果 → 大字、顏色與揮棒動畫
  src/pitcher/          投手 UI、棒球虛影（AimBall）與 usePitching（自由選落點 → 球種 → 力量條）
  src/pitcher/pitchMenu.js  純函式：八種球的選單、數字鍵與箭頭方向
  src/batter/           打者 UI 與 useBatting（按住蓄力 → 放開揮棒）
  src/batter/swingInput.js  純函式：放開左鍵時算揮棒、試揮、取消或忽略，以及蓄力的起算點
  src/batter/stanceMove.js  純函式：移動站位的按鍵、可以移動的時機與按住時的間隔
  src/batter/useStance.js  打者用鍵盤移動站位，送出 batter:move
  src/scene/            R3F 場景：球場、球、軌跡、角色、兩種攝影機
  src/scene/playerAssets.js 球員模型與動畫，進大廳就開始載入
  src/scene/strikeZone.js   好球帶尺寸與球的落點（好球框、球路、瞄準共用）
  src/scene/pitchPath.js    純函式：球種參數、飛行時間、球的位置（過本壘後減速停住）、自動判定的時限
  src/scene/batHandoff.js   純函式：打出去的球從投來的球當時的位置接續
  src/scene/pitchTiming.js  投球動畫時刻、出手位置，由 startedAt 換算離手後的秒數
  src/scene/swingPose.js    純函式：打者站位、擊球格的量測值、揮棒姿勢的換算、顯示哪一次揮棒
  src/scene/swingRig.js     把姿勢套到骨架上（下蹲、移髖、腳固定的 IK、傾斜、舉手）
  src/scene/homePlate.js    本壘板、打擊區與周圍土地的尺寸
  test/                     純函式的 node:test 測試（*.test.js）
  src/scene/batterView.js   純函式：打者鏡頭參數，畫面座標 → targetX / targetY、打擊框大小
  src/scene/pitcherView.js  純函式：投手鏡頭參數，畫面座標 ↔ 落點、可選範圍、面板版面
  src/scene/hitZone.js      純函式：蓄力換算、打擊框大小與可移動範圍（伺服器門檻的副本）
  src/scene/battedBall.js   純函式：打出去的球的位置、球場與守備員常數（伺服器的副本）
  src/scene/fieldView.js    純函式：跟著球的球場鏡頭、大字位置
  src/scene/baseball.js     三處共用的棒球網格（白球加縫線）
  src/scene/ballSpin.js     純函式：投出去與打出去的球怎麼轉
  src/scene/HitBall.jsx     打出去的球與影子（不可命名為 BattedBall.jsx：macOS 不分大小寫，會和 battedBall.js 衝突）
  src/scene/Outfield.jsx    界外線、全壘打牆、守備員與守備圈；FieldCamera.jsx 為兩端共用的球場鏡頭
  src/scene/playerModel.js  假人依骨頭分區上色、背號、TEAMS 隊伍配色
  src/scene/playerGear.js   帽、頭盔、手套、球棒、手上的球與衣料外殼（three.js 幾何體，掛在骨頭上）
  public/_headers       Cloudflare 靜態檔的快取標頭
  public/privacy.html   隱私權政策（靜態頁）
  public/models/        執行時載入的 Mixamo FBX 動畫（不進版控，取得方式見 README.md）
assets/                 FBX 原始檔（public/models 的來源，未被程式引用，不進版控）
playtest/               實機測試腳本（無頭 Chrome 加真實滑鼠事件，不需安裝套件），用法與量測限制見其中的 README.md
.claude/agents/         Claude Code 的專案 agent：playtester（只測不改）、game-dev（實作，不 commit）
.claude/skills/         swing-data（下載並分析真人揮棒紀錄）、deploy-online（部署線上版，只能由使用者以 /deploy-online 執行）
docs/pm/                PRD、ADR、使用者故事等產品文件
docs/deployment.md      部署到 Cloudflare 的步驟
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

# 線上版（Cloudflare），先在 client/ 與 cloudflare/ 各執行一次 npm install；不需要登入
cd cloudflare && npm run dev    # 本機模擬環境 http://localhost:8293，會先檢查動畫檔並建置網頁
cd cloudflare && npm test       # 以模擬環境執行端對端測試，也會重新建置 client/dist

# 實機測試：先在另一個終端機執行 cloudflare/ 的 npm run dev（其他腳本見 playtest/README.md）
node playtest/match.mjs         # 兩位玩家以真實滑鼠打完一場，約 2 分半
```

- 用自己的網域（Pages）在本機試：`cd cloudflare && npm run dev:pages`，網址 http://localhost:8294。
- 部署步驟見 `docs/deployment.md`。**不可自行登入、部署或建立線上資源**，要由使用者執行，或由使用者以 `/deploy-online` 明確要求。

- 用戶端的伺服器位址來自 `VITE_WS_URL`。`client/.env.development` 只在 `npm run dev` 時生效；`npm run build` 沒有設定時連到同一個網址的 `/ws`（https 用 wss）。
- VS Code 的 `🎮 Baseball 1v1 (Server + Client)` compound 設定可同時啟動兩者。
- **伺服器有自動化測試**（`node:test` + `node:assert/strict`，需要 Node.js `>=22.12.0`）。修改 `server/` 後執行 `cd server && npm run test:coverage`；line / branch / function 的 80% 門檻比對的是報表最後一列「all files」的合計值，不是逐檔比對，個別檔案是否達標要看報表中該檔案那一列。`server/index.js` 只在端對端測試的子行程中執行，子行程以 SIGTERM 正常結束時才會計入覆蓋率。
- **用戶端只有純函式的自動化測試**（`client/test/`）。畫面與互動用 `playtest/` 的腳本驗證；手感與難度仍要真人開兩個瀏覽器視窗對戰，兩個視窗要並排，切到背景的分頁會停止更新畫面。改了按鈕文字、`data-testid`、球的大小或操作步驟時，`playtest/lib.mjs` 要一起改。
- 目前**沒有 lint 指令**（`client/.oxlintrc.json` 存在，但 oxlint 未列入相依套件）。

## 架構重點

**伺服器是唯一的判定來源。** 用戶端只送出輸入，結果一律由伺服器計算後廣播，不要在用戶端自行判定好壞球或安打。

**同一份伺服器程式在兩個環境執行**：本機是 Node.js，線上是 Cloudflare 的 Durable Object。`gameServer.js` 與它引用的檔案不可使用 `node:` 模組或 `ws` 套件專屬的功能，連線只用標準的 `readyState`、`send`、`close`。

房間狀態機（`room.state`）：`waiting → loading → pitcher_turn ⇄ ball_in_flight → game_over`。另有兩條回頭路：加入的一方在第一球前離開時回到 `waiting`；`game_over` 時雙方都按「再來一局」回到 `loading`。伺服器會忽略與當前狀態不符的訊息，也只接受目前投手的 `pitch:throw`，以及目前打者的 `swing:attempt` 與 `pitch:no_swing`。

訊息格式為 `{ type, ...payload }` 的 JSON：

| 方向 | type | 內容 |
|---|---|---|
| C→S | `heartbeat` | —（收到心跳就回覆） |
| C→S | `ping` | —（一段時間沒收到心跳時詢問） |
| C→S | `player:loaded` | —（模型載入完成，每次連上都要送） |
| C→S | `player:set_name` | `name`（不在房間也沒在觀戰時才有效，沒有回覆） |
| C→S | `account:profile` | —（要自己的個人頁面；訪客送出時忽略） |
| S→C | `account:profile` | `since`, `wins`, `losses`, `draws`, `runsFor`, `runsAgainst`, `recent`（`[{ day, score, opponentScore, opponent }]`，已刪除的 `opponent` 為 `null`，沒取暱稱的另有 `unnamed: true`）；只回給本人 |
| C→S | `chat:send` | `text`（見「聊天」） |
| S→C | `chat:message` | `from`（`host` / `guest` / `spectator`）, `name`（沒有為 `null`）, `verified`（登入者才有）, `text`；送出的人另有 `you: true`。先送玩家再送觀戰者；`game_over` 後只送玩家 |
| S→C | `chat:rejected` | `reason`：`too_fast` / `ended`（觀戰者在 `game_over` 送出）；只回給送出的人 |
| C→S | `room:create` | `queue`：`true` 表示沒有名額時排隊；舊版網頁不帶，照舊回 `room_limit` |
| C→S | `room:leave_queue` | —（取消排隊） |
| C→S | `room:join` | `roomId` |
| C→S | `room:set_spectating` | `enabled`（只有房主在 `waiting` 時有效） |
| C→S | `room:set_public` | `enabled`（只有房主在 `waiting` 時有效） |
| C→S | `room:join_public` | `listId`（列表代碼，從首頁的公開房間加入） |
| C→S | `room:rematch` | —（只有玩家在 `game_over` 時有效） |
| C→S | `room:spectate` | `watchId`（進場；斷線後回來或更新快照時可重複送） |
| C→S | `batter:move` | `stance`（-4 到 4 的整數；只接受目前打者在 `pitcher_turn` 時送的，其餘忽略） |
| S→C | `batter:moved` | `stance`；送投手與觀戰者，站位沒變不送 |
| C→S | `pitch:throw` | `pitchType`, `targetX`, `targetY`, `speed` |
| C→S | `swing:attempt` | `timing`, `directionX`, `directionY`, `power` |
| C→S | `pitch:no_swing` | — |
| S→C | `heartbeat` / `pong` | —。每條連線的**第一則**心跳在可以登入的網址多帶 `account`：登入者 `{ name, named, tag }`、訪客 `null`；不能登入時沒有這個欄位。`named` 表示帳號取過或清空過暱稱，`tag` 是刪除帳號時比對的代碼 |
| S→C | `room:created` | `roomId`, `role`, `seat`（固定為 `host`） |
| S→C | `room:error` | `error`（`room_not_found` / `room_full` / `room_limit` / `public_room_gone` / `daily_limit`） |
| S→C | `room:queue` | `ahead`（前面幾組）；輪到連線時另有 `offerSec`（剩餘秒數）。順位改變才送 |
| S→C | `room:queue_left` | `reason`（`left` / `expired` / `daily_limit`） |
| S→C | `room:closing` | `reason`（`waiting` 等對手太久 / `idle` 比賽沒有進展）, `sec`（幾秒後關閉，`null` 表示取消）；只送玩家 |
| S→C | `room:closed` | `reason`（同上）；房間已刪除，回首頁。觀戰者收到 `spectate:ended`（`player_left`） |
| S→C | `room:loading` | `role`, `seat`, `opponentLoaded`, `names`（`{ host, guest }`，沒有暱稱為 `null`；雙方到齊但有人還沒載入完） |
| S→C | `game:ready` | `role`, `seat`, `names`（各自收到自己的席位；雙方都載入完才送，收到就開始） |
| S→C | `room:waiting` | `role`, `seat`；加入的一方在第一球前離開，只送房主，之後接著重送 `room:public` 與 `room:spectating` |
| S→C | `room:rematch` | `you`, `opponent`（各自有沒有按「再來一局」）；只送玩家。兩人都按了而且有名額時不送這則，直接 `game:ready`；要排隊時雙方各收到一則兩欄都是 `true` 的，接著 `room:queue` |
| S→C | `room:public` | `enabled`；只送房主，回應 `room:set_public`，回到等待時也會送 |
| S→C | `room:list` | `waiting`（`[{ listId, name, waitedSec }]`，`name` 是房主的暱稱）, `playing`（`[{ watchId, watching, names }]`）；只送不在房間也沒在觀戰的人，隨時會到；剛連上就會收到，所以用連結進來的人也會先收到一次 |
| S→C | `room:spectating` | `enabled`, `watching`（人數）, `watchId`（只給房主）；只送玩家，沒開放過就不送 |
| S→C | `spectate:state` | `state`, `half`, `count`（`{ strikes, balls, outs }`）, `score`, `winner`, `names`, `stance`；只送觀戰者 |
| S→C | `spectate:error` | `error`（`spectate_not_found` / `spectate_full` / `already_playing`） |
| S→C | `spectate:ended` | `reason`（`closed` / `player_left` / `finished`）；只送觀戰者 |
| S→C | `pitch:incoming`（打者、觀戰者）/ `pitch:confirmed`（投手） | 球路資料與 `stance` / `stance` |
| S→C | `hit:result` | `outcome`（`strike`/`ball`/`foul`/`hit`/`home_run`/`fly_out`/`ground_out`）, `label`, `swung`（有沒有揮棒）, `swing`（有揮棒且內容合法才有：`directionX`, `directionY`，限制過的框中心）, `play`（球飛出去才有：`direction`, `angle`, `speed`, `height`, `spin`, `airSec`, `rollSpeed`, `rollSec`, `sec`, `by`, `path`: `{ d, y, knots }`） |
| S→C | `count:update` | `strikes`, `balls`, `outs`, `score`（`{ host, guest }`） |
| S→C | `inning:switch` | `half`, `score`（`{ host, guest }`） |
| S→C | `game:over` | `winner`（`host` / `guest` / `draw`）, `score`（`{ host, guest }`） |
| S→C | `opponent:disconnected` | `finished`（打完後才離開時為 `true`，其餘沒有這個欄位） |

觀戰者另外會收到 `chat:message`、`hit:result`、`count:update`、`inning:switch` 與 `game:over`，內容與玩家相同（`game_over` 後不再收到 `chat:message`）；不會收到 `game:ready`、`room:loading` 與 `opponent:disconnected`。

帶 `names` 的訊息（`room:loading`、`game:ready`、`spectate:state`、`room:list` 的比賽中各列）在至少一人登入時另有 `verified`（`{ host, guest }`）；`room:list` 等待中的房主登入時有 `verified: true`。缺少時都當作沒有登入。

`score` 一律是以席位為鍵的 `{ host, guest }`，`winner` 是 `host`、`guest` 或 `draw`，都由伺服器決定。

連線由伺服器主動關閉時，原因在關閉代碼（4000 到 4006）與 `reason`，清單是 `connections.js` 的 `CLOSE`，說明文字在 `errorText.js`。

新增或修改訊息時，`server/messageHandler.js` 的 `handleMessage` 與 `client/src/socket.js` 的 `handleServerMessage` 必須同步更新。

用戶端有兩層狀態：`gamePhase`（`lobby`/`waiting`/`loading`/`playing`/`game_over`，觀戰者另有 `watching`，決定 `App.jsx` 顯示哪個畫面）與 `gameState`（`pitcher_turn`/`ball_in_flight`，對應伺服器的房間狀態）。

場景座標：本壘在原點附近，投手丘在 `z = -18.4`，打者站在 `[-1.18, 0, 0.5]`（動畫是右打，所以站在 -x 側）。`targetX` / `targetY` 是好球帶正規化座標，`[-1, 1]` 內為好球。相機預設朝 -z。打者鏡頭架在本壘正後方偏高處 `[0.75, 2.55, 10]`，以長焦（fov 22.5）看向本壘，+x 在畫面右側，畫面看得到自己的打者、完整好球帶與投手；投手鏡頭仿轉播的中外野鏡頭，架在離本壘 120 公尺、偏左外野 5 度處，以極長焦（fov 2.35）看向本壘，投手與打者的大小接近；`near` 60、`far` 200，範圍外的東西不會畫出來。

## 已知問題與注意事項

完整的實機測試結果、重現步驟與截圖見 `docs/qa/2026-12-24-playtest/report.md`（以下以「QA」加編號引用）。卡死問題修復後的回歸結果見同目錄的 `regression-softlock.md`。

- **席位（seat）與角色（role）是兩件事。** 席位是玩家的固定身分：建立房間的是 `host`，加入的是 `guest`，房間存續期間不變。角色是目前的攻守：`pitcher` 或 `batter`，每半局交換（`host` 先投球）。比分與勝負一律以席位為鍵；伺服器用 `room.battingSeat` 記錄目前打擊方的席位，換局時反轉。用戶端把自己的 `seat` 存在 store，透過 `scoreSelectors.js` 換算成「你 / 對手」；收到 `inning:switch` 時只在本地反轉 `role`，不得更動 `seat`。
- **揮棒判定看時機、左右與高低，差太多會揮空。** `timing` 是放開左鍵與球抵達本壘的時間差（1 為剛好，每 0.25 秒為 1）；按住不到 0.15 秒算輕點（`swingInput.js` 的 `TAP_MAX_MS`），改取按下的時間且不蓄力，`directionX` / `directionY` 是打擊框中心。框中心要同時符合兩個條件：離好球帶邊緣 22.5 公分以內（直線距離，角落是圓角；正上下約 1.643），而且左右在打者站位搆得到的 62.5 公分內。超出的拉回邊緣再判定，`gameEngine.js` 的 `limitSwing` 與 `hitZone.js` 的 `clampSwingTarget` 各有一份（測試比對）。投手最遠投到 1.6（±48 公分），站正中間時打得到 ±46 公分（蓄滿 ±40），最邊的球要換站位。球心在打擊框內、時機 125 毫秒內，球會飛出去；球心在框外但再加約一個球的半徑碰得到，是擦棒界外；其餘揮空。按住 0.1 到 0.6 秒由輕點到蓄滿（`power` 0–1），蓄滿時框縮為六成，但初速較快。任一欄缺少或不合法時伺服器判揮空，不可忽略，否則雙方會停在 `ball_in_flight`。（QA S2-3 的修正）
- **打者站位分 9 格**（-4 到 4，每格 21.25 / 4 公分，正數靠近本壘），只能左右移、只有投手投出前可以移。框中心的左右範圍（寬 62.5 公分）跟著站位，常數與限制算法在 `gameEngine.js` 與 `hitZone.js` 各一份（測試比對）。判定只看伺服器記的 `room.stance`，隨 `pitch:incoming` / `pitch:confirmed` 送出，兩端以它為準（沒有這欄的舊伺服器當 0）。換局、換打者（第一球前離開）與再來一局歸零。`batter:moved` 在 `resultHold.js` 要排在 `inning:switch` 之後。按鍵規則在 `batter/stanceMove.js`（用 `e.code`，自己的重複間隔 90 毫秒，不可超過伺服器的訊息頻率上限）。畫面位移由 `getStanceX` 依時間推算，揮棒姿勢從站位算起。站位寫進揮棒紀錄的 `stance`。
- **打中後由路徑決定結果，沒有亂數**（`server/battedBall.js`，規則見 `docs/plans/2026-12-25-batted-ball-design.md`）。揮早往左外野、揮晚往右外野，75 毫秒剛好到界外線；球在框的上半部飛高且後旋多、下半部滾地；蓄力與精準度決定初速。飛行含阻力與後旋升力（真實物理縮成長度 0.625 倍、時間 0.6 倍），只有前後與高低，方向整段不變。沒有公式解，伺服器以 1/240 秒積分一次，落地、彈跳、撞牆、守備與全壘打都從這條路徑判定，不可另外用公式推算。`by` 為 `infield` 表示由整片內野處理的出局。
- **用戶端只照 `play.path` 內插**，不做物理計算。`path` 是每 0.05 秒的距離與高度（公分）加上落地、撞牆與終點的節點，整則訊息不超過 2 KB（有測試）。取樣間隔與球場、守備員在兩端 `battedBall.js` 各有一份，伺服器的擊球高度也依賴好球帶尺寸，都有測試比對。用戶端留著的舊重力與滾動常數只給沒有 `path` 的舊伺服器用。調整參數後用規格第 4 節的方式重跑平衡模擬。
- **每一球恰好回應一次。** 按住左鍵蓄力，放開就揮棒並鎖定框，球棒立刻揮，訊息等球到本壘才送出 `swing:attempt`；球離手前放開是取消，仍可再按。球抵達本壘約 0.3 秒後仍未放開或沒按，`useBatting` 會自動送出 `pitch:no_swing`。按下的時間（`pressedAt`）隨時都會記錄，蓄力一律從按下起算：手還按著就維持蓄力，投球時不歸零，不必重按。沒揮而自動判定後也不清掉，蓄力畫面在大字停留期間照樣維持，下一球直接可用（停留中放開是取消）。要不要蓄力只看 `swingInput.js` 的 `canCharge`。放開左鍵（含忽略的情況）、失去焦點、放開事件遺失與 Control＋點擊才清掉它；後三者不可當成揮棒。同一球的 `swing:attempt` 與 `pitch:no_swing` 合計只能送一次，以 `answeredPitch` 記錄。伺服器沒有逾時判定，用戶端漏送就會讓雙方永遠停在 `ball_in_flight`（QA S1-1、S1-2，已修復）。
- **瞄準以打者鏡頭換算。** 滑鼠事件掛在 `window`，整個畫面都能瞄準、蓄力與揮棒，只收左鍵；游標超出揮得到的範圍時，框停在邊緣，送出的落點與姿勢用同一個限制過的值（`screenToTarget` 已限制）。`batterView.js` 的 `screenToTarget` 由游標視線與球抵達平面的交點求出 `directionX` 與 `directionY`，所以範圍內畫面上對準球就是送出那顆球的 `targetX` 與 `targetY`。鏡頭參數只能改 `BATTER_VIEW`，`BatterCamera.jsx` 與換算共用。算不出有限數字時不揮棒，由自動判定回應。（QA S1-3、S2-2 的修正）
- **打擊框是球會飛出去的範圍，不等於安打。** 當打者時一直顯示並跟著游標（滑鼠還沒動過時在好球帶中央），只有 `activePlay` 時隱藏；揮棒後記的是落點而不是像素，縮放視窗時才會重新換算。 門檻在 `server/gameEngine.js` 與 `client/src/scene/hitZone.js` 各有一份，要一起改，伺服器測試會匯入 `hitZone.js` 比對（所以它不可引用其他檔案，覆蓋率報表也會出現它）。框不能放回 `BattingUI` 的面板裡：面板的 `transform` 會讓定位改以面板為基準。
- **揮棒動畫由 store 的 `batterSwing` 決定**，到下一球開始才清除。打者的畫面在放開時由 `useBatting` 設定（還不知道結果，一律播打擊），收到結果時已有值就不可再改，否則會重播；投手的畫面收到結果才設定：有 `play` 播打擊，`swung` 為真但沒有 `play`（揮空、擦棒）播揮空，沒揮棒不播。`swingStartedAt` 與 `swingAim`（框中心）跟它一起改；打者取自自己的滑鼠，投手與觀戰者取自 `hit:result` 的 `swing`（沒有就用原本姿勢），打者自己的不可被回傳值覆寫。起播點 `SWING_CLIP_START` 在 `pitchTiming.js`，打擊動畫的裁切長度 `HIT_FRAMES` 在 `swingPose.js`，換動畫檔時要重新量。
- **揮棒姿勢跟著打擊框，不看球。** `getSwingPose` 把框中心換成下蹲、移髖、舉手、前後傾與整個人平移，`swingRig.js` 套到骨架上，腳用兩段骨頭的 IK 固定；強度 `getPoseWeight` 由 `startedAt` 與 `getFrameTime` 推算。**換模型、動畫或站位要重新量**：`SWING_CONTACT_POSE`（擊球格的軸心與棒頭）、`HIT_FRAMES`、`SWING_CLIP_START`，以及姿勢的分配常數（`HIP_REACH`、`MAX_DROP`、`BARREL_OUT` / `BARREL_IN` 等）。mixer 算出的值沒變時不會重寫骨頭，所以加上去的調整要在下一次 mixer 之前 `restore`（優先序 -1），套用的 `useFrame` 要宣告在 `useAnimations` 之後。
- **試揮只在打者自己的畫面，不送任何訊息、不碰 `answeredPitch`。** 只有 `pitcher_turn`、沒有 `resultHold` 與 `activePlay` 時可以；投球後球離手前放開仍是取消，按住跨過投球開始仍是正式蓄力。狀態是 `practiceSwing`（含序號），不可共用 `batterSwing`。`getShownSwing` 讓試揮蓋過還沒清掉的上一次正式揮棒，播完不清，否則投球時會自己再揮一次；正式揮棒開始、`inning:switch` 與 `resetMatch` 清掉它。試揮全長要短於 `PITCH_WINDUP_SEC`（有測試）。
- **投手畫面的左右與世界座標相反。** 投手鏡頭朝 +z，世界座標 +x 在畫面左側，所以滑鼠往右 `targetX` 變小。`targetX` 一律是世界座標（+1 為打者畫面右側）。（QA S2-1 的修正）
- **投手自由選落點，也投得出壞球。** 棒球虛影就是球抵達的位置，範圍 ±1.6（框外最多 0.18 與 0.21 公尺），取到 0.01，畫面顯示與送出用同一個值。鏡頭參數只能改 `pitcherView.js` 的 `PITCHER_VIEW`，`PitcherCamera.jsx` 與換算共用。虛影不標示好壞球（使用者決定），也只畫在投手畫面。
- **投手操作有點擊保護。** 大字停留結束後再等 0.25 秒才能選落點，換局時原打者遲到的點擊才不會替自己選好落點；「重選落點」或 Esc 後 0.3 秒內忽略點擊；點球種或重選後進入力量條的 0.25 秒內不能投出，連點兩下才不會直接投出（數字鍵沒有這個限制）；同一段時間也不能按「重選落點」按鈕，Esc 不受限制。
- **地面打擊區的尺寸在 `homePlate.js`。** 打者站位要在左側打擊區內；本壘周圍的圓形土地貼著腳底（`y = -0.012`），打擊區白線畫在它上面（`DIRT.lineY`）。界外線比土面低，壓在土上的部分被蓋住，看起來從土的邊緣開始，所以不會穿過打擊區；不可抬高它，投手鏡頭看得出浮空。
- **投手丘平台要蓋住整個跨步動作**，否則投手的腳會懸空；外形在 `BaseballField.jsx`，換投球動畫時要重新量。
- **打出去的球只有一個時鐘：`activePlay.startedAt`。** `contactSec` 是收到結果後幾秒球才離棒：投手 0.05 秒，打者多半已經揮過，為 0。 鏡頭的切換、球的大小、影子與守備圈都由 `Game.jsx` 的 `isFieldView` 決定，不可各自判斷。球飛行時 `BattingUI` 只能回傳 `null`，不可卸載，否則 `useBatting` 會忘記已回應過這一球。
- **球場鏡頭跟著球轉**（`fieldView.js` 的 `getFieldView`）。位置固定在本壘後方不高處，只改方向，是「路徑＋時間」的純函式（取前後一段時間的平均位置），不可逐格累加；滾地球幾乎不動。位置固定，內野亮起的視差修正才成立。球要全程在畫面內、記分板下方，大字在天空，都有測試。球的半徑 `FIELD_BALL_RADIUS` 改了要同步改 `playtest/lib.mjs`。
- **三顆球是同一個外觀**：手上、投出去與打出去的球都用 `scene/baseball.js` 的 `createBaseball()`（半徑 1 的白球加一條縫線，由呼叫端縮放），幾何體與材質整頁共用，不可釋放。實機腳本以「球體幾何＋半徑」數球，縫線不可改成球體。
- **球的轉動只由球路與時間決定**（`scene/ballSpin.js`），不可逐格累加。顯示轉速每格最多 30 度（真實轉速會亂閃）。投球的轉軸與快慢在 `PITCH_SPINS`，增減球種要一併加（測試比對）；左投要鏡射轉軸。打出去的球第一次落地前依 `play.spin`（舊伺服器沒有就當 1800），之後依移動距離往前滾，球停或撞牆就不轉；滾動一律用球場鏡頭的球半徑換算，切換鏡頭時才不會跳。
- **影子半徑隨離球場鏡頭的距離放大**（`getShadowRadius`），50 公尺外才看得到落點。
- **球場的顏色與範圍有用途。** 內野土與牆用深色，白球才看得清楚；草地不可往本壘後方延伸，否則投手畫面好球帶後的深色背景會變成草地。
- **四壞球讓打擊方得 1 分**並重置球數，大字顯示 `WALK`（`outcome` 仍是 `ball`）；遊戲沒有壘包概念，安打直接算 1 分、全壘打 2 分，分數集中在 `gameEngine.js` 的 `RUNS`。
- **判定後有結果停留**（`resultHold.js`），期間 `inning:switch`、`game:over` 與 `pitch:incoming` 排隊，時間到才依序處理。沒有 `play` 時大字立刻出現並停 1.5 秒，`count:update` 照常立刻處理。有 `play` 時：`contactSec` 後球飛出、0.35 秒切到球場鏡頭、0.05 + `sec` 秒（界外的 `sec` 最多算 1.2，且最早 0.45 秒）出大字，再 1 秒後切回；`count:update` 也排隊，比分才不會先跳。
- **停留狀態只能用 store 的動作改**：沒有 `play` 用 `showResult`；有 `play` 先 `startPlay`（設定 `activePlay` 與 `resultHold`），球落地才由 `revealResult` 設定大字；`clearResult` 一次清掉三者。球飛行時 `gameState` 仍是 `ball_in_flight`，讀它的新程式要同時看 `activePlay`，否則會同時出現兩顆球。斷線、新的一場、連線中斷與從上一頁還原都要呼叫 `cancelResultHold`，新增離開比賽的途徑時也一樣。
- **伺服器忽略不合法的投球**（`isValidPitch`：八種球、落點 ±1.6、力道 0–1），房間留在 `pitcher_turn`，但送出的投手畫面會停在「等待判定」；正常操作送不出不合法的值，由 `client/test/pitchMenu.test.js` 比對，這個測試會匯入 `server/gameEngine.js`。
- **伺服器只把球路送給打者與觀戰者**（`pitch:incoming`），不送投手。投手端在 `usePitching.confirmPitch` 自行把這一球寫進 `incomingPitch`，才看得到球飛出去。
- **一球只有一個時鐘：`incomingPitch.startedAt`。** `socket.js` 在 `ball_in_flight` 之前寫入（打者在 `pitch:incoming`，投手在 `pitch:confirmed`），球、軌跡、手上的球、投球動畫與自動判定都由它推算。畫面更新一律用 `pitchTiming.js` 的 `getFrameTime` 取同一格的時間，不可各自呼叫 `performance.now()`，也不可呼叫 `clock.getElapsedTime()`，否則出手瞬間可能出現兩顆球或沒有球。打者以物件辨識每一球，`incomingPitch` 設定後到判定前不可換成新物件，否則同一球會回應兩次。
- **球在開始 0.9 秒後才離手。** 投球動畫從第 1.2 秒播起、第 2.1 秒出手，之前球在手上（`Character.jsx`），之後才由 `Ball.jsx` 顯示。待機時不顯示手上的球（右手垂在腿邊，球會陷進大腿）。這些數值與出手位置 `RELEASE_POINT` 集中在 `pitchTiming.js`，換動畫檔時要重新量。
- **好球帶尺寸只定義在 `client/src/scene/strikeZone.js`**（寬 0.6 m、高 0.7 m、離地 0.5 到 1.2 m，位於 `z = 0.1`），好球框、球的終點與瞄準換算都從這裡取值（揮棒範圍上限要用的半寬與半高，在 `hitZone.js` 與 `gameEngine.js` 各多一份，有測試比對）；`targetX` / `targetY` 的 ±1 對應框的邊緣。
- **投來的球在結果回來前不收起。** 過本壘後指數減速（`getCaughtTime`），往捕手方向最多再走 `PASS_THROUGH_M`（0.8 m）就停住，轉動跟著停。只靠狀態收起：打中換成打出去的球，其餘在 `count:update` 清掉 `incomingPitch`；所以讓比賽停在 `ball_in_flight` 的新路徑要清掉它（`resetMatch` 會清），否則球會停在空中。打中時 `batHandoff.js` 以 `activePlay.startedAt` 那一刻投來的球位置為起點，切換球場鏡頭時補完差距。用戶端不可先猜打不打得中。
- **球路只定義在 `client/src/scene/pitchPath.js`。** 球一定抵達 `targetX` / `targetY`。新增或改名球種時，`pitchPath.js`、`pitchMenu.js` 與 `server/gameEngine.js` 的清單要一起改（測試會比對）；落點上限 1.6 也在 `gameEngine.js` 與 `pitcherView.js` 各有一份。
- `Character.jsx` 以 `idle.fbx` 的骨架當模型，其餘 FBX 只取動畫片段；新增動畫時需使用同一套 Mixamo 骨架。`idle.fbx` 是打者的握棒姿勢，投手待機改用 `pitcher.fbx` 開頭的站姿。複製模型必須用 `SkeletonUtils.clone`，`Object3D.clone()` 不會重新綁定骨架，角色會以原始比例停在原點且不會動。
- **隊伍顏色與背號跟著席位，不跟著角色。** `Game.jsx` 由 `role` 與 `seat` 推得投手、打者各是哪個席位，`TEAMS` 定義 `host`（紅 18）與 `guest`（藍 27）；換局時只換顏色，不重建模型。球具位置、分區界線與球棒握點都是依現有假人的綁定姿勢（公分）與三段動畫量出來的，換模型或動畫時要重新量。
- **repo 是公開的，Mixamo 的 FBX 不可提交**（授權不允許散布原始檔），根目錄的 `.gitignore` 已排除 `*.fbx`；轉成其他格式的動畫檔也一樣。提交前確認沒有密碼、金鑰或個人資料。
- `server/node_modules` 已被提交進版控，`server/` 沒有自己的 `.gitignore`；`cloudflare/node_modules` 不進版控，不可把 wrangler 裝進 `server/`。
- **分享連結只自動加入一次。** `socket.js` 在載入頁面時讀取 `?room=`，連線成功後送出一次 `room:join`，並把 `?room=` 從網址移除，所以斷線回到大廳或重新整理都不會再加入。代碼轉大寫只在用戶端做，伺服器是完全比對。（QA S2-4 的修正）
- **玩家離開後沒有重連機制**（觀戰者離開不影響房間）。斷線、建立新房或加入別的房間都算離開（`messageHandler.js` 的 `leaveRoom`）。只有一種情況房間保留：**加入的一方在這一場還沒投出任何一球時離開**（含雙方載入中），房主回到等待畫面（`room:waiting`），代碼、公開與觀戰設定都保留，觀眾收到 `waiting` 的快照。其餘情況房間刪除、舊代碼之後得到 `room_not_found`：比賽中另一方收到 `opponent:disconnected` 並回到大廳；打完後收到的帶 `finished`，另一方留在結果畫面。加入失敗時保留原本的房間；加入自己的房間會得到 `room_full`。（QA S1-5、S2-5 的修正）
- **離開頁面要主動關閉連線。** 瀏覽器可能把頁面放進上一頁快取（bfcache），連線不會自己關閉，所以 `socket.js` 在 `pagehide` 時關閉，從快取還原（`pageshow` 且 `persisted`）時回到大廳並重新連線。
- **斷網靠應用層的心跳偵測。** 伺服器每 10 秒送 `heartbeat`，用戶端收到就回覆；連續兩次沒有回覆，第三次就視為離開（20 到 30 秒）。用戶端約 20 秒沒收到訊息先送 `ping`，30 秒仍沒有回應才算斷線。兩端都只數次數、不比對時間，背景分頁與休眠才不會誤判。協定層的 ping 在 Cloudflare 不能用，瀏覽器也看不到。
- **收到第一則心跳才算連上**，不是 `onopen`：人數已滿時伺服器會先接受再關閉，才能告知原因。
- **不要在比賽或等待對手時用 `alert`。** 它會停住整個頁面，無法回覆心跳，超過 20 秒就可能被當成斷線。
- **雙方的模型都載入完才開始**，由伺服器把關（房間狀態 `loading`，期間的投球一律忽略）。載入狀態跟著連線，不跟著房間，所以每次重新連線都要再送 `player:loaded`；模型本身整個頁面只載入一次。`Character.jsx` 用 `getPlayerModel` 直接取得，不可在載入完成前掛載 `Game`。
- **壞掉的輸入只關閉那條連線**：不合法的訊框、過大的訊息、不是 JSON 物件。新增連線事件時記得 `ws` 的 `error` 一定要監聽，否則整個程序會結束。錯誤紀錄有限量，不可寫入訊息內容或 IP。
- **線上版只能有一個 Durable Object，也不可改用休眠版的 WebSocket**（`ctx.acceptWebSocket`），房間在記憶體裡，休眠後會消失。沒有人連線時要停掉心跳計時器，否則會一直佔用免費額度。更新版本會中斷進行中的比賽。
- **線上可能有兩個網址，遊戲伺服器只有一個。** Pages 網站（`cloudflare/pages/`）只放網頁並轉送 `/ws`，Worker 新增要給網頁使用的路徑時，`pages/functions/` 也要加；`/swings` 不可轉送。Pages 專案不可與 Worker 同名，否則本機模擬時網站會沒有回應。兩邊要一起部署。
- **`_headers` 不可給 `/assets/*` 長期快取。** Pages 找不到檔案時回傳首頁（200），部署後的一兩分鐘內新程式檔可能還沒傳到，瀏覽器會把首頁內容當成程式檔存起來，之後一直打不開。用預設的每次確認，重新整理就會恢復。
- **揮棒紀錄是匿名的**（與帳號資料分開存放）：不可加入 IP、User-Agent、房間代碼。Cloudflare 免費方案每天只能寫 100,000 列，超過會讓整個伺服器當天無法啟動，所以 `SWING_LOG_MAX_ROWS` 是總筆數上限，不可調到接近這個數字。Node.js 伺服器要設定 `SWING_LOG_FILE` 才會寫檔。
- **自己的連線中斷時回到大廳並顯示提示**（store 的 `connectionLost`），等待對手與比賽中都一樣；結束畫面保留結果，但最後一球的大字停留中斷線會直接回大廳。只有連上後意外中斷才算，連不上、主動關閉與舊連線遲到的事件都不算。大廳依 `connectionStatus` 停用按鈕，重試規則在 `connection.js`：有關閉原因（`server_shutdown` 與 `server_error` 除外，含不認得的）照 `REJECT_DELAYS_MS` 重試 `REJECT_RETRIES` 次後停止（`server_error` 只有第一次馬上重連，穩定前再遇到就算拒絕），拒絕次數要連線穩定滿 `STABLE_MS`（5 分鐘）才歸零（網路中斷的次數收到第一則心跳就歸零），`daily_limit` 不重試，網路中斷照 `RETRY_DELAYS_MS`、連續 `LEGACY_TRIES` 次後改 `SLOW_RETRY_MS`。每次重試都會用掉免費額度，被拒絕的分頁一天要少於 432 次（`client/test/retry.test.js`），不可縮短。`send` 在沒連上時會直接丟掉訊息，新增操作時要確定斷線後不會停在等待畫面。
- **觀戰者不是玩家。** 伺服器只記在 `room.spectators` 與連線的 `_watching`，不可設定 `_roomId`、`_role`、`_seat`，否則離線時會刪除房間。用戶端的 `role`、`seat`、`roomId` 一律是 `null`；場上的席位由局數推算（`getPitcherSeat`），換局用 `getNextRole`，不可寫成「不是投手就變成投手」。觀戰代碼與房間代碼不同，只給房主，以及同時公開時的首頁列表；觀戰者不可收到房間代碼。
- **送訊息一律經過 `safeSend`。** 直接呼叫 `ws.send` 丟出的例外會被算在「正在處理的那則訊息」上，踢掉無辜的玩家。`broadcast` 永遠先送玩家，再送觀戰者。
- **公開房間的列表不可洩漏房間代碼，也不可讓人推測私人房間存在。** 加入用 `listId`：每次公開換一組，取消公開或有人加入就清成 `null`。加入失敗一律是 `public_room_gone`，不說明是哪一種。只有 `isPublic` 而且等待對手的，或 `isPublic` 而且開放觀戰、還沒打完的房間會列出。
- **列表由伺服器推送，用戶端不可輪詢**（`publicRooms.js` 的 `createRoomListPusher`）。`gameServer.js` 在連線、離開與每則訊息處理後呼叫 `sync` 比對，所以新增會影響列表的動作時不必另外通知；要列出新的欄位時，比對用的 `key` 也要加。剛到首頁的人立刻收到，其他人集中 `ROOM_LIST_PUSH_MS` 後才送；等待時間變長不算變動，由用戶端以 `receivedAt` 往上加。計時器只在有變動等著送時存在。測試若依序比對收到的訊息，要先把 `room:list` 分開。
- **游標在公開房間列表內時，各列的順序與位置不變**（`roomRows.js`），否則更新的瞬間會按到別間：已不在的房間原地停用，新房間等游標離開才出現。大廳的提示也放在固定高度的區塊，出現時不可推動按鈕與列表。
- **建立或加入房間一律用 `socket.js` 的 `requestRoom`**，按鈕（包含列表的「觀戰」）停用到有回應為止（store 的 `isRequestingRoom`）：錯誤、進入房間或斷線。收到列表不算回應。重複送出會讓人離開剛進去的房間，房間也會跟著刪除。
- **房主的分頁在背景時有人加入，分頁標題改成「對手已加入！」**（`titleNotice.js`），回到前景或房間不在時恢復。由訊息直接觸發，不可改成依賴元件或 `requestAnimationFrame`，背景分頁不會更新畫面。新增離開房間的途徑時，要經過 `returnToLobby` 或呼叫 `clear`。
- **觀戰沒有延遲，前提是不送預覽。** 投手的瞄準、選球種與打者的打擊框都不經過伺服器，不可為了觀戰新增（揮棒位置隨結果送出，不算預覽；試揮不送出。站位是看得見的身體位置，投出前移動就會送給投手與觀戰者）；球抵達前，觀戰畫面不可顯示球種或落點。
- **觀戰的終點畫面都要關閉連線且不自動重試**（無法進入、觀戰關閉、玩家離開、比賽結束），否則會一直佔用連線名額。打完後玩家先離開時（`finished`）只關連線，最後一球的大字與 `game:over` 要播完。意外斷線則自動重連，回到同一場。
- **觀戰中途加入不補播正在飛的球**，快照只有計數，從這一球的結果開始看。分頁離開畫面 10 秒以上，回來時會重新取得快照。
- **有沒有投過球看 `room.hasPitched`**（接受合法的 `pitch:throw` 時設定），不可從球數或比分推測。`createMatchState`（`room.js`）是一場比賽的狀態，建立房間與再來一局共用，新增單場欄位加在這裡。
- **回到等待時訊息順序不可顛倒**：先 `room:waiting`，再 `room:public` 與 `room:spectating`，因為用戶端收到前者時會 `resetMatch`。公開的房間換一組 `listId`，等待時間重新起算（`publicRooms.js` 的 `relist`）。`room:create` 的房間上限只在離開真的會刪房時才扣掉原本那一間。
- **暱稱記在連線上**（`ws._name`，由 `server/nickname.js` 的 `setIdentity` 設定），不複製到房間、不寫進揮棒紀錄與任何紀錄檔。只有不在房間也沒觀戰的連線能改，所以整場不變；訊息裡的 `names` 由 `room.js` 的 `getNames` 依席位即時取得。
- **每次重新連線都要再送暱稱**，而且要在加入房間與觀戰之前（`greeting.js`）。建立或加入房間前由 `requestRoom` 先確定欄位裡的字。打字時不整理、不送出，否則會打斷組字。
- **身分在建立 WebSocket 時決定。** Worker 先移除外來的 `X-BB-*` 內部標頭，驗過 cookie 才加上帳號編號；Durable Object 查得到帳號才算登入。`server/` 只認得帳號編號與暱稱（`gameServer.accept(ws, account)`，`undefined` 不能登入、`null` 訪客），不可出現 Google、cookie 或資料庫。帳號編號、`sub`、授權碼與 cookie 不可進任何訊息、紀錄與錯誤文字。
- **刪除帳號要比對畫面上的帳號。** 表單帶心跳給的 `tag`（`auth.js` 的 `accountTag`，只有 MAC、讀不出帳號編號），`/auth/delete` 與 cookie 的帳號相符才刪；沒登入、缺代碼或不符一律不刪也不動 cookie。舊分頁可能還顯示著另一個帳號。`server/` 只原樣轉送 `tag`。
- **帳號的暱稱分「沒取過」與「清空過」**：資料庫的 `name` 是 NULL 或空字串，空字串只在 `accountsDb.js` 裡，對外都是 `null`。`named` 為真時用戶端以帳號為準（包含空的），否則才沿用瀏覽器裡的名字。
- **危險按鈕剛出現時不能按**（`useClickGuard.js`）：個人頁面的「登出」與準備畫面的「離開房間」和前一個畫面的按鈕位置重疊。
- **帳號要在第一則心跳帶到，用戶端先套用再 `greet`**，否則瀏覽器裡的舊暱稱會蓋掉帳號的。不可另外用一則訊息在心跳之前送。
- **登入只在 `AUTH_ORIGINS` 的網址提供**，`redirect_uri` 取自清單，不可由 `Host` 組成。`GOOGLE_CLIENT_ID`、`GOOGLE_CLIENT_SECRET`、`SESSION_KEY`、`AUTH_ORIGINS` 缺任何一個就不提供。`/ws` 在有登入設定時拒絕外站的 `Origin`；沒帶 `Origin` 的（非瀏覽器）照常連線但不讀 cookie。新增 `/auth/*` 以外給網頁用的路徑時，`pages/functions/` 也要加。
- **`cloudflare/.dev.vars` 是真的密鑰**，不可讀出或複製。`pages dev` 不理會 `--env-file`，所以自動測試與 `playtest/account.mjs` 用 `cloudflare/test/helpers/wrangler.js`：把設定檔複製到暫存資料夾，旁邊放假的 `.dev.vars`。沒有登入後門；假的 Google 靠 `GOOGLE_AUTH_URL`、`GOOGLE_TOKEN_URL`，只在 `AUTH_ORIGINS` 全是 `localhost` 時有效。
- **帳號功能每天最多寫 20,000 列、每個帳號每天改名最多寫 30 次、個人頁面最多讀 200 次、帳號最多 5,000 個**（`accountsDb.js`），資料庫失敗只記錄，不影響比賽。
- **戰績在 `handleInningOver` 判定 `game_over` 時記一次**：兩席都登入而且不是同一個帳號。`server/` 只交出帳號編號、比分與勝負；兩邊在同一個交易內寫入，任一個帳號不在就整場不記。`results` 以場次除以 20 的餘數循環覆寫，順序由總場次推算。不存 `matchId` 與精確時間，否則會和揮棒紀錄對得起來。
- **登入中的暱稱不寫進瀏覽器**（`nickname.js` 的 `commit`），共用的電腦登出後回到原本的；連上時發現不再是登入者（登出後按上一頁、cookie 過期）也要換回瀏覽器裡的。
- **`cleanName` 在 `server/nickname.js` 與 `client/src/nickname.js` 各有一份**（測試比對），以伺服器的結果為準。不合法只當成沒有暱稱，不可關閉連線。不可用 `\p{C}`。
- **暱稱是別人輸入的文字**，只能以文字顯示，不可放進 HTML、網址或紀錄檔。登入者的帳號暱稱存在資料庫，是唯一的例外。顯示的地方要給固定寬度或可收縮並以「…」截斷（記分板、房間列表、結束畫面）。沒有暱稱時維持原本的文字（「對手」「紅隊」「藍隊」）；舊版伺服器沒有 `names`，用 `readNames` 補成 `null`。觀戰一律帶隊伍名稱，兩人同名才分得出來。
- **公開房間列表的比對 key 含比賽中兩人的暱稱**：第一球前對手換人時，`watchId` 與人數可能都和上次相同。
- **邀請小畫面**（`inviteRoomId`）只在沒有暱稱而且沒問過時出現，按「加入比賽」才算問過。`endRoomRequest` 與 `resetMatch` 會清掉它；斷線要回到首頁並顯示說明；從上一頁快取還原時，代碼還沒送出就保留邀請（例如在 Google 的頁面按上一頁）。它的「加入比賽」與準備畫面（`Loading.jsx`）的「離開房間」位置重疊，所以後者進場 1 秒內不能按，否則連點兩下會離開剛進去的房間。
- **再來一局在同一個房間進行**（QA S2-6 的修正）：兩人都送 `room:rematch` 才開始，房主一律先投（`getPitcherSeat` 依賴這一點），每一場換新的 `matchId`。用戶端送出後 5 秒沒有回覆就停止等待（`rematch.js`，舊版伺服器不認得這則訊息）。打完後對手離開時**不可** `cancelResultHold`，最後一球停留中排隊的 `game:over` 要照常播完。
- **已知限制：部署前就開著的舊網頁當房主時，不認得 `room:waiting`**，加入的人在第一球前離開後會停在比賽畫面，重新整理可回首頁（只在部署後的短時間內發生，不為此保留舊路徑）。
- **新的一場從 `resetMatch` 開始。** 斷線或打完後可以不重新整理就再開一場，所以收到 `game:ready` 時由 store 的 `resetMatch` 清掉上一場的狀態；store 新增與單場比賽有關的欄位時，要一併加進 `resetMatch`（QA S1-4，已修復）。
- `client/README.md`、`client/src/index.css`、`client/src/App.css` 與 `client/src/assets/` 都是 Vite 範本留下的檔案，程式沒有引用；實際樣式寫在各元件的 inline style 與 `client/index.html`。
- **聊天只轉送**（`server/chat.js`，規格 `docs/plans/2026-12-31-match-chat-design.md`）。內容不可存在房間或連線上，也不可寫進任何紀錄與錯誤文字；身分與名字只取自連線。只在 `pitcher_turn`、`ball_in_flight`、`game_over` 接受（打完後玩家的話只送兩位玩家；觀戰者送的回 `ended`，不扣額度），不更新 `progressAt`。超過頻率只回 `chat:rejected`，不可關閉連線；額度跟著連線與身分，建立後不重設。用戶端送出前先截成 60 個字，太長的訊息會超過單則上限而被關線。文字整理是 `cleanText`，暱稱與聊天共用，兩端各一份（測試比對）。
- **對話是「單場狀態放進 `resetMatch`」的例外**：`useChatStore` 不在 `useGameStore` 裡，再來一局要保留。改由 `socket.js` 的 `clearChat`（離開或進入新房間、`room:waiting`、對手離開、斷線、上一頁還原）與 `watching.js` 清空；新增離開比賽的途徑時要一起呼叫。草稿與展開狀態也在 store，元件重新掛載（打完、換畫面）不會丟。`chat:message` 不可加進 `resultHold.js` 的排隊清單。
- **遊戲的 window 監聽要先讓聊天**：鍵盤用 `isTypingTarget(e.target)`、按下滑鼠用 `isChatTarget(e.target)` 排除；放開鍵與放開滑鼠一律照收，否則會卡在按住。新增遊戲按鍵或滑鼠操作時要照做。組字中的 Enter 與 Esc（`isComposing` 或 `keyCode === 229`）不處理。滑鼠點過的按鈕留著焦點時 Enter 仍開啟聊天，只有 Tab 移過去的照原本行為；不可改用 `:focus-visible` 判斷，按下鍵盤後它會改變。
- **聊天的位置跟著鏡頭**：打者鏡頭放右側、投手鏡頭放左側。寬度與位置在 `chat.js` 的 `CHAT_PLACES`，以 `50vw` 減視窗高度的比例換算：打者鏡頭收到 `batterView.js` 的 `PITCHER_REACH_RIGHT`（整個投球動作中左手最遠處，測試比對，換投球動畫要重新量），結果畫面放在說明那一行下面、收到按鈕左緣。玩家與觀戰者的訊息各自最多留 50 則（`trimMessages`）。換邊只改樣式，不可重新掛載（焦點與組字會中斷）。整塊不攔滑鼠，只有「💬」與展開的面板可以點，而且出現或換邊後要等滑鼠移動才能點，游標下剛好出現時那一下照常投打。球場鏡頭時收起的訊息淡到 0.2。
- **名額是推算的，不另外計數**（`matchQueue.js`）：`state !== 'game_over'` 的房間數加上已輪到、還沒按「開始」的連線，上限 `MAX_ROOMS`。分配只在 `gameServer.js` 的 `update`（每則訊息、連線加入與離開、心跳之後）做，不在各個釋出名額的地方通知，也不另設計時器。加入別人的房間永遠不必排隊。
- **換房不必排隊的條件是原本的房間占著名額而且離開就刪除**；需要排隊而人在房間或觀戰中時回 `room_limit`、保持原狀。隊伍裡只有首頁的連線與雙方都按了「再來一局」的房間。`room:leave_queue` 只對連線有效。
- **輪到後的逾時只在心跳收回**，而且多等 `OFFER_GRACE_MS`，不可比畫面的倒數早。收回前送來的 `room:create` 一律算數；用戶端倒數到 0 只等 `room:queue_left`，不自己離隊。
- **排隊中不可讓網頁離開**，否則失去順位（列表的「觀戰」改開新分頁）。用戶端的 `queue` 在 `resetMatch`、斷線與進入房間時清掉；新增離開首頁的途徑時要考慮。
- **每日用量保護**（`dailyUsage.js`）：連線數 × 2 + 訊息數 ÷ 20，以 UTC 換日，被拒絕的連線也算。80% 不開新比賽並清空隊伍，90% 關閉沒在比賽的連線並拒絕新連線；打完的連線等 `RESULT_DISPLAY_MS`（要比 `resultHold.js` 最長的停留久）。用量每 5 分鐘與最後一人離開時存 1 列。
- **`daily_limit` 不可自動重試**（`connection.js`），每次重試都會用掉剩下的額度。觀戰頁面停在終點畫面。
- **占用太久的房間由 `roomLimits.js` 關閉**，只在 `syncQueue` 裡檢查，不設計時器；一次只關一間，空出的名額分給排隊的人後再看其他房間。預告之後多等 `CLOSE_GRACE_MS` 才關。
- **比賽有沒有進展看 `room.progressAt`**，只在進入房間與有人載入完成（`startWhenLoaded`）、接受投球、判定一球時更新。新增讓比賽前進的動作要更新它；心跳、移動站位與被忽略的訊息不可更新。
- **等對手的時間是 `createdAt`**（公開列表的等待時間與關閉期限共用），只有對手離開時重新起算。原房主換房（`room:create`）要沿用 `createdAt` 與已發出的 `closing`。
- **同一位址的上限只認不透明的鍵**：Worker 移除外來的 `X-BB-Address` 後由 `CF-Connecting-IP` 產生（`cloudflare/src/address.js`），`server/` 只拿來計數。位址與鍵只在記憶體，不可寫進資料庫、紀錄、訊息與錯誤文字。`npm run dev` 與自己啟動 wrangler 的測試，全部連線來自同一個位址，要調高 `MAX_CONNECTIONS_PER_ADDRESS`。

## 慣例

- `server/` 用 CommonJS（`require`），`client/` 與 `cloudflare/` 用 ESM，不要混用。
- 遊戲規則放在 `gameEngine.js` 並維持純函式（不碰 ws、不改傳入的物件）；修改時同步更新 `server/test/gameEngine.test.js`。
- 互動邏輯寫成 hook（`usePitching` / `useBatting`），元件只負責畫面；3D 物件放 `scene/`，HTML 疊加層放 `components/`。
- 專案 agent 可以由主對話指派，也可以自己開一個分頁：`claude --agent playtester --effort medium`（`game-dev` 相同）。開成分頁時要加 `--effort`，個人設定中該模型的 effort 會蓋過 agent 檔案裡的值。
- 以 Conductor track 進行的工作依 `conductor/workflow.md` 執行（先寫測試、逐項任務 commit）；變更技術棧前先更新 `conductor/tech-stack.md`。
- commit 標題用 Conventional Commits 的英文 type，說明用繁體中文，例如 `fix(client): 判定結束後重設投球面板`。
- 範圍以 `docs/pm/2025-08-19-prd.md` 第 3 節為準：強制登入、自動配對、AI 對手、行動裝置最佳化都不做。觀戰與比賽中的文字聊天是後來加入的（大廳聊天、私訊與紀錄不做）；公開房間列表與玩家身分（暱稱、選用的登入、戰績與排行榜、打擊分析）同意在 MVP 之後分階段加入。玩家身分的規格在 `docs/plans/2026-12-28-player-identity-design.md` 與 `2026-12-29-google-login-design.md`，目前做到暱稱、Google 登入與戰績，排行榜與打擊分析還沒做。
