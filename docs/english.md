# AetherHand

[Play in a browser](https://weileill.github.io/aetherhand/) · [Watch the 15-second showcase](https://weileill.github.io/aetherhand/aetherhand.mp4) · [繁體中文](../README.md)

Choose a spell on the bottom rail, or use 1–6 or the arrow keys. Click or drag on the sky to try the effect. The interface is in Traditional Chinese.

Click 啟動相機 to open the camera consent screen. The model processes the camera image locally. MediaPipe sends performance and usage metrics to Google as described in the [MediaPipe privacy notice](https://github.com/google-ai-edge/mediapipe#privacy-notice). Preview mode works without the camera or model.

| Spell | Gesture |
| --- | --- |
| Arc Lightning | Hold a fist briefly, then open your fingers quickly. |
| Rift Slash | Hold your fingers and thumb together, then swipe sideways like a knife. |
| Hex Aegis | Show the camera an open palm with fingers spread. Hold for 0.3 seconds. |
| Elemental Core | Cup your hand around an imaginary ball. Clench to implode, or open and push forward. |
| Astral Sigil | Trace a circle with your index finger, then a triangle, bolt or star inside. Pause briefly after each stroke. Push an open hand toward the camera to release. |
| Aether Link | Hold the index and middle fingers together, then swipe down. Point and pinch to pick an element or tap it. |
| Record | Hold a thumbs-up for a second. Lower and repeat to stop. Save before closing. |

Move your hands out of view for 1.5 seconds to clear the scene. For softer light, enable 柔和模式 in settings. Camera tracking needs HTTPS or localhost. Use Node.js 26, `npm ci`, then `npm run dev` for local development.
