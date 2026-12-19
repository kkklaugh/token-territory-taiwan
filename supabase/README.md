# Supabase schema 與部署順序

此目錄僅有 schema、migration 與函式原始碼，沒有實際玩家資料、production 匯出檔、OAuth 設定或 secret。

## 全新專案

依序執行：

| 順序 | SQL | 用途 |
| --- | --- | --- |
| 1 | schema.sql | 原始戰局及帳號資料結構 |
| 2 | profile_sync.sql | 歷史公開個人資料同步欄位 |
| 3 | profile_mvp_no_bio.sql | 歷史原型調整 |
| 4 | github_supply.sql | GitHub 身分、貢獻及入帳 |
| 5 | github_lifetime.sql | 一次性歷史補給及後續每日補給 |
| 6 | daily_checkin.sql | 每日簽到、昨日活動去重、獨立基礎補給 |

完成後部署 Edge Function `github-sync`，內容見 `functions/github-sync/`。詳細 OAuth 與環境變數設定見根目錄 README。

## 已有戰局

- v0.4.1 升級：只依序執行 `github_supply.sql`、`github_lifetime.sql`。
- v0.5.0 升級：只執行 `github_lifetime.sql`。
- v0.5.1 → v0.6.0：純 UI 變更，不需要 SQL 或 Edge Function 更新。
- v0.6.0 → v0.6.1：確認 github_lifetime.sql 已套用後，先執行 daily_checkin.sql，再部署前端；既有 Edge Function 不用更新。
- 已套用 SQL 不要再跑一次。先確認實際 schema 狀態、測試結果與備份。

`github-sync` 使用現有登入 session 驗證 GitHub 身分，GitHub 統計由伺服器取得；只在 Supabase Function 內使用 service role，不能暴露到前端。建立正式環境時保留 Google 與 GitHub OAuth、identity linking 和正式網址 redirect。不要經由公開 PR 自動修改正式資料庫。

安全與測試說明請見 [維護指南](../docs/MAINTAINER.md)。
