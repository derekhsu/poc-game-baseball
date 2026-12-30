# 部署：Cloudflare 免費方案

網頁、動畫檔與遊戲伺服器都放在 Cloudflare Workers 的免費方案，玩家只需要一個網址。設定檔是 `cloudflare/wrangler.jsonc`。

- **網頁與動畫檔**由 Cloudflare 直接送出，不計入請求額度。
- **遊戲伺服器**是一個 Durable Object（Cloudflare 上會一直保有記憶體的物件），規則與房間程式和本機的 `server/` 共用。
- **全部房間都在同一個物件的記憶體裡**，不可改成每個房間一個：玩家會找不到彼此，也可能用完免費額度。

> 以下步驟依 2026-12 的 Cloudflare 文件撰寫，並以本機模擬環境驗證過；登入、部署與設定金鑰已實際執行過，回復與下架還沒有。

## 在本機執行線上版

不需要 Cloudflare 帳號。先依 [README.md](../README.md) 放好動畫檔。

```bash
cd client && npm install
cd ../cloudflare && npm install
npm run dev      # http://localhost:8293，會先檢查動畫檔並建置網頁
npm test         # 以同一個模擬環境執行自動測試
```

平常開發仍用 `server/` 與 `client/` 的指令，改網頁會立刻更新；要確認線上版時才需要這個模擬環境。

## 第一次上線

1. 準備一個 Cloudflare 免費帳號（<https://dash.cloudflare.com/sign-up>），不需要信用卡。
2. 確認 `client/public/models/` 有四個動畫檔。它們的授權不允許放進公開的 repo，所以**只能從放有檔案的電腦部署**，不能讓 GitHub Actions 或 Cloudflare 直接從 repo 建置。少了檔案時部署會失敗並列出缺少的檔名。
3. 安裝套件並登入，瀏覽器會開啟授權頁：

   ```bash
   cd client && npm install
   cd ../cloudflare && npm install
   npx wrangler login
   ```

4. 部署。第一次會請你選一個 `workers.dev` 子網域，它會出現在網址裡，不想公開的名字就不要用。

   ```bash
   npm run deploy
   ```

   完成後會顯示網址，例如 `https://baseball-1v1.<你的子網域>.workers.dev`。
5. 用兩個瀏覽器視窗開啟網址，建立房間並投一球確認。
6. 設定匯出揮棒紀錄的金鑰（不設定的話匯出功能是關閉的）。先產生一組，存進密碼管理工具，再依提示貼上：

   ```bash
   openssl rand -hex 32
   npx wrangler secret put EXPORT_KEY
   ```

   金鑰只放在 Cloudflare，不要寫進任何檔案。

## Google 登入（選用）

登入只在 `wrangler.jsonc` 的 `AUTH_ORIGINS` 列出的網址提供（目前是正式網址），cookie 跟著網址走，`workers.dev` 與 `pages.dev` 只有訪客。下面三個值缺任何一個時不提供登入，遊戲照常運作。

1. 在 Google Cloud Console 建立「網頁應用程式」的 OAuth 用戶端（使用者類型 External），授權的重新導向網址加入 `https://<你的網域>/auth/callback`；要在本機測再加 `http://localhost:8293/auth/callback` 與 `http://localhost:8294/auth/callback`。只用到 `openid`。
2. 把 `wrangler.jsonc` 的 `AUTH_ORIGINS` 改成你的網址（逗號分隔，不含結尾斜線）。
3. 設定三個機密，依提示貼上。不要寫進任何檔案：

   ```bash
   cd cloudflare
   npx wrangler secret put GOOGLE_CLIENT_ID
   npx wrangler secret put GOOGLE_CLIENT_SECRET
   openssl rand -hex 32            # 產生 cookie 的簽章金鑰
   npx wrangler secret put SESSION_KEY
   ```

4. 部署時 Worker 與 Pages 要一起更新（`npm run deploy` 與 `npm run deploy:pages`），`/auth/*` 由 `pages/functions/` 轉給 Worker。

