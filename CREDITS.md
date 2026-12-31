# 素材與授權

AetherHand 程式碼採用 [MIT 授權](LICENSE)。標誌和圖示為手寫 SVG，安裝圖示由 [mark.svg](public/mark.svg) 轉出。投擲物、濺落模型、蛛絲與煙塵由 Three.js 建構。領域的黑洞、星空與地表以自製 GLSL 著色器和立體網格即時繪製。

[彈指、射絲與灰化音效](public/sfx)由本機 Audio Studio MCP 的 Stable Audio 3 生成，經剪輯與混音後由 Web Audio 播放。其餘提示音與備用音效由 Web Audio 即時合成。

## 試玩照片

[Sunset in Jiufen, Taiwan - July 2023](https://commons.wikimedia.org/wiki/File:Sunset_in_Jiufen,_Taiwan_-_July_2023.jpg)，攝影 Jun Jie Yam，採用 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)。[試玩照片](public/jiufen.jpg)為 Wikimedia Commons 提供的 1280 像素寬縮圖。網頁依視窗裁切並疊加介面和互動內容。[練習場景深度圖](public/jiufen-depth.png)由照片估算。[掌上選單截圖](docs/palm.jpg)、[完整選單截圖](docs/menu.jpg)及[無聲投擲示範](docs/throw.mp4)來自本程式照片模式，保留原照片授權。若分享含這張照片的試玩成果，請一併保留攝影、來源、授權與修改說明。

## 程式庫與模型

| 項目 | 來源與授權 |
| --- | --- |
| Three.js 0.188.0 | [three.js](https://github.com/mrdoob/three.js) · [MIT](public/licenses/three.txt) |
| MediaPipe Tasks Vision 1.5.0 | [Google AI Edge](https://github.com/google-ai-edge/mediapipe) · Apache-2.0。建置時從套件複製 [LICENSE](https://weileill.github.io/aetherhand/wasm/LICENSE) 與 [NOTICE](https://weileill.github.io/aetherhand/wasm/NOTICE) |
| Hand Landmarker v1 float16 | [Google 模型原檔](https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task) · [LiteRT 模型頁](https://huggingface.co/litert-community/MediaPipe-HandLandmarker-Full) · Apache-2.0 |
| EfficientDet-Lite0 int8 v1 | [Google 模型原檔](https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite0/int8/1/efficientdet_lite0.tflite) · [LiteRT 模型頁](https://huggingface.co/litert-community/MediaPipe-ObjectDetector-EfficientDet-Lite0) · [Apache-2.0](public/models/Apache-2.0.txt) |
| Depth Anything V2 Small | [原始模型](https://github.com/DepthAnything/Depth-Anything-V2) · [ONNX Community 量化版本](https://huggingface.co/onnx-community/depth-anything-v2-small/blob/4472b7362082ad9968fee890ca0f1e5aca36b93d/onnx/model_quantized.onnx) · [Apache-2.0](public/models/Apache-2.0.txt) |
| ONNX Runtime Web 1.31.1 | [Microsoft](https://github.com/microsoft/onnxruntime/tree/v1.31.1/js/web) · [MIT](public/models/onnxruntime.LICENSE.txt) · [第三方授權](public/models/onnxruntime.NOTICES.txt) |
| Figtree | [The Figtree Project Authors](https://github.com/erikdkennedy/figtree) · [SIL OFL 1.1](public/fonts/OFL.txt) |

三個模型均以原始檔案內容隨附。[建置程式](scripts/assets.mjs)記錄並核對每一份的 SHA-256。

本機驗證另使用 Google MediaPipe 的 [pointing_up](https://storage.googleapis.com/mediapipe-assets/pointing_up.jpg) 和 [fist](https://storage.googleapis.com/mediapipe-assets/fist.jpg) 測試影像、MixPG 的 [Right hand front](https://commons.wikimedia.org/wiki/File:Right_hand_front.jpg) 和 [Right hand back](https://commons.wikimedia.org/wiki/File:Right_hand_back.jpg)（[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)）與 Steven H. Keys 的 [OK Sign](https://commons.wikimedia.org/wiki/File:OK_Sign.jpg)（Cheeser1 調整背景，[CC BY 2.5](https://creativecommons.org/licenses/by/2.5/)）。照片經縮放、平移、旋轉、鏡像或切換，供模擬鏡頭辨識時序。這些照片及其衍生測試影片不隨程式發佈。
