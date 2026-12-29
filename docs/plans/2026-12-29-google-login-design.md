# Google 登入、個人頁面與戰績

日期：2026-12-29　狀態：使用者已同意畫面與規則；2026-12-29 已用真的 Google 帳號在本機確認登入可行，可以實作

這份補上 [`2026-12-28-player-identity-design.md`](2026-12-28-player-identity-design.md) 第 2 階段與第 3 階段「戰績」的細節，兩份不同時以這份為準。排行榜與打擊分析不在這次範圍。

## 1. 玩家看到什麼

**訪客與現在完全相同**，不登入也能玩。

- **首頁右上角**：沒登入時是「使用 Google 帳戶登入」，登入後換成自己的名字與「個人頁面」。右上角獨立定位，不推動其他按鈕。
- **邀請小畫面**也有登入按鈕，登入後回到同一個邀請。已經有暱稱的人不會看到這個畫面，照舊直接加入。
- **登入者的名字旁有藍色勾勾**：公開房間列表、準備畫面、記分板、結束畫面、觀戰。訪客可以取一樣的名字，但沒有勾勾。
- **暱稱跟著帳號**：第一次登入沿用瀏覽器裡的暱稱，之後以帳號的為準。修改的地方仍是首頁的欄位。

**個人頁面**只有登入後才有，只有自己看得到。它是首頁裡的一個畫面，不是新網址；進入房間時關閉。

| 區塊 | 內容 |
|---|---|
| 標題 | 暱稱（沒取名時寫「還沒取暱稱」）、勾勾、加入的年月 |
| 總計 | 場次、勝、敗、和、勝率（勝除以場次，沒有比賽時顯示「－」）、總得分與總失分 |
| 最近的比賽 | 最近 20 場：日期、結果、比分（自己在前）、對手目前的暱稱 |
| 其他 | 回首頁、登出、刪除帳號、隱私權政策 |

- 沒有戰績時說明規則：雙方都登入而且打完整場才算；對手是訪客，或有人中途離開，都不計。
- 刪除帳號要再確認一次，在畫面裡確認，**不用 `alert` 或 `confirm`**。文字要說明會刪除什麼、不能復原。
- 對手刪除帳號後顯示「已刪除的玩家」。

## 2. 戰績規則

- 比賽到 `game_over` 時，**兩個席位都有帳號，而且不是同一個**，才記一場。和局也記。
- 再來一局的每一場各記一次。
- 中途離開、任一方是訪客都不記。登入之前的比賽不補記。
- 日期以台灣時間為準，只存日期。**不存揮棒紀錄的 `matchId`**，也不存精確時間，否則兩份資料可以對起來。

## 3. 只在正式網址登入

cookie 跟著網址走，所以登入只在 `https://baseball.derekhsu.net` 提供。`workers.dev`、`pages.dev` 與本機的 Node.js 伺服器只有訪客，按鈕不顯示。

設定值 `AUTH_ORIGINS` 是允許登入的網址清單。線上只有正式網址；本機由 `.dev.vars` 改為 `http://localhost:8293,http://localhost:8294`。**`redirect_uri` 取自清單，不可由請求的 `Host` 組成。**

## 4. 登入流程

| 路徑 | 方法 | 作用 |
|---|---|---|
| `/auth/login` | GET | 產生 `state` 與 `nonce`，存進短效 cookie，轉到 Google。可帶 `room`（邀請代碼） |
| `/auth/callback` | GET | 檢查 `state`，換取並檢查 ID token，取得或建立帳號，設定登入 cookie，轉回首頁 |
| `/auth/logout` | POST | 清除登入 cookie |
| `/auth/delete` | POST | 表單帶的代碼與登入的帳號相符時，刪除帳號並清除登入 cookie |

- 只要求 `openid`，不要求 email 與個人檔案；帶 `prompt=select_account`，登出後可以換帳號。
- **嘗試登入不寫資料庫**：`state` 與 `nonce` 放在簽章的 cookie，10 分鐘有效，`state` 相符的用過就清除（不符時保留，兩個分頁同時登入才不會一起失敗）。
- ID token 直接由 Worker 以 HTTPS 向 Google 換取，依官方文件可以不驗簽章，但 `iss`、`aud`、`exp`、`nonce` 與 `sub` 一律要檢查。
- `room` 只接受房間代碼的格式，轉回 `/?room=代碼`。不接受任意網址，否則會變成可被利用的轉址。
- 使用者在 Google 按取消、`state` 不符、逾時或 Google 沒回應：都回到首頁並顯示「登入沒有完成」，不顯示細節。與 Google 交換要設逾時。
- 兩個 POST 都要檢查 `Origin` 在清單內。
- **刪除要比對畫面上的帳號**：舊分頁可能還顯示著另一個帳號。代碼是以 `SESSION_KEY` 對帳號編號做的 HMAC-SHA256，只有 MAC；沒登入、缺代碼、不符或本文讀不出來時，不刪除、不動 cookie，轉回 `/?account=changed`。本文限 1 KB。
- 個人頁面打開後 1 秒內不能按「登出」（它和首頁的「個人頁面」按鈕重疊）。
- 所有回應加 `Cache-Control: no-store`。不記錄授權碼、token、`sub` 與 cookie。