更換 `SESSION_KEY` 會讓所有人登出。

本機測試把四個值（`GOOGLE_CLIENT_ID`、`GOOGLE_CLIENT_SECRET`、`SESSION_KEY`、`AUTH_ORIGINS=http://localhost:8293,http://localhost:8294`）寫在 `cloudflare/.dev.vars`（不進版控；不可用 `cloudflare/.env`）。自動測試與 `playtest/account.mjs` 用假的 Google 與自己的假設定，不會讀這個檔案。

## 使用自己的網域（選用）

DNS 留在原本的網域商，只要能新增 CNAME 就可以，例如 `baseball.example.com`。Workers 的自訂網域要求整個網域的 DNS 移到 Cloudflare，但 **Pages 的子網域不用**，所以做法是：

- Pages 專案 `baseball-1v1-site` 放一份相同的網頁，設定在 `cloudflare/pages/`。
- 對戰連線（`/ws`）由它轉給原本的 Worker。`workers.dev` 的網址照常可用，兩個網址的玩家在同一批房間。
- 同樣是免費方案。每條連線會多用 1 次請求額度。

> `--cwd pages` 不可省略：由 AI 代理執行時，wrangler 在上一層會改成部署一個獨立的 Worker，從那裡進來的人碰不到原本網址的玩家。剛建立的前幾分鐘，部分連線可能沒有回應。

先完成「第一次上線」，再依序執行。**第 2 步一定要在第 3 步之前**，否則網址會顯示錯誤。

1. 建立專案並部署。完成後會顯示 `https://<專案>.pages.dev`，先開啟它，確認可以建立房間。

   ```bash
   cd cloudflare
   npx wrangler pages project create baseball-1v1-site --production-branch main --cwd pages
   npm run deploy:pages
   ```

2. 登入 <https://dash.cloudflare.com>，進入 Workers & Pages，選擇 `baseball-1v1-site`，在 **Custom domains** 新增 `baseball.example.com`。畫面會列出要設定的 CNAME。
3. 到網域商（例如 Gandi 的 DNS Records）新增一筆，不要動到其他紀錄：

   | 類型 | 名稱 | 指向 |
   |---|---|---|
   | CNAME | `baseball` | 第 1 步得到的 `<專案>.pages.dev` |

4. 等 Cloudflare 顯示該網域為 Active（憑證會自動申請），再用新網址打一場確認。

同一個名稱不可同時設定網域商的轉址（Web Forwarding）。網域有 CAA 紀錄時，要允許 Cloudflare 使用的憑證機構，否則憑證申請會失敗。

本機測試：`npm run dev:pages`，網址是 `http://localhost:8294`。

## 更新版本

```bash
cd cloudflare && npm run deploy
npm run deploy:pages             # 有使用自己的網域時才需要，兩個都要更新
```

**進行中的比賽會中斷**，玩家會看到「與伺服器的連線已中斷」並回到大廳，之後自動連上新版。揮棒紀錄會保留。更新前就開著的網頁仍是舊程式，請玩家重新整理。

## 回復舊版

程式有版控時，最單純的方式是切到舊的 commit 再部署一次：

```bash
git switch --detach <舊的 commit>
cd cloudflare && npm install && npm run deploy
```

也可以不重新建置，直接換回 Cloudflare 保留的版本：

```bash
cd cloudflare
npx wrangler versions list
npx wrangler rollback <版本代號>
```

兩種方式都會中斷進行中的比賽，揮棒紀錄不受影響。有使用自己的網域時，Pages 的網頁也要換回同一版：切到舊的 commit 執行 `npm run deploy:pages`，或在後台該專案的 Deployments 選擇舊版回復。

## 下載揮棒紀錄

```bash
read -rs EXPORT_KEY   # 貼上金鑰後按 Enter，畫面不會顯示，也不會留在指令紀錄裡
curl -f -H "Authorization: Bearer $EXPORT_KEY" https://<你的網址>/swings -o swings.jsonl
```

每一行是一球：

