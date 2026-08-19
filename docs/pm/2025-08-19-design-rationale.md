# Design Rationale：Baseball 1v1 技術架構

**Date:** 2025-08-19

---

## Decision Summary
採用 **React Three Fiber + Node.js WebSocket + HTML overlay 混合操作 UI** 作為 Baseball 1v1 MVP 技術架構。

---

## Context
這是一個以「零安裝、瀏覽器即玩」為核心價值的遊戲，技術選型必須同時滿足：
1. 3D 沉浸感（不能只是 2D 畫面）
2. 即時雙人同步（延遲 < 100ms）
3. 複雜的三段式滑鼠操作
4. 開發速度（MVP 4 週內可交付）

---

## 為什麼這樣選

**R3F 而非 Unity WebGL：** Unity build 大小 > 20MB、冷載入 > 30 秒，直接違背「開連結 30 秒內開始」的核心體驗目標。R3F bundle 在 gzip 後約 300KB，載入時間 < 5 秒。

**`ws` 而非 Socket.io：** 棒球遊戲是「事件驅動、低頻率」訊息模式，每球只需傳 2–4 個訊息。`ws` 的輕量性比 Socket.io 的功能豐富性更重要。Authoritative Server 讓判定邏輯集中在後端，架構清晰。

**HTML overlay 而非純 3D UI：** 力量弧用 CSS animation 10 行解決；純 3D 實作需管理相機投影、Billboard 對齊、深度測試，估計增加 2–3 天開發時間。混合模式讓「3D 的地方用 3D，2D 的地方用 HTML」，各取所長。

---

## 接受的 Trade-offs

| 放棄的 | 為什麼可以接受 |
|---|---|
| Unity 的物理引擎與視覺質感 | MVP 目標是驗證核心遊戲體驗，不是視覺競爭 |
| Socket.io 的自動重連與命名空間 | MVP 不需複雜重連邏輯 |
| 純 3D 操作 UI 的沉浸感一致性 | 開發速度優先，HTML overlay 體驗差距在 MVP 可接受 |

---

## 可逆性評估

- **R3F 選型**：中等可逆，可漸進替換場景元件
- **`ws` 選型**：高度可逆，遷移至 Socket.io 成本低
- **HTML overlay**：高度可逆，純 UI 層改動不影響遊戲邏輯
