# Launch Checklist：Baseball 1v1 MVP 試玩版

**Launch Date:** TBD（M4 完成後）  
**Launch Tier:** MVP 試玩驗證（3–5 人受邀測試）  
**Launch Owner:** TBD

---

## Launch Overview

| 項目 | 內容 |
|---|---|
| **發布內容** | Baseball 1v1 MVP — 完整投打對戰一局流程 |
| **目標** | 邀請 3–5 位朋友試玩，驗證核心假設 |
| **受眾** | 受邀玩家（私下分享連結，非公開） |
| **環境** | 部署至可外部存取的伺服器（Render / Railway / ngrok） |

---

## ✅ Engineering Readiness

| # | 項目 | 優先級 | 完成狀態 |
|---|---|---|---|
| E1 | 房間建立 / 加入功能正常（US-01, US-02） | 🔴 Blocker | [ ] |
| E2 | 投球事件 WebSocket 同步正常（US-03） | 🔴 Blocker | [ ] |
| E3 | 揮棒判定邏輯正確（US-04, US-05） | 🔴 Blocker | [ ] |
| E4 | 比分板即時更新（US-06） | 🔴 Blocker | [ ] |
| E5 | 局結束換攻守流程（US-07） | 🔴 Blocker | [ ] |
| E6 | 遊戲結束勝負判定（US-08） | 🔴 Blocker | [ ] |
| E7 | 斷線處理（US-09） | 🟡 Nice-to-have | [ ] |
| E8 | 前端 build 產出無 console error | 🔴 Blocker | [ ] |
| E9 | WebSocket 伺服器穩定運行 30 分鐘無重啟 | 🔴 Blocker | [ ] |
| E10 | 房間 ID URL 分享功能正常（複製到剪貼簿）| 🟡 Nice-to-have | [ ] |

---

## ✅ QA & Testing

| # | 項目 | 優先級 | 完成狀態 |
|---|---|---|---|
| Q1 | 完整跑完一局（3 出局）流程不中斷 | 🔴 Blocker | [ ] |
| Q2 | 兩台不同電腦測試同步狀態一致 | 🔴 Blocker | [ ] |
| Q3 | Chrome / Firefox / Safari 各自測試可開啟 | 🔴 Blocker | [ ] |
| Q4 | 測試快速點擊 / 連續投球不造成狀態異常 | 🟡 Nice-to-have | [ ] |
| Q5 | 測試房間不存在時的錯誤訊息顯示正確 | 🟡 Nice-to-have | [ ] |
| Q6 | 測試「再來一局」重置狀態正常 | 🔴 Blocker | [ ] |

---

## ✅ Design & UX

| # | 項目 | 優先級 | 完成狀態 |
|---|---|---|---|
| D1 | 投手操作說明文字清楚顯示 | 🔴 Blocker | [ ] |
| D2 | 打者操作說明文字清楚顯示 | 🔴 Blocker | [ ] |
| D3 | 好球帶輔助線在 3D 場景中清晰可見 | 🔴 Blocker | [ ] |
| D4 | 判定結果文字動畫（STRIKE! / HIT!）清楚 | 🔴 Blocker | [ ] |
| D5 | 比分板資訊佈局直覺易讀 | 🟡 Nice-to-have | [ ] |

---

## ✅ Infrastructure & Deployment

| # | 項目 | 優先級 | 完成狀態 |
|---|---|---|---|
| I1 | 前端部署至可外部存取的 URL | 🔴 Blocker | [ ] |
| I2 | WebSocket 後端部署並可連線 | 🔴 Blocker | [ ] |
| I3 | 前端 WebSocket 連線指向正確的後端 URL | 🔴 Blocker | [ ] |
| I4 | HTTPS / WSS（若 Safari 需要 secure context）| 🟡 Nice-to-have | [ ] |

---

## ✅ Analytics & Monitoring（MVP 最小化）

| # | 項目 | 優先級 | 完成狀態 |
|---|---|---|---|
| A1 | 伺服器 console log 記錄房間建立 / 加入事件 | 🟡 Nice-to-have | [ ] |
| A2 | 準備試玩後訪談問題（「想再玩嗎？」「操作直覺嗎？」）| 🔴 Blocker | [ ] |

---

## 🚦 Go / No-Go 標準

**必須全部達成才能發出試玩邀請：**

- [ ] E1–E6 全部完成（核心遊戲循環完整）
- [ ] Q1–Q3 通過（跨瀏覽器基本可玩）
- [ ] D1–D4 完成（操作說明與回饋清楚）
- [ ] I1–I3 完成（可從外部連線存取）
- [ ] A2 完成（試玩訪談問題準備好）

**Go/No-Go 決策者：** TBD

---

## 🔄 Rollback Plan

| 情境 | 處理方式 |
|---|---|
| 伺服器掛掉 | 重啟 Node.js 服務；通知受試者稍後再試 |
| 嚴重 bug 阻斷試玩 | 暫停試玩，修復後重新排程 |
| WebSocket 無法連線 | 改用 ngrok 臨時 tunnel 替代 |

---

## 📅 Check-in 排程

| 時間點 | 動作 |
|---|---|
| M4 完成 | 執行 E 與 Q 清單，跑完整測試 |
| 試玩前 2 天 | Go/No-Go 確認（核查清單）|
| 試玩當天 | 提前 30 分鐘確認伺服器正常運行 |
| 試玩後 24 小時 | 整理試玩回饋，決定下一步迭代方向 |

---

## ❓ Open Issues

- [ ] 確認部署平台（Render / Railway / 自架）
- [ ] 確認試玩受邀名單（3–5 人）
- [ ] 決定試玩形式（遠端視訊觀察？還是各自玩完回填問卷？）
