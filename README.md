# Baseball 1v1

純瀏覽器的 1v1 棒球投打對戰 PoC：一人當投手、一人當打者，用房間代碼或公開房間列表找對手，透過 WebSocket 即時同步，3D 畫面用 React Three Fiber 呈現。

- **投手**：自由選落點 → 選球種（八種）→ 用力量條決定球速。
- **打者**：移動打擊框對準球，按住蓄力，放開就揮棒；快速點一下是不蓄力的輕揮。投手投出前可以用 A／D 或左右方向鍵靠近或遠離本壘，打得到的左右範圍跟著移動。
- 擊球方向、仰角與初速決定落點，再判定安打、出局、界外或全壘打。
- **暱稱**：在首頁填寫，最多 12 個字，也可以留空；只顯示給同場的人與觀眾，公開房間時首頁上的人也看得到。沒登入時伺服器不儲存暱稱。
- **Google 登入（選用）**：不登入也能玩。登入後暱稱跟著帳號，名字旁有藍色勾勾。兩個登入的人打完整場會記戰績，個人頁面顯示總計與最近 20 場，也可以在那裡登出或刪除帳號。伺服器只存 Google 的帳號識別碼、暱稱、加入日期與戰績（由日期與比分仍可能推測出是誰），詳見[隱私權政策](client/public/privacy.html)。只有線上版的指定網址提供，本機的 Node.js 伺服器只有訪客，設定方式見 [docs/deployment.md](docs/deployment.md#google-登入選用)。
- **公開房間**：房主可以把房間列在首頁，讓任何人直接加入；預設只有拿到代碼或連結的人能進來。
- **觀戰**：房主可以在等待對手時開放觀戰，把觀戰連結給朋友；觀眾能切換視角，不會佔用對手的位置。
- **聊天**：比賽中與結果畫面，兩位玩家與觀眾可以打字。按 Enter 或點「💬」開啟，Enter 送出，Esc 收起；每則最多 60 個字。可以各自隱藏對手或觀眾的訊息。伺服器不儲存。
- **人多時要排隊**：同時比賽的場數有上限，滿了要排隊；加入別人的房間不必排。

需要電腦加滑鼠或觸控板，目前不支援手機。

## 執行

需要 Node.js 22.12 以上。

```bash
cd server && npm install && node index.js     # ws://localhost:8080
cd client && npm install && npm run dev       # http://localhost:5173
```

開啟前要先準備下面的動畫檔，否則大廳會顯示載入失敗，無法開始比賽。

放到網路上給別人玩（Cloudflare 免費方案）的步驟見 [docs/deployment.md](docs/deployment.md)。

## 動畫檔

角色與動畫來自 [Mixamo](https://www.mixamo.com/)。原始檔不能散布，所以沒有放進這個 repo，請自行登入下載。角色選 **X Bot**，格式選 **FBX Binary**，包含外皮（With Skin），放到 `client/public/models/`：

| Mixamo 動畫 | 檔名 |
|---|---|
| Baseball Idle | `idle.fbx` |
| Baseball Pitching | `pitcher.fbx` |
| Baseball Hit | `batter_hit.fbx` |
| Baseball Strike | `batter_strike.fbx` |

出手時間、球具位置等數值是依我們下載的檔案量出來的；下載設定不同時，動作可能要重新對時。

## 測試

```bash
cd server && npm test
cd client && npm test
```

以上測試不需要動畫檔。`cloudflare/` 的測試會建置網頁，所以需要。

用瀏覽器實際打完一場的自動測試見 [playtest/README.md](playtest/README.md)。

## 文件

- [AGENTS.md](AGENTS.md)：架構、訊息格式與注意事項
- [docs/plans/](docs/plans/)：球路與擊球的設計
- [docs/pm/](docs/pm/)：產品需求與使用者故事

## 授權

程式碼與文件採用 [MIT 授權](LICENSE)。Mixamo 的角色與動畫不在此授權範圍內，依 Adobe 的條款使用。
