# Token 疆域戰 — 開發約定

- 目前維護版本以 package.json 為準；遊戲規則與部署流程看 README.md 和 docs/MAINTAINER.md。
- 優先修改現有 React/TypeScript SPA，保持繁體中文、桌面固定畫面、手機正常頁面捲動。
- 核心規則、前端、雲端統計、推進／扣款、資料庫分層，不把可信判定改為前端自報資料。
- 正式戰局三項基準：GitHub OAuth 身分、GitHub 官方貢獻、Supabase 交易入帳。保留四軍駐軍累加、首次歷史補給及每日增量去重。
- 不將實際憑證、玩家資料、私人 log 或部署環境檔寫入 repo。不要把 legacy CLI／ChatGPT 原型重新接到正式火力。
- 新 DB migration 必須新增檔案，注明先決 migration；不要自動在正式 Supabase 套用。改 schema 時補測 RPC 權限、RLS、去重、扣款與競態。
- 每次修改至少執行 npm test 及 npm run build；UI 變更另驗證常用筆電/手機。回報測試結果與已知限制。
- 更新版號時同步 package-lock 與 CHANGELOG。不要另建多個版本資料夾。
- 保留現有 Vercel 正式網址和 Supabase 戰局；合併 main 或正式部署前確認影響，避免覆寫其他人改動。
