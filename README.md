# Token 疆域戰｜GitHub Territory: Taiwan

以 GitHub Commit 和 Pull Request 貢獻轉換虛擬火力，在台灣 22 縣市地圖上與四軍玩家共同攻佔及增援領地。支援電腦與手機，不必提供 AI API Key。

**[正式戰局](https://token-territory-taiwan.vercel.app/)** ｜目前版本：v0.7.0 ｜ [更新紀錄](CHANGELOG.md) ｜ [維護指南](docs/MAINTAINER.md)

本遊戲為虛構領地競賽，陣營名稱僅供遊戲角色扮演。

## 鄉鎮市區預覽（第一階段）
- 正式戰局維持 22 縣市，沙盒已支援 368 鄉鎮市區；兩種模式皆可使用滾輪、拖曳、雙指縮放、定位與全臺視野重設。
- 舊沙盒既有各軍駐軍平均分配至同縣市下屬行政區，按官方代碼順序分配餘額，保留原領主、所有已部署 FP、玩家後備、補給、簽到及歷史戰報。
- 沙盒測試規則：鄰接本軍領地，新投入 FP 轉成 125% 有效駐軍（最低所需投入約少 20%）；所有陸地鄰區均被其他軍控制，轉成 50% 有效駐軍（最低投入翻倍）；無鄰接／混合中立則正常；己方增援按 100%。有效駐軍仍以總量判定佔領；小數捨去，避免拆單洗火力。
- 鄉鎮人口暫依縣市人口均分估算、初始防禦同樣按縣市均分（保留原總難度）；正式移轉前可改為最新戶政人口。
- 正式遷移與增量同步將分階段進行，請見 [擴展計畫](docs/TOWNSHIP_ROLLOUT.md)。

## 補給與戰鬥
- 每日簽到：臺灣時間每日 00:00 換日，前一日有首次加入、報到／領取、進攻／增援或成功 GitHub 同步即可領取 500 FP；無昨日活動可先報到，隔天領取。獎勵與 GitHub 補給分開計算，不可補領錯過日期。伺服器以玩家列鎖及玩家／日期唯一鍵去重。
- GitHub 官方 GraphQL 的 Commit / PR 貢獻計數：100 FP / commit、500 FP / PR。
- 首次同步以 GitHub 官方 API 按 365 日區間加總可取得的歷年 Commit、PR，包含今日，依原倍率一次入帳、不受每日上限限制。舊玩家扣除所有已領取 GitHub 火力，已花費也會扣除；其餘不倒扣既有火力。後續僅認列首次同步後新增的貢獻，可補領最近七天 UTC 日期。僅讀取數量，不請求 repo 權限或程式碼；GitHub 貢獻圖條件與延遲適用。PR 指 GitHub 認列的開啟 PR，不限合併。
- 相同 GitHub 數字 ID 全站僅能綁定一名玩家。各日期兩種數量分別保存最高值，已認列不再入帳，下降不倒扣。每日最多 10,000 FP；30 秒同步冷卻。資料驗證與入帳由 Edge Function + PostgreSQL 交易完成，前端不能自填正式數量。
- Google 舊玩家保留軍籍，從「同步貢獻」綁定 GitHub；新玩家直接 GitHub 登入，初次隨機分至國冥軍（藍）、冥眾軍（白）、民禁軍（綠）、共殘軍（紅）。
- 投入火力永久計入本軍在該縣市駐軍；中立達門檻、敵區嚴格超越領先軍才佔領，平手維持現任。4 軍總量決定領地。伺服器以交易、列鎖與 request UUID 確保扣款及戰局一致。
- 遊戲原有 Token 歷史、玩家與領地保留；不再提供新 Token/CLI/Profile 入帳。舊程式僅為歷史測試保留。
- GitHub 活動可能被刻意刷 commit/PR；官方數據不等於高品質貢獻。每日上限減輕濫用但非完整反作弊。公開／可見貢獻才可辨識，不保證私人 repo 或尚未被 GitHub 認列的提交。
- 桌面單頁戰略儀表板：適應瀏覽器可視高度，火力面板及地圖固定，長列表局部捲動；手機保留頁面垂直捲動。
- 地圖情報：四軍後備火力、全部縣市駐軍、部署率、領地／人口控制率、熱門／激戰區與今日補給／進攻／易主。領地、軍力熱圖、戰況三種視圖不改變遊戲判定。
- 統計沿用雲端快照（最多 200 名玩家、30 筆戰報、20 筆補給）。超過容量時相應數值標記下限；今日依臺灣日期、新增軍火按實際入帳日計算，含首次歷史補給。
- 支援手機地圖選取、投入滑桿、最低佔領快捷鍵、出征軌跡、衝擊波、領地換色、戰報及 reduced-motion。沙盒測試獨立於正式資料庫。

## 執行
Node.js 22+：
```sh
npm ci
npm run dev
npm test
npm run build
```
預設 dev / 本地獨立 HTML 為沙盒；正式版使用 Vercel + Supabase。測試與 build 不需要任一正式金鑰。

安裝完成後在終端機輸出的 localhost 網址開啟沙盒，選擇「同步貢獻」→「模擬歷史補給」，立即測試進攻。獨立 HTML 位於 `dist/token-territory-preview.html`。
正式部署：Vercel 設置 SUPABASE_URL、SUPABASE_PUBLISHABLE_KEY（只能是 publishable/anon key），build command npm run build、output dist。
本地正式模式需在 .env.local 設置上述變數及 VITE_TERRITORY_CLOUD=1；Edge Function CORS 及 OAuth redirect 必須另配置本機 URL。

## Supabase 初始化 / 升級
全新專案依序執行 supabase/schema.sql、profile_sync.sql、profile_mvp_no_bio.sql、github_supply.sql、github_lifetime.sql、daily_checkin.sql。已有 v0.5.1–v0.6.0 只需執行 daily_checkin.sql；v0.5.0 依序執行 github_lifetime.sql、daily_checkin.sql；v0.4.1 依序執行 github_supply.sql、github_lifetime.sql、daily_checkin.sql。完成後部署 supabase/functions/github-sync/index.ts 及 github.ts（同資料夾）。Edge function 在函式體驗證玩家 JWT via auth.getUser，使用 service role 僅伺服器入帳，不接受「數量／玩家 ID」作為請求欄位。
既有 Google provider 維持；GitHub OAuth App 的 Homepage URL 為正式網址，callback URL 為 https://<project-ref>.supabase.co/auth/v1/callback。Client ID / Client Secret 直接輸入 Supabase Auth GitHub provider，啟用 manual identity linking。不要將秘密寫入程式碼。Site URL / redirect allowlist 保留正式域名及 /?github=1（如有需要），只允許自己的網域。
使用 Supabase JS PKCE OAuth；不額外儲存 GitHub provider token、不把 token 寫入 DB 或日誌。Supabase Auth session 可能持有 provider token，重新登入或 token 失效時重新授權即可。

## 目錄
- src/data：行政區資料、地圖投影、GeoJSON
- src/components：地圖、戰略情報、GitHub 補給及版本公告
- src/game：雲端介面、型別、沙盒儲存
- shared：戰鬥及沙盒 GitHub 規則
- supabase：歷史 schema、升級 SQL、GitHub Edge Function
- api/config.mjs：公開設定；api/sync.mjs：舊 CLI 410
- tests：遊戲規則、PGlite SQL 整合，以及模擬 GitHub API 測試
- cli、server、歷史 profile/chatgpt 元件：過去版本測試保留，v0.5 介面不使用。

## 維護與合作

- 使用 Git branch + PR，每次透過 GitHub Actions 自動執行測試與建置；細節見 [維護指南](docs/MAINTAINER.md)。
- 每次升級記錄於 [CHANGELOG](CHANGELOG.md)；SQL 版本及部署順序見 [Supabase 文件](supabase/README.md)。
- 地圖、人口來源及第三方資料授權見 [資料來源](docs/DATA_SOURCES.md)。
- 僅公開程式碼與 schema，不含玩家資料、秘密金鑰或正式環境變數。
- 原創程式碼尚未選定開源授權；公開原始碼不代表已授予任意重製、修改或散布的授權。第三方資料仍依其原授權。
