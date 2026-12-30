# AetherHand

用手勢在鏡頭前放電、切開空間，或親手畫一道法陣。

**[開啟網頁試玩](https://weileill.github.io/aetherhand/)**　·　[觀看 15 秒招式展示](https://weileill.github.io/aetherhand/aetherhand.mp4)　·　[English](docs/english.md)

[![指間雷電，一道道藍白電弧在手套的五個指尖之間跳動](docs/preview.jpg)](https://weileill.github.io/aetherhand/)

## 第一招

打開網頁就能預覽。點選底部招式，在天空點按或拖曳。也可用鍵盤 1–6 或左右鍵切換。影片展示的是免相機模式。

要用手勢，點「啟動相機」，閱讀說明後允許鏡頭。讓整隻手入鏡，**掌心朝向鏡頭，張開五指，停一下**，六角護盾就會展開。放下手離開畫面 1.5 秒或點清除按鈕即可清場。設定中的「柔和模式」可降低強光與閃動。

| 招式 | 怎麼做 | 接著試試 |
| --- | --- | --- |
| 指間雷電 | 握拳稍停，在 0.2 秒內張開手 | 移動手指，觀察電弧分岔 |
| 空間切割 | 五指併攏，拇指貼掌，像手刀般向側面快揮 | 不同角度連切三刀 |
| 六角護盾 | 掌心朝向鏡頭，五指分開停 0.3 秒 | 點盾面讓漣漪從受擊處擴散 |
| 元素球 | 五指半彎像抓球，保持 0.3 秒 | 握拳引爆，或張掌往鏡頭推 |
| 畫陣詠唱 | 伸出食指畫完整的圓 | 圓內再畫三角、閃電或五芒星，每筆結束稍停。最多三層，張掌推向鏡頭釋放 |
| 系統降臨 | 食指與中指併攏，停一下再往下劃 | 指向元素並捏合，或點擊選擇。橫揮張掌收起 |
| 倒數錄影 | 對鏡頭比讚停一秒，或按錄影鍵 | 倒數三秒後錄製，放下再比讚即可停止。最長 30 秒 |

所有招式在相機模式都能直接觸發。手持模式追蹤一隻手。立架模式可追蹤兩隻手，施法時維持同一隻主手。選單中的炎、冰、雷、風、光會切換元素球的色彩。雙手拔刀與連段仍在後續規畫中。

## 相機與隱私

請以 HTTPS 或 localhost 開啟，瀏覽器需支援 WebGL 2、Worker 與 OffscreenCanvas。第一次預覽不會要求鏡頭或下載手部模型。首次同意啟動相機並完成模型快取後，可以在同一瀏覽器離線使用。網站更新或瀏覽器清除快取後，可能要重新連線一次。

影像在裝置端處理。MediaPipe Tasks 會將效能及使用量指標傳送至 Google，詳見 [MediaPipe 隱私聲明](https://github.com/google-ai-edge/mediapipe#privacy-notice)。切到背景會停止相機，回來後需重新開啟。錄影僅包含畫布和特效音，介面按鈕、選單文字和麥克風都不會錄入。請在關閉預覽前儲存影片，分享功能視瀏覽器支援而定。

## 在本機開發

使用 Node.js 26 和 npm。模型隨版本庫提供，開發及建置前會校驗模型，並從鎖定的套件複製 WASM。

```sh
npm ci
npm run dev
```

手機測試請使用上方 HTTPS 試玩連結。要跑本機版本，可在 Android USB 偵錯連線時執行 `adb reverse tcp:5173 tcp:5173`，再以手機開啟 `http://localhost:5173/`。

```sh
npm test
npm run build
npx playwright install chromium
npm run test:e2e
npm run preview
```

Playwright 預設使用 Chromium 的模擬鏡頭，不會讀取實體鏡頭。若指定環境變數 `AETHERHAND_Y4M` 為以張掌為主體的本機 YUV4MPEG2 影片路徑，會進一步要求實際觸發護盾。也可用 `AETHERHAND_BROWSER=chrome` 指定本機 Chrome。請不要提交個人相機影像。

## 實作與驗收

`src/camera` 用三個緩衝區保留顯示中、推論中與最新一張影格。Worker 回傳關節點時，`src/render/layout.ts` 按同一張影格的鏡像與裁切投影到螢幕。`src/hand` 與 `src/gesture` 分別處理手的身分、One Euro 濾波、姿勢與時序判定。門檻在 [招式表](spells/default.json)。

`effects/` 收錄六招的幾何或 GLSL。Three.js 負責合成相機、空間切割、法陣、電弧與碎片。Web Audio 即時合成聲音，錄影可沿用同一條音軌。預覽與相機共用渲染器，預覽的手套錨點來自插畫。

目前以 CPU 執行追蹤，渲染目標 60 FPS，依持續負載調整像素比。設定可顯示推論時間、擷取到結果的時間與 FPS。已用桌機 Chrome、模擬鏡頭、張掌影像及合成關節序列測試。Android 與 iPhone 的長時間效能、真人動態誤觸率和前後鏡頭切換仍待真機驗證。

推送至 main 時，GitHub Actions 執行手勢測試、型別檢查、正式建置與瀏覽器測試，成功後部署至 GitHub Pages。

[MIT 授權](LICENSE)　·　[素材與第三方元件](CREDITS.md)
