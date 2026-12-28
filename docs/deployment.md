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
| `outcome`、`inPlay` | 結果，以及球有沒有飛出去 |

沒揮棒時 `timingMs`、`errorX`、`errorY`、`power` 是 `null`。最多記 50,000 球，滿了就不再記錄，比賽不受影響。要繼續記錄，在 `wrangler.jsonc` 加上 `"vars": { "SWING_LOG_MAX_ROWS": "80000" }` 之類的設定再部署；**不要超過 90,000**，原因見下方的寫入額度。

## 用量與上限

免費方案超過額度時只會停止服務，不會收費。額度每天 00:00 UTC（臺灣時間早上 8 點）重算。

| 額度（每天） | 這個遊戲的用量 |
|---|---|
| Durable Object 執行時間 13,000 GB-s | 整天都有人在線上約 11,060；沒有人連線時不計 |
| 請求 100,000 次 | 每條連線 1 次，加上每 20 則訊息算 1 次。一個人整天掛在網站上約 430 次 |
| SQLite 寫入 100,000 列 | 每一球 1 列。超過時整個物件當天無法啟動，所以紀錄筆數要設上限 |

額度以帳號計算，同一個帳號有其他 Workers 時會一起用。額度用完後網頁仍打得開，但連不上伺服器，大廳會說明可能是今天的使用量已達上限。

- **查看用量**：登入 <https://dash.cloudflare.com>，進入 Workers & Pages，選擇 `baseball-1v1`，看 Metrics。
- **即時看錯誤**：`cd cloudflare && npx wrangler tail`。內容會包含玩家的 IP，不要存檔或分享。

伺服器自己的上限（人數、房間數、訊息大小與頻率）集中在 `server/config.js`，可在 `wrangler.jsonc` 的 `vars` 用同名的設定覆寫，值要寫成字串。

觀戰者與玩家共用同一份用量與連線數：

- 每場最多 10 人（`MAX_SPECTATORS_PER_ROOM`）、全站最多 40 人（`MAX_SPECTATORS`），包含在 200 條連線（`MAX_CONNECTIONS`）內，所以至少留 160 條給玩家與大廳。
- 一人觀戰一小時約用 19 次 Durable Object 請求，幾乎都是心跳回覆；伺服器送出的訊息不計。
- 不建議調高 `MAX_CONNECTIONS`：一條連線開一整天約 433 次請求，約 230 條就會用完當天的額度。
- 觀戰結束後，網頁會自己關閉連線；伺服器滿員時，網頁每分鐘才重試一次，都是為了節省額度。

首頁的公開房間列表由伺服器推送（`ROOM_LIST_PUSH_MS`，預設集中 2 秒送一次），送出的訊息不計入請求額度，最多列出 20 間（`MAX_LISTED_ROOMS`）。

## 下架

先下載揮棒紀錄，刪除後無法復原。

```bash
cd cloudflare && npx wrangler delete
```

這會刪除網站、所有房間與揮棒紀錄。有使用自己的網域時，先在網域商刪除 CNAME、在後台移除自訂網域，再執行 `npx wrangler pages project delete baseball-1v1-site`；要在刪除 Worker 之前做。
