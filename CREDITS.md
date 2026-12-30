# 素材與第三方元件

本倉庫沿用 [MIT](LICENSE)。手勢引擎、圖示、玻璃介面、著色器和程序化音效為本專案製作。預覽圖與 15 秒影片均取自本專案的免相機模式。沒有收錄外部遊戲的角色、模型、介面、配樂或音效。

| 項目 | 來源與授權說明 |
| --- | --- |
| 星空、手套、裂縫星雲 | 透過內建 ImageGen 產生原創圖像，轉為 WebP。見 [素材與提示詞](docs/art.md) |
| Three.js 0.188.0 | [three.js](https://github.com/mrdoob/three.js) · [MIT](public/licenses/three.txt) |
| MediaPipe Tasks Vision 1.5.0 | [Google AI Edge](https://github.com/google-ai-edge/mediapipe) · Apache-2.0。建置時從套件複製 [LICENSE](https://weileill.github.io/aetherhand/wasm/LICENSE) 與 [NOTICE](https://weileill.github.io/aetherhand/wasm/NOTICE) |
| Hand Landmarker v1 float16 | [Google 模型原檔](https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task) · [LiteRT 模型頁](https://huggingface.co/litert-community/MediaPipe-HandLandmarker-Full) · Apache-2.0 |
| Figtree | [The Figtree Project Authors](https://github.com/erikdkennedy/figtree) · [SIL OFL 1.1](public/fonts/OFL.txt) |
| Noto Serif TC | [Google Fonts](https://fonts.google.com/noto/specimen/Noto+Serif+TC) 提供標題字元子集 · [SIL OFL 1.1](public/fonts/NotoSerifTC-OFL.txt) |

模型 SHA-256 為 `fbc2a30080c3c557093b5ddfc334698132eb341044ccee322ccf8bcf3607cde1`。

整合測試曾在本機將 MixPG 的 [Right hand front](https://commons.wikimedia.org/wiki/File:Right_hand_front.jpg)（[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)）縮放置中並轉成短片，供模擬鏡頭辨識。該圖、測試片與畫面截圖均不隨此專案發佈。
