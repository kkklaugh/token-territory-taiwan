# 維護與發版指南

## 日常開發

以 `main` 對應已確認可部署版本。功能分支建議 `feat/<name>`、`fix/<name>` 或 `docs/<name>`。避免直接強推 main、不要把每版複製成新資料夾。

```sh
git switch main
git pull --ff-only
git switch -c feat/my-feature
npm ci
npm run dev
npm test
npm run build
git add <changed-files>
git commit -m "feat: describe the change"
git push -u origin feat/my-feature
```

在 GitHub 開啟 PR，確認 Tests and build 通過後再合併。CI 不讀正式環境、不需要 API key；PGlite 整合測試使用本地測試資料。若 Actions 不能執行，先用相同的本地命令確認。

每次正式發版：
1. 更新 `package.json`、`package-lock.json`（可用 `npm version patch --no-git-tag-version`）與 CHANGELOG。
2. 確認沙盒、GitHub 補給、一般進攻與增援、桌面／手機、資料重載。
3. PR 合併後，由維護者確認 production 部署。
4. 在 GitHub 建立相同版本的 tag／Release（例如 `v0.5.2`）；pre-release 可附本地 build 的單頁 HTML。`dist/` 不進 Git。

## Vercel 部署

正式站：<https://token-territory-taiwan.vercel.app/>

既有 Vercel 專案已綁定 [kkklaugh/token-territory-taiwan](https://github.com/kkklaugh/token-territory-taiwan)。保留原正式站與 OAuth redirect，Production Branch 應為 `main`；框架 Vite、Build Command `npm run build`、Output Directory `dist`。每次更新 `main` 後，確認 Vercel deployment 的 Git commit SHA、部署狀態及正式網址；PR 的 preview 用於測試。

- Production：只使用既有正式 Supabase 專案的公開設定。
- Preview/dev：預設沙盒；如需測試登入，使用獨立測試 Supabase 專案及 OAuth redirect allowlist，勿在 preview 使用正式入帳。
- Vercel production env: `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`（公開 publishable／anon）。
- Supabase 自行保存 OAuth client secret、Edge Function service role。絕不能出現在 repo、瀏覽器打包檔、CI artifact、issue 或 PR。
- 不從 CI 自動上正式資料庫 migration。資料庫變動與應用程式部署分開審查。

## 資料庫變更

目前 SQL 保留部署順序與檔名，避免破壞既有測試。全新專案及歷史升級順序見 [supabase/README.md](../supabase/README.md)。新增 migration 時：
- 建立新 SQL 檔並寫明先決版本，不要覆寫已部署的舊 migration。
- 編寫 PGlite 測試（去重、並發、RLS、授權與金額邊界）。
- 先在測試資料庫驗證，再經維護者確認套用 production；非冪等 SQL 不得重複執行。
- 保留現有 auth identity、軍籍、火力池、駐軍、領地、戰報、歷史補給與去重基準。
- 若修復需要破壞性變更，先準備備份及回復方案，不能以直接清空資料庫代替修復。

## 回報與維護邊界

公開 repo 不等於公開資料庫。不提交實際玩家資料、OAuth access token、secret／service role、私人 log、對話、環境檔。發現漏洞時請勿把可利用細節或帳密放在公開 issue；先聯絡專案維護者。沙盒重置只影響當前瀏覽器。CLI/舊 ChatGPT 模式目前不提供正式入帳，不能為了除錯再對 production 開放。

地圖及人口資料來源見 [DATA_SOURCES.md](DATA_SOURCES.md)。
