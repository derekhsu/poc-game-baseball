# Spike Summary：Baseball 1v1 技術可行性評估

**Status:** Completed
**Date:** 2025-08-19
**Time-box:** 分析性 spike（基於技術知識評估）

---

## Spike #1：React Three Fiber 渲染效能

### 問題
R3F + Three.js 是否能在主流瀏覽器無插件流暢渲染棒球遊戲所需的 3D 場景？

### 發現

| 評估面向 | 結論 |
|---|---|
| WebGL 支援 | Chrome 90+、Firefox 88+、Safari 14+ 均支援 WebGL 2.0，覆蓋率 > 95% |
| R3F 效能 | 60fps 渲染簡單場景（< 10k 多邊形）無問題 |
| 棒球場景複雜度 | MVP 場景總多邊形數 < 2k，遠低於效能瓶頸 |
| 球路動畫 | 貝茲曲線插值 + `useFrame` hook 足夠實作流暢動畫 |

**風險：** Safari WebGL 實作偶有差異，需額外測試。

### 建議
✅ **可行，繼續執行。**

---

## Spike #2：WebSocket 即時同步架構

### 問題
Node.js + `ws` 是否足夠支撐 1v1 即時投打狀態同步，延遲目標 < 100ms？

### 發現

| 評估面向 | 結論 |
|---|---|
| 訊息頻率 | 棒球遊戲訊息稀疏：每球 2–4 個事件，不需高頻位置同步 |
| `ws` 效能 | 單訊息延遲 < 5ms（局域網），輕易達成 < 100ms 目標 |
| Authoritative Server | 判定邏輯在伺服器端，防止客戶端作弊 |
| Client-side Prediction | 球路動畫在客戶端本地播放，視覺不受網路延遲影響 |

**風險：** 跨國連線延遲可能超過 100ms，MVP 範圍內可接受。

### 建議
✅ **可行，繼續執行。不需引入 Socket.io。**

---

## Spike #3：滑鼠三段式操作在 3D Canvas 上的可行性

### 問題
投手和打者的三段式滑鼠操作能否在 R3F 的 3D canvas 上實作？

### 發現

| 評估面向 | 結論 |
|---|---|
| 滑鼠事件 | R3F 支援 `onPointerDown/Move/Up`，可直接掛載在 3D 物件上 |
| 好球帶選點 | Three.js raycasting 可將滑鼠座標轉換為 3D 空間座標 |
| 力量弧 | HTML/CSS overlay 比純 3D 實作更快、效能更好 |
| 打擊框 | 自訂 CSS cursor 跟隨滑鼠，碰撞判定在統一座標系下計算 |

**風險：** HTML 座標與 Three.js 座標需要對齊處理。

### 建議
✅ **可行，建議力量弧用 HTML overlay 實作。**
