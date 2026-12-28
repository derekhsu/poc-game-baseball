---
name: deploy-online
description: 把目前的 main 部署到線上版並實際檢查。會中斷正在進行的比賽，只能由使用者執行。
disable-model-invocation: true
---

# 部署線上版

步驟、額度與回復方式以 `docs/deployment.md` 為準，這裡只寫部署前後要確認的事。部署是公開的動作，而且會中斷進行中的比賽。

## 1. 部署前

依序確認，任何一項不符就停下來告訴使用者：

1. 工作目錄乾淨，而且 `HEAD` 與 `origin/main` 相同（先 `git fetch`）。要部署別的版本時，請使用者確認。
2. `client/public/models/` 有四個動畫檔。它們不在 repo 裡，新的 worktree 要另外放。
3. 三個專案的測試與 `cd cloudflare && npx wrangler deploy --dry-run` 都通過。
4. `npx wrangler whoami` 已登入。沒登入時請使用者自己執行 `npx wrangler login`。
5. 有沒有人在玩：用 `swing-data` 的下載方式看最後一球的時間。十分鐘內有球就先告訴使用者，問要不要等。紀錄看不到正在等對手或停著不投的人，所以這只是參考。

告訴使用者這次會上線哪些改變（目前線上的版本到 `HEAD` 的 commit 標題）。不知道線上是哪個版本時照實說。

## 2. 部署

```bash
cd cloudflare && npm run deploy
npx wrangler pages project list   # 有 baseball-1v1-site 才執行下一行
npm run deploy:pages
```

兩個都要更新，否則兩個網址的網頁會是不同版本。記下輸出的網址與版本代號，回復時會用到。

## 3. 部署後

對線上網址實際檢查，不要只看部署指令成功：

1. 首頁回應 200，網頁載入的程式檔名與剛建置的 `client/dist` 相同。
2. 用 `playtest/match.mjs --url <網址>` 打完一場；這次改到觀戰時加 `--spectators 2`。有自己的網域時用那個網址打，另外確認 `workers.dev` 的首頁檔名相同。只跑一次，不要執行 `protocol.mjs --part limits`，它會占滿真人的名額。
3. 記下測試的比賽編號（下載紀錄後，時間落在測試期間的那一場），之後分析時要排除。

檢查失敗時，把現象與回復舊版的指令告訴使用者，由使用者決定要不要回復。

## 4. 回報

線上是哪個 commit、改變了什麼、檢查的結果、沒測到什麼，以及更新前就開著網頁的人要重新整理才會有新版。
