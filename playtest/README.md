# 實機測試腳本

用無頭 Chrome 開真正的網頁，以滑鼠事件投打，檢查單元測試看不到的事：兩端畫面是否一致、有沒有卡住、會不會同時出現兩顆球。只用 Node.js（`>=22.12.0`）與已安裝的 Google Chrome，不需要安裝套件。

## 執行

先依根目錄的 [README.md](../README.md) 放好動畫檔並安裝三個專案的套件，再啟動測試對象：

```bash
cd cloudflare && npm run dev     # http://localhost:8293，最接近線上版，腳本預設用它
```

再開一個終端機，在根目錄執行：

| 指令 | 檢查什麼 | 時間 |
|---|---|---|
| `node playtest/match.mjs` | 兩位玩家打完一場：逐球比對結果、揮棒位置、計數與記分板，每球回應一次，最多一顆球 | 約 2 分半 |
| `node playtest/match.mjs --spectators 2` | 同上，加兩位觀眾，並檢查不洩漏代碼 | 約 2 分半 |
| `node playtest/match.mjs --names` | 兩位玩家取 12 個全形字的暱稱打完一場，檢查各端與結束畫面（可加 `--spectators 2`） | 約 2 分半 |
| `node playtest/chat.mjs` | 比賽中的聊天：三方互傳、打字不影響投打與站位、滑鼠照常投打、球場鏡頭淡化、換邊時輸入不中斷與不吃點擊、洗版被拒、打完後觀眾送出的提示、隱藏開關、再來一局保留與換對手清空，以及 800x600、700x1000、720x850 最長內容時聊天不蓋到畫面上的其他東西。組字用合成事件，不等於真的輸入法 | 約 1 分 25 秒 |
| `node playtest/names.mjs` | 暱稱欄位、邀請連結的小畫面、記分板、房間列表、同名與看不見的字元。測試對象不可有其他公開房間 | 約 40 秒 |
| `node playtest/layout.mjs --size 1024x600` | 面板、大字、人數、記分板與好球框有沒有互相遮住（`--names` 用最長的暱稱） | 約 40 秒 |
| `node playtest/rooms.mjs` | 首頁的公開房間、更新時不會按到別間、房主在背景時的標題提醒；要開超過 20 間房間，伺服器要調高名額（`npm run dev -- --var MAX_ROOMS:100`）；`--part basic`、`update`、`title` 可分開跑。測試對象不可有其他公開房間 | 約 1 分半 |
| `node playtest/rematch.mjs` | 第一球前對手離開時房主回到等待、再來一局、打完後對手離開；`--part keep`、`ends` 可分開跑，`--proxy` 指定代理連接埠（預設 8297）。測試對象不可有其他公開房間 | 約 1 分 40 秒 |
| `node playtest/queue.mjs` | 比賽名額與每日用量：排隊、順位、取消、排隊中加入公開房間、輪到與逾時換人、再來一局排隊、每日上限兩段。自己啟動 wrangler（1 個名額、短逾時、很小的額度），不需要先跑 `npm run dev` | 約 1 分鐘 |
| `node playtest/limits.mjs` | 占用名額的限制：等對手太久與比賽沒有進展的預告、取消、關閉，載入中的一方不載入，同一位址超過上限的說明。自己啟動 wrangler（短逾時、同一位址 4 條），不需要先跑 `npm run dev` | 約 1 分半 |
| `node playtest/account.mjs` | 登入、暱稱、勾勾、邀請、登出、刪除帳號、戰績與個人頁面（含讀取中、讀不到、20 場捲動）、右上角按鈕的版面、舊分頁刪除、連點、清空暱稱，Worker 與 Pages 各一次。用假的 Google，自己啟動 wrangler，不需要先跑 `npm run dev`（`--mode dev` 只跑一種） | 兩種模式跑全部四段超過單一指令 10 分鐘的限制，放背景執行，或用 `--mode`、`--part`（full、stale、double、cleared）分開跑 |
| `node playtest/hold.mjs` | 按住蓄力跨過投球、沒揮的球與大字停留不中斷；停留中放開、試揮、換局後放開，每球回應一次 | 約 1 分鐘 |
| `node playtest/stance.mjs` | 打者用 A／D 與左右鍵移動站位：各端位置、框的範圍、蓄力中移動、投出瞬間按鍵（`--proxy` 指定延遲代理的連接埠，預設 8298）、內外角、中途進場、換局歸零、腳在打擊區內 | 約 1 分半 |
| `node playtest/disconnect.mjs` | 對手關分頁、頁面凍結、斷網時，多久知道 | 約 1 分 15 秒 |
| `node playtest/protocol.mjs --part flow` | 不開網頁，直接送訊息：觀戰進場時機、偽造的訊息 | 約 10 秒 |
| `node playtest/protocol.mjs --part ends` | 觀戰結束的原因、心跳逾時 | 約 40 秒 |
| `node playtest/protocol.mjs --part rooms` | 公開房間：列表的內容與推送、列表代碼、同時加入。測試對象不可有其他公開房間 | 約 20 秒 |
| `node playtest/protocol.mjs --part limits` | 觀戰人數上限。會占滿名額，只能對自己啟動的伺服器執行 | 約 10 秒 |

