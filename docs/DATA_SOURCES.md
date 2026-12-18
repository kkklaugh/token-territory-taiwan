# 資料來源與標註

## 縣市行政區界線

原始 TopoJSON：g0v/twgeojson，`json/twCounty2010merge.topo.json`。

- 固定版本：https://github.com/g0v/twgeojson/blob/85212c5cff73b706730e624024120b134c15f861/json/twCounty2010merge.topo.json
- 本專案 `src/data/source-counties.topo.json` Git blob SHA：`596ad18b68018467db7ec34dbcc0affa80dfd0b2`，與上述來源一致。
- 授權：上游 [README](https://github.com/g0v/twgeojson#cc0-10-universal) 標示 [CC0 1.0 Universal](https://creativecommons.org/publicdomain/zero/1.0/)。
- 本專案將其轉換為 GeoJSON（縣市 ID、繁中名稱、行政層級），以簡化邊界及離島分圖呈現。地圖是遊戲示意，不是測量或法律行政區界定依據。

## 人口

`src/data/counties.json` 使用 2025 年 12 月底戶籍人口作為中立防禦基礎（人口 / 1000 進位，最低 500）。人口為公開統計，非個人資料。

- 資料發布機關：內政部戶政司，[人口統計](https://www.ris.gov.tw/app/portal/346)。
- 核對參考：[行政院公布的 114 年底各縣市人口數](https://www.ey.gov.tw/File/F08E2B13071AEAC2?A=C#page=1)（表 32，人口資料來源註記內政部戶政司）。
- 使用固定歷史快照以維持版本一致；更新時應先決定是否同步調整防禦值，不直接覆蓋已開始的正式戰局。

## 其他

第三方套件依各自授權。上述資料授權與來源標註不授權本專案原創程式碼的第三方使用；程式碼授權由維護者另行決定。
