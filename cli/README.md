# Token 疆域戰 CLI 同步（歷史原型）

**已停用於正式戰局。** v0.5 起改由 GitHub 官方貢獻統計補給；以下為舊版操作紀錄，非目前使用說明。請使用根目錄 README 的正式同步流程。

需要 Node.js 20 以上。不必 npm install。解壓後在包含 cli/ 資料夾的位置開啟終端機。
1. 在正式網頁使用 Google 登入並按「同步 Token」→「產生短期同步 Token」。
2. 複製網頁提供的 node cli/bin.mjs 指令。在有 Codex CLI、Claude Code 或 Gemini CLI 本機紀錄的電腦執行。
3. 手機使用相同 Google 帳號即可看到同一火力池。不要分享短期同步 Token，15 分鐘自動過期。
4. `node cli/bin.mjs --dry-run` 可先檢查本機統計；不會上傳對話內容、程式碼或原始 log。
CLI 僅上傳日期、匿名 device ID、工具、模型及當日累計用量。CLI 上傳為自報統計，並非供應商簽章認證。
