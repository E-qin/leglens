# Third-party notices

## MediaPipe

LegLens 使用 `@mediapipe/tasks-vision` 与 MediaPipe Pose Landmarker Lite。MediaPipe 源代码由 Google 提供，仓库声明使用 Apache License 2.0。

- 源代码：https://github.com/google-ai-edge/mediapipe
- 许可证：https://github.com/google-ai-edge/mediapipe/blob/master/LICENSE
- Pose 文档：https://github.com/google-ai-edge/mediapipe/blob/master/docs/solutions/pose.md
- 模型来源：`scripts/download-model.mjs` 中锁定的 Google 官方 URL 与 SHA-256。

姿态模型二进制不提交到本仓库。使用者需自行审查当前模型条款与适用性。

## React, Vite and Vitest

本项目的 npm 依赖各自适用其上游许可证。发行或再分发时请使用 lockfile 生成完整的许可证清单。
