# 素材與第三方元件

AetherHand 採用 [MIT 授權](LICENSE)。機器人、玩具與籃子由程式建立幾何和材質，標誌與介面圖示使用手寫 SVG。安裝圖示由 [mark.svg](public/mark.svg) 轉出。README 的展示圖是瀏覽器實際畫面。操作音由 Web Audio 即時合成。

| 項目 | 來源與授權 |
| --- | --- |
| Three.js 0.188.0 | [three.js](https://github.com/mrdoob/three.js) · [MIT](public/licenses/three.txt) |
| cannon-es 0.20.0 | [pmndrs/cannon-es](https://github.com/pmndrs/cannon-es) · [MIT](public/licenses/cannon-es.txt) |
| MediaPipe Tasks Vision 1.5.0 | [Google AI Edge](https://github.com/google-ai-edge/mediapipe) · Apache-2.0。建置時從套件複製 [LICENSE](https://weileill.github.io/aetherhand/wasm/LICENSE) 與 [NOTICE](https://weileill.github.io/aetherhand/wasm/NOTICE) |
| Hand Landmarker v1 float16 | [Google 模型原檔](https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task) · [LiteRT 模型頁](https://huggingface.co/litert-community/MediaPipe-HandLandmarker-Full) · Apache-2.0 |
| Figtree | [The Figtree Project Authors](https://github.com/erikdkennedy/figtree) · [SIL OFL 1.1](public/fonts/OFL.txt) |

模型 SHA-256 為 `fbc2a30080c3c557093b5ddfc334698132eb341044ccee322ccf8bcf3607cde1`。

本機手勢測試曾使用 Google MediaPipe 的 [pointing_up 測試影像](https://storage.googleapis.com/mediapipe-assets/pointing_up.jpg) 製成上下移動的模擬鏡頭輸入。該影像與測試片均未包含在倉庫或部署內容中。