| 欄位 | 說明 |
|---|---|
| `time` | 判定的時間（UTC） |
| `match` | 這場比賽的隨機編號，與房間代碼無關 |
| `batter` | `host` 或 `guest`，用來區分同一場的兩個人 |
| `pitch`、`speed` | 球種與力道（0 到 1） |
| `targetX`、`targetY` | 落點，±1 為好球帶邊緣 |
| `swung` | 有沒有揮棒 |
| `timingMs` | 早晚的毫秒數，負數為太早 |
| `errorX`、`errorY` | 打擊框中心減落點，單位同落點 |
| `power` | 蓄力（0 到 1） |
| `stance` | 打者的站位，-4 到 4 的整數，0 是正中間，正數靠近本壘（每格約 5.3 公分）。沒有這一欄的舊紀錄當成 0 |
| `outcome`、`inPlay` | 結果，以及球有沒有飛出去 |

沒揮棒時 `timingMs`、`errorX`、`errorY`、`power` 是 `null`。最多記 50,000 球，滿了就不再記錄，比賽不受影響。要繼續記錄，在 `wrangler.jsonc` 既有的 `vars` 裡加上 `"SWING_LOG_MAX_ROWS": "60000"` 之類的項目再部署；**不要超過 70,000**：帳號功能每天最多另外寫 20,000 列，合計要低於下方的寫入額度。

## 用量與上限

免費方案超過額度時只會停止服務，不會收費。額度每天 00:00 UTC（臺灣時間早上 8 點）重算。

| 額度（每天） | 這個遊戲的用量 |
|---|---|
| Durable Object 執行時間 13,000 GB-s | 整天都有人在線上約 11,060；沒有人連線時不計 |
| 請求 100,000 次 | 每條連線 1 次，加上每 20 則訊息算 1 次。一個人整天掛在網站上約 430 次 |
| SQLite 寫入 100,000 列 | 每日用量約 300 列（每 5 分鐘與最後一人離開時各 1 列）；每一球 1 列；建立帳號 2 列、改暱稱 1 列、兩個登入者打完一場 4 列、刪除帳號最多 21 列。超過時整個物件當天無法啟動，所以紀錄筆數要設上限，帳號功能（含戰績）每天最多寫 20,000 列、每個帳號每天改名最多寫 30 次、帳號最多 5,000 個 |
| SQLite 讀取 5,000,000 列 | 主要是個人頁面：滿 20 場讀一次最多 42 列，每個帳號每天最多讀 200 次（8,400 列）。超過時整個物件當天無法啟動 |

額度以帳號計算，同一個帳號有其他 Workers 時會一起用。額度用完後網頁仍打得開，但連不上伺服器，大廳會說明可能是今天的使用量已達上限。

- **查看用量**：登入 <https://dash.cloudflare.com>，進入 Workers & Pages，選擇 `baseball-1v1`，看 Metrics。
- **即時看錯誤**：`cd cloudflare && npx wrangler tail`。內容會包含玩家的 IP，不要存檔或分享。

伺服器自己的上限（人數、房間數、訊息大小與頻率）集中在 `server/config.js`，可在 `wrangler.jsonc` 的 `vars` 用同名的設定覆寫，值要寫成字串。

### 比賽名額與排隊

同時進行的比賽最多 20 場（`MAX_ROOMS`），含等待對手的，打完的不算。沒有名額時建立房間會排隊，輪到後有 30 秒（`QUEUE_OFFER_SEC`）按「開始」。加入別人的房間不必排隊。

一場比賽（不算心跳）約多 60 則訊息，即 3 次請求。整天滿載是理論上的最壞情況：150 條連線約 65,000 次，加上 20 個名額不停輪替（每場約 3 分鐘，一天約 9,600 場）約 28,000 次，合計約 93,000 次（尚未計入換人帶來的新連線，每條 2 次），超過下面第二段的門檻，由每日用量保護擋下。要讓這個估算低於 80,000 次，可把 `MAX_CONNECTIONS` 降到 120。

### 占用名額的限制