**登入 cookie**：`__Host-` 開頭、`HttpOnly`、`Secure`、`SameSite=Lax`、`Path=/`，30 天有效。內容是帳號編號與期限，以 HMAC-SHA256 簽章，不含暱稱。已確認 Chrome 在 `http://localhost` 會存這種 cookie；Safari 未測。

實際登入時確認過：只要求 `openid` 時，ID token 只有 `iss azp aud sub at_hash nonce iat exp`，沒有 email 與姓名；Pages 轉送後 `Set-Cookie`、轉址與請求的網址都不變；同一個人第二次登入不會再要求同意。

已知的限制：兩個分頁同時登入時共用短效 cookie，先完成的會讓另一個失敗，顯示「登入沒有完成」，重試即可。`localhost` 的不同連接埠也共用 cookie，8293 與 8294 要分開測。

已知的取捨：登入狀態不存資料庫，所以登出只清除這個瀏覽器的 cookie。要讓所有人登出，更換簽章金鑰。

**Pages 要轉送 `/auth/*`**：`cloudflare/pages/functions/` 新增對應的檔案。沒有轉送的路徑可能回傳首頁而不是 404，所以四個路徑都要在 8294 測過。

## 5. 連線的身分

- 身分在建立 WebSocket 時決定，之後不變。登入（整頁轉回）、登出、刪除帳號之後，用戶端都要重新連線。
- Worker 先**移除外來請求裡的內部標頭**，驗過 cookie 後才自己加上帳號編號，交給 Durable Object。Durable Object 查得到帳號才算登入，查不到（已刪除）就是訪客。
- `/ws` 檢查 `Origin`：沒有帶的照常連線，但忽略 cookie；帶了但不是自己網站的，拒絕。允許的有 `AUTH_ORIGINS`、請求本身的網址，以及 `workers.dev` 與 `pages.dev` 的正式網址。只有 `AUTH_ORIGINS` 裡的才讀 cookie。`playtest/` 與 `cloudflare/test/` 有些腳本不是瀏覽器，不帶 `Origin`。
- `server/` 只認得帳號編號與暱稱：`gameServer.accept(ws, account)` 多一個可省略的參數，`setIdentity` 設定 `ws._accountId`、`ws._name` 與 `ws._verified`。不可出現 Google、cookie 或資料庫。
- 帳號編號不可送給任何用戶端，也不可寫進揮棒紀錄與錯誤紀錄。

### 訊息

| 方向 | type | 變更 |
|---|---|---|
| S→C | `heartbeat` | **每條連線的第一則**多帶 `account`：登入者是 `{ name, named, tag }`（`named`：取過或清空過暱稱；`tag`：刪除帳號用的代碼），訪客是 `null`。不能登入的網址與伺服器不帶這個欄位，用戶端就不顯示按鈕。之後的心跳與現在相同 |
| C→S | `account:profile` | 新增，要自己的個人頁面。訪客送出時忽略 |
| S→C | `account:profile` | 新增：`since`（年月）、`wins`、`losses`、`draws`、`runsFor`、`runsAgainst`、`recent`（`[{ day, score, opponentScore, opponent }]`，已刪除的 `opponent` 為 `null`；沒取名的另以 `unnamed` 表示） |
| S→C | 有 `names` 的訊息與 `room:list` | 加上對應的 `verified`（`{ host, guest }`；等待中的房間是單一布林值）。缺少時都當作沒有登入 |

- 用戶端把第一則訊息交給 `onOpen`，**先套用 `account`，再執行 `greet`**：`named` 為真就以帳號為準（清空過的話欄位也是空的），沒取過才照舊送出瀏覽器裡的，否則瀏覽器裡的舊名字會蓋掉帳號的。
- 不可另外用一則訊息在心跳之前送：用戶端收到第一則訊息就算連上，會先送出舊名字；伺服器滿員時也會被誤認為已連上。
- 登入者的 `player:set_name` 有變動時才寫入帳號。
- 公開房間列表的比對 `key` 要加上 `verified`。
- 舊網頁會忽略不認得的訊息與欄位，新網頁遇到舊伺服器只是沒有登入。

## 6. 資料與寫入量

免費方案每天只能寫 100,000 列，超過時整個伺服器當天無法啟動。索引與刪除都算寫入。

```sql
CREATE TABLE accounts (
  id TEXT PRIMARY KEY, sub TEXT NOT NULL UNIQUE, name TEXT, created_day TEXT NOT NULL,
  wins INTEGER NOT NULL DEFAULT 0, losses INTEGER NOT NULL DEFAULT 0, draws INTEGER NOT NULL DEFAULT 0,
  runs_for INTEGER NOT NULL DEFAULT 0, runs_against INTEGER NOT NULL DEFAULT 0
) WITHOUT ROWID;
CREATE TABLE results (
  account_id TEXT NOT NULL, slot INTEGER NOT NULL, day TEXT NOT NULL,
  score INTEGER NOT NULL, opponent_score INTEGER NOT NULL, opponent_id TEXT NOT NULL,
  PRIMARY KEY (account_id, slot)
) WITHOUT ROWID;
```