有失敗時結束代碼為 1。截圖與紀錄存到系統的暫存資料夾，路徑印在第一行；內容有房間代碼，所以不可存在 repo 裡。

共用參數：`--url`（測試對象，預設 `http://localhost:8293/`）、`--size`（視窗大小，預設 `1024x600`）、`--out <資料夾>`、`--port`（Chrome 的偵錯連接埠，預設 9480，同時跑多個腳本時要錯開）。Chrome 不在預設位置時設定 `CHROME_PATH`。

只改用戶端時，也可以測 `server/` 加 `client/` 的開發模式：`--url http://localhost:5173/`；`protocol.mjs` 用 `--ws ws://localhost:8080`。`disconnect.mjs` 的斷網項目與 `rooms.mjs --part update` 不適用，因為開發模式的 WebSocket 是另一個連接埠。

## 寫新的檢查

從 `lib.mjs` 取用工具，最小的例子：

```js
import * as K from './lib.mjs';

const options = K.readOptions();
const browser = await K.launch(options);
await K.run(async () => {
  const host = await browser.open('host');
  const guest = await browser.open('guest');
  const { room } = await K.createRoom(host, options.url);
  await K.joinRoom(guest, options.url, room);
  for (const page of [host, guest]) await K.waitPlaying(page);

  const since = K.now();
  await K.pitch(host, { targetX: 0.5, type: 'slider' });
  await K.swing(guest, since, { late: 40 });
  await host.waitCount('hit:result', 0);
  K.check((await host.received('hit:result'))[0].swung, '有揮到');
}, browser.close);
```

要測兩個登入的人時用 `browser.open(名稱, { isolated: true })`，cookie 才不會互蓋。每個分頁的 `localStorage` 改用自己的 `sessionStorage`，所以新分頁等於沒玩過的瀏覽器，開邀請連結會先看到暱稱小畫面（`K.joinRoom` 會處理，`{ name }` 可指定暱稱）。

常用的查詢：

- `K.say(page, 文字)`、`K.openChat(page)`、`K.chatLines(page)`：聊天。`page.tap` 只帶 `code`，要打得出字或按得下按鈕時用 `page.stroke(code)`。
- `page.received(類型)`、`page.sent(類型)`：收到與送出的訊息，`t` 是時間。檢查「每球只回應一次」時，等大字消失後再等一下才數 `swing:attempt` 與 `pitch:no_swing`，才抓得到晚到的重複回應。
- `page.count(類型)` 是總數；`page.waitCount(類型, before)` 等到總數超過 `before`。
- `K.waitIncoming(打者, since)`：這一球離手與抵達的時刻，要自己安排按住與放開時使用。
- `K.joinPublic(page, 第幾列)`：以真實滑鼠按公開房間的按鈕，從 0 起算。`page.press('加入')` 會按到「加入房間」。
- `K.startProxy(連接埠, 伺服器的連接埠)`：網頁改開代理的網址後，`setDelay(毫秒)` 讓資料單程延遲，`stall()` 模擬斷網。
- 換局後攻守交換，要改由另一個分頁 `K.pitch`，作法見 `match.mjs`。

臨時的檢查放在 repo 外，以絕對路徑匯入 `lib.mjs`。之後每次都用得到的，才加進這個資料夾。

## 量測限制

- **力道不固定**：力量條一直在動，`K.pitch` 停下的位置每次不同，飛行時間也不同。揮棒時機由 `K.swing` 依收到的球路換算。
- **`K.swing` 要緊接著 `K.pitch` 呼叫**，中間做別的事會來不及。`held` 低於 150 毫秒算輕點，600 以上蓄滿。
- **球飛出去時，比分要等落地才更新**，大字也是落地才出現。比對記分板前用 `K.waitResultDone(page, 結果)`；只等「沒有大字」會在球還在飛時就通過。
- **背景分頁**：要同時用 `launch({ background: true })`、`open(名稱, { focus: false })` 與 `K.cover()` 才會真的變成背景，少了 `focus: false` 時 `document.visibilityState` 仍是 `visible`。一般情況下已關掉瀏覽器的節流。
- **數球的方式是認半徑**，改了球的大小要同時改 `lib.mjs`，否則會顯示「有球在飛 0 格」而失敗。
- **量測時機與效能時單獨跑**，並記下 `uptime`。電腦忙碌時滑鼠事件會延遲。
- **沒有涵蓋**：Safari、Firefox、手機、真正的網路延遲、真人的手感與難度。