| 情況 | 行為 |
|---|---|
| 有人排隊，而某間房間等對手超過 `WAITING_LIMIT_SEC`（300 秒） | 預告 `CLOSING_NOTICE_SEC`（60 秒）後仍有人排隊就關閉，一次只關排隊需要的數量 |
| 比賽超過 `IDLE_LIMIT_SEC`（120 秒）沒有進展（沒有人載入完成、投球或判定） | 最後 `IDLE_NOTICE_SEC`（30 秒）預告，之後結束，不記戰績 |

### 同一位址的上限

同一個網路位址最多 6 條連線（`MAX_CONNECTIONS_PER_ADDRESS`）。位址取自 `CF-Connecting-IP`（IPv6 取前 64 位元），只在連線期間存在記憶體。本機的 Node.js 伺服器不限制；`npm run dev` 調成 150。

- **部署後要確認**：經過 Pages 轉送時，這個標頭是否仍是玩家的位址。若變成同一個值，所有人會被當成同一個來源，第 7 個人起連不上。
- **關閉這項限制**：在 `wrangler.jsonc` 的 `vars` 把它設成與 `MAX_CONNECTIONS` 相同（`"150"`）後重新部署。
- 同一個網路的多人（學校、公司）合計超過 6 條時，後面的人會看到「同一個網路的連線太多」。

### 被拒絕後的重試

伺服器滿員、同一位址太多與不認得的關閉原因：1、2、4 分鐘，之後每 5 分鐘（各加減 20%），重試 10 次後停止，由使用者按「再試一次」；連線穩定滿 5 分鐘，次數才重新起算。每日上限不自動重試。網路中斷、伺服器更新與伺服器錯誤照舊，連續 30 次連不上後改為每 5 分鐘一次。

### 每日用量保護

遊戲伺服器自己估算當天的請求數（建立的連線數 × 2 + 收到的訊息數 ÷ 20），以 `DAILY_REQUEST_LIMIT`（100,000）為額度：

| 到達 | 行為 |
|---|---|
| `DAILY_STOP_PERCENT`（80%） | 不開新比賽（含再來一局），清空隊伍；等待中的房間仍可加入，進行中的打完為止 |
| `DAILY_CLOSE_PERCENT`（90%） | 關閉大廳、等待中與打完的連線，拒絕新連線；只留比賽中的玩家與觀戰者 |

玩家看到「今天的名額已滿」與重新開放的時間，換日後自動恢復。這是估算：同一個帳號的其他 Worker、`/auth/*` 與直接打錯網址的請求都沒算到。第二段期間無法從網頁刪除帳號。

觀戰者與玩家共用同一份用量與連線數：

- 每場最多 10 人（`MAX_SPECTATORS_PER_ROOM`）、全站最多 40 人（`MAX_SPECTATORS`），包含在 150 條連線（`MAX_CONNECTIONS`）內，所以至少留 110 條給玩家與大廳。
- 一人觀戰一小時約用 19 次 Durable Object 請求，幾乎都是心跳回覆；伺服器送出的訊息不計。
- 不建議調高 `MAX_CONNECTIONS`：一條連線開一整天約 433 次請求，150 條約 65,000 次，約 230 條就會用完當天的額度。
- 觀戰結束後，網頁會自己關閉連線；被拒絕的網頁間隔很久才重試、幾次後停止（見下面），都是為了節省額度。

首頁的公開房間列表由伺服器推送（`ROOM_LIST_PUSH_MS`，預設集中 2 秒送一次），送出的訊息不計入請求額度，最多列出 20 間（`MAX_LISTED_ROOMS`）。

## 下架

先下載揮棒紀錄，刪除後無法復原。

```bash
cd cloudflare && npx wrangler delete
```

這會刪除網站、所有房間、帳號資料與揮棒紀錄。有使用自己的網域時，先在網域商刪除 CNAME、在後台移除自訂網域，再執行 `npx wrangler pages project delete baseball-1v1-site`；要在刪除 Worker 之前做。