- `slot` 是這一場的場次除以 20 的餘數，**循環覆寫**，每個帳號最多 20 列，所以不需要另外清理。最近的比賽由場次推算順序。
- 對手只存帳號編號，暱稱在讀取時查。刪除帳號時不必改別人的資料，查不到就是「已刪除的玩家」。對手的紀錄因此仍留著那個隨機的內部編號（查不到帳號，也不送給任何人），隱私權政策要寫明。
- 個人頁面每個帳號每天最多讀 200 次（記憶體，UTC 換日歸零），超過時不回覆。免費方案每天可讀 5,000,000 列，用完時整個伺服器當天無法啟動；實測讀一次：沒有戰績 1 列、滿 20 場 41 到 42 列。

| 動作 | 預估寫入 |
|---|---|
| 建立帳號 | 2 列 |
| 改暱稱 | 1 列 |
| 一場比賽 | 4 列（兩人的總計與結果各一列），在同一個交易內 |
| 刪除帳號 | 最多 22 列 |

- 預估值要在實作時以 `cursor.rowsWritten` 實測，寫進測試。
- 實測（`cloudflare/test/accountsDb.e2e.test.js`）：建立帳號 2 列、改名 1 列、暱稱沒變 0 列，與預估相同。刪除帳號的 `accounts` 那一列只算 **1 列**（唯一索引不另外計），比預估的算法少 1。戰績實測：一場比賽 4 列（覆寫舊場次時相同）；刪除打滿 20 場的帳號 21 列。
- **帳號功能每天最多寫 20,000 列**，數量記在記憶體，以 UTC 換日。到上限時不建立新帳號、不改名、不記戰績，已登入的人照常玩。刪除帳號不受限制，但計入數量。伺服器重新啟動時會重新計算，這個上限是防止異常，不是精確的額度控制。
- 每個帳號每天改名最多寫入 30 次（記憶體，UTC 換日歸零）；超過時那條連線照樣用新名字，只是不寫入。
- 帳號總數上限 5,000，到了就不再建立新帳號。
- `name` 是 NULL 表示從沒取過暱稱，空字串表示清空過；對外都是 `null`。
- 寫入戰績前確認兩個帳號都還在；任一個不在就整場不記。
- **資料庫失敗只記錄，不可影響比賽**，與揮棒紀錄相同。

## 7. 隱私權政策與文件

- 新增靜態頁 `client/public/privacy.html`，寫明存什麼、為什麼、保存多久、如何刪除、聯絡 email，以及由日期與比分仍可能推測出是誰。
- 首頁說明、README 的隱私文字一起改。
- Google 要求首頁看得到遊戲說明與政策連結，而首頁由程式產生，所以 `client/index.html` 也要有靜態的說明與連結。

## 8. 機密與測試

- `GOOGLE_CLIENT_SECRET` 與 `SESSION_KEY` 是 Cloudflare 機密；本機放在 `cloudflare/.dev.vars`（已在 `.gitignore`；`cloudflare/.env` 沒有，不可使用）。
- 缺少任何一個設定時，登入視為不提供，遊戲照常運作。
- **不做測試用的登入後門。** 測試以假的 Google 伺服器走完整個流程：`GOOGLE_AUTH_URL` 與 `GOOGLE_TOKEN_URL` 可以覆寫，但只在 `AUTH_ORIGINS` 全部是 `localhost` 時有效。部署前的檢查要確認 `wrangler.jsonc` 沒有這兩個設定。

## 9. 完成的條件

- 伺服器：身分的設定與預設、登入者改名、`verified`、再來一局各記一次、同帳號不記、訪客不記、中離不記、丟出例外不影響比賽。
- Cloudflare：偽造的內部標頭、竄改與過期的 cookie、已刪除的帳號、`state` 與 `nonce` 不符、外站 `Origin`、非法的 `room`、各動作的寫入列數、每日與總數上限。
- 兩個網址：8293 與 8294 都走完登入、登出、刪除。
- 實機：訪客流程不變；兩個登入者打完一場，雙方的個人頁面正確；其中一人刪除帳號；從邀請連結登入後加入；12 個全形字加勾勾在 1024x600 與 800 寬都放得下。
- 真的 Google 帳號：本機一次，上線後一次。

## 10. 順序

1. （已完成）用真的 Google 設定在 8293 與 8294 各登入一次。
2. 登入、暱稱、勾勾、登出、刪除、隱私權政策。
3. 戰績與個人頁面。
4. 實機測試後一起上線。

要在 Google 登入畫面顯示遊戲名稱，需要驗證 `derekhsu.net` 的所有權，在 DNS 加一筆紀錄，上線後再做。未驗證時仍可以登入，只是畫面顯示的是網域。
