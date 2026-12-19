# 資料來源與標註

## 縣市行政區界線

原始 TopoJSON：g0v/twgeojson，`json/twCounty2010merge.topo.json`。

- 固定版本：https://github.com/g0v/twgeojson/blob/85212c5cff73b706730e624024120b134c15f861/json/twCounty2010merge.topo.json
- 本專案 `src/data/source-counties.topo.json` Git blob SHA：`596ad18b68018467db7ec34dbcc0affa80dfd0b2`，與上述來源一致。
- 授權：上游 [README](https://github.com/g0v/twgeojson#cc0-10-universal) 標示 [CC0 1.0 Universal](https://creativecommons.org/publicdomain/zero/1.0/)。
- 本專案將其轉換為 GeoJSON（縣市 ID、繁中名稱、行政層級），以簡化邊界及離島分圖呈現。地圖是遊戲示意，不是測量或法律行政區界定依據。

## 鄉鎮市區界線（v0.7.0 沙盒）
- [taiwan-atlas](https://github.com/dkaoster/taiwan-atlas) npm 固定版本 2021.9.20，檔案 towns-10t.json；圖資源自內政部鄉鎮市區界線。套件 MIT 授權見 [授權文件](TAIWAN_ATLAS_LICENSE.txt)。
- 368 個鄉鎮市區以原始 TOWNCODE 建立唯一 ID（t- 前綴），縣市 ID 對應至既有 22 縣市。依共享且非零長度弧線建立 960 組無向鄰接關係，不將隔海或角點接觸算成鄰接。
- 以共享弧線簡化及 delta 編碼生成 `township-shapes.json`，維持拓撲；`townships.json` 保存名稱、parent_id、人口估算、中立防禦及鄰接 ID。非測量／法律界線。重製方式見 `scripts/build-townships.py`。
- 目前沙盒人口與初始防禦為 2025/12 原縣市總人口及防禦平均分配，**不是各鄉鎮戶籍人口**，介面已標明估算。

## 人口

`src/data/counties.json` 使用 2025 年 12 月底戶籍人口作為中立防禦基礎（人口 / 1000 進位，最低 500）。人口為公開統計，非個人資料。

- 資料發布機關：內政部戶政司，[人口統計](https://www.ris.gov.tw/app/portal/346)。
- 核對參考：[行政院公布的 114 年底各縣市人口數](https://www.ey.gov.tw/File/F08E2B13071AEAC2?A=C#page=1)（表 32，人口資料來源註記內政部戶政司）。
- 使用固定歷史快照以維持版本一致；更新時應先決定是否同步調整防禦值，不直接覆蓋已開始的正式戰局。

## 其他

第三方套件依各自授權。上述資料授權與來源標註不授權本專案原創程式碼的第三方使用；程式碼授權由維護者另行決定。
