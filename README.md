# AetherHand

[開啟後鏡頭試玩](https://weileill.github.io/aetherhand/) · [彩墨投擲實錄](docs/throw.mp4) · [素材與授權](CREDITS.md)

一手拿手機，另一隻手放在後鏡頭前。掌心朝上撈起一捧水，對準眼前的人或物，向前甩腕。水在空中拉開、破成水滴，碰到直立表面就往下流。也能捏出冰晶、彩墨，或把剛畫好的立體物件投出去。

![在九份夕陽試玩背景上以食指上滑開啟浮動選單](docs/menu.jpg)

選單截圖與實錄使用 Jun Jie Yam 的[九份夕陽實拍照](https://commons.wikimedia.org/wiki/File:Sunset_in_Jiufen,_Taiwan_-_July_2023.jpg)作為練習場景，依畫面裁切並疊加即時繪製內容。[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)

## 第一次投擲

1. 按「開啟後鏡頭」。只會要求後鏡頭，找不到時可以選擇其他鏡頭或照片試玩。想切換到前鏡頭可按右上角的切換圖示。
2. 讓手腕和手指都出現在鏡頭裡。只伸食指、其餘手指收起，快速往上滑。指向「實景投擲」，捏合拇指與食指選取。鬆開，再指向潑水、冰晶、彩墨或便便，捏一下裝備。
3. 選潑水時，手指微彎併攏，掌心朝上從下方撈起。看到水後對準目標，手腕快速向前甩。慢慢翻回手背可放掉手上的水。其他物件用拇指與食指捏住，稍微留縫也可以。小幅搓動能放大，向前甩或鬆指就能投出。
4. 要回放時，先裝備物件，再從選單選「錄製短片」。倒數三秒後開始，最長十秒，也能按「停止錄影」提前結束。影片只包含實景與虛擬物件或筆跡，無聲、無控制列。

**觸控與滑鼠**　從螢幕底部上滑，或按鍵盤 ↑ 開選單。長按畫面後拖曳，鬆開投出。鍵盤 ↑ ↓ 可選工具，Enter 確認，Esc 返回。沒有後鏡頭時可在首頁選「用照片試玩」。

## 其他工具

| 功能 | 用法 |
| --- | --- |
| 手繪造物 | 選色並捏合畫出封閉輪廓，鬆手後自動裝備。近圓會成球，其他輪廓會形成帶圓角的立體模型。再捏一次就能丟，最新作品可匯出 GLB。 |
| 空中畫筆 | 捏合移動畫線，鬆手收筆。支援六色、粗細、復原及清除。 |
| 測量距離 | 先沿一段已知長度畫線，按「校正量尺」輸入公分，再量同一平面的另一段距離。可拖曳端點。建議定格後測量，換鏡頭、視角或畫面尺寸後請重新校正。 |
| 畫面截圖 | 儲存包含 3D 物件、筆跡或量尺的 PNG。 |
| 相機拍照 | 倒數三秒，拍攝純相機影像。點數字可以取消。 |
| 錄製短片 | 錄製目前工具的操作結果。視瀏覽器支援儲存 MP4 或 WebM，也可以用系統分享面板傳送。 |

定格畫面時背景會停住，手勢追蹤仍在運作。造物與筆跡只保留在當次頁面，重新整理前請先儲存。

## 如何把物件留在實景中

[手勢引擎](src/gesture/index.ts)以拇指和食指中點抓取，短暫失去手指時會暫停更新，避免憑空投出。長時間失去手後會取消當次抓取。重新保持捏姿就能再抓。[撈水判定](src/gesture/water.ts)另外看四指彎曲、掌面方向、手腕翻轉速度與指尖縮短幅度。

[物件辨識](src/tracking/objects.worker.ts)用 EfficientDet-Lite0 找出畫面中的人與常見物件。[單眼估深](src/tracking/depth.worker.ts)用 Depth Anything V2 Small 推算近物與背景的相對距離。兩者獨立在背景執行，排除握物的手和手臂，影像變化太大時會捨棄舊深度圖。準星出現四角表示辨識到物件，完整內圈表示有可用的表面估計，缺口內圈則表示沿預估方向投擲。

[投擲模擬](src/game/flight.ts)依抓取點最近的移動和掌幅變化計算方向與速度。[碰撞判定](src/game/contact.ts)沿重力拋物線取樣深度圖，遇上較近的障礙物就提早落下。表面斜率會改變濺落方向。[遮擋網格](src/render/depth-mask.ts)讓近物遮住較遠的物件，手掌也能擋住上一潑的水痕。

[水的模擬](src/models/fluid.ts)用每秒 120 個固定時間步進，計算晃動、水膜拉伸、斷裂與水滴飛行。撞擊時一部分水量變成飛濺，另一部分進入局部平面上的薄膜，受重力與阻尼影響流動。[水面材質](src/models/water.ts)在即時相機影像上計算折射和高光。

鬆手時，[追蹤器](src/tracking/anchors.ts)在準星附近取樣多個小區塊。接下來幾秒會比對影像亮度紋理，估算局部位置及縮放，讓命中痕跡隨目標移動。可同時保留四個落點，約六秒後淡出。找不到可靠紋理時會保留最後的位置。

**使用限制**　網頁以後鏡頭影像估算相對深度，未讀取 iPhone LiDAR，無法量出準確公尺數或建立完整房間模型。水膜只沿落點附近的切平面流動，無法沿整件衣物的褶皺流動。辨識到人時只使用位置與大小，不會辨識身分。對準衣服圖案、牆面接縫等細節較穩定。純色、玻璃、快速甩鏡或長時間遮擋容易讓落點偏移。原生深度資料可參考 [Apple ARKit sceneDepth](https://developer.apple.com/documentation/arkit/arframe/scenedepth)，瀏覽器支援度見 [WebXR 深度介面](https://developer.mozilla.org/en-US/docs/Web/API/XRFrame/getDepthInformation#browser_compatibility)。

## 相機與隱私

請使用 HTTPS 或 localhost。瀏覽器需支援 WebGL 2。手勢還需要相機權限、Worker 和 OffscreenCanvas。第一次開啟相機才會載入手部模型。實景投擲另外在背景載入約 47 MB 的模型與運算程式，照片試玩不載入這些檔案。若深度或物件模型未就緒，仍可用手勢和影像追蹤投擲。完整快取後，同一瀏覽器可離線使用。網站更新或清除快取後需要再次連線。

AetherHand 在裝置上處理影格，不上傳相機影像，不要求麥克風權限。MediaPipe Tasks 會將效能及使用量指標傳送給 Google，詳見 [MediaPipe 隱私說明](https://github.com/google-ai-edge/mediapipe#privacy-notice)。離開分頁會停止相機並取消進行中的錄影。照片和影片先在本機預覽，由你決定是否下載或分享。

## 本機執行與驗證

使用 Node.js 26 和 npm。

```sh
npm ci
npm run dev
```

正式建置會檢查型別與三個模型的 SHA-256，並產生可部署至子路徑的離線網站。

```sh
npm test
npm run build
npx playwright install chromium
npm run test:e2e
```

Playwright 預設使用 Chromium 模擬鏡頭。可設 `AETHERHAND_BROWSER=chrome` 使用電腦上的 Chrome，或設 `AETHERHAND_BASE` 指定網站。另可設 `AETHERHAND_Y4M` 指向拍有食指上滑的 Y4M 影片。若測試片為捏合後放開的動作，請一併設 `AETHERHAND_PINCH=1`。倉庫不包含手勢測試照片及測試影片。

GitHub Actions 會在 main 更新時執行測試。通過後自動發佈到 GitHub Pages。
