# LegLens · 原腿镜

https://github.com/E-qin/leglens

LegLens 是一个浏览器端实验性工具：对全身图片或短视频估计“腿部纵向拉伸风险”，给出可解释的几何信号，并提供可调强度的局部逆向形变。图片和视频本体不上传到 LegLens 服务器。

> 重要：这是风险初筛，不是图像取证、“P 图鉴定”或人体评价工具。广角透视、低机位、姿势、遮挡和天生比例都可能造成误报。

## 已实现

- 图片：33 人体关键点、二维/三维比例对照、风险证据、局部几何校准、前后对比与 PNG 下载。
- 视频 Beta：约 2 FPS 抽帧、时序风险聚合、风险时间线、实时 Canvas 校准预览与 WebM 导出。
- 本地优先：MediaPipe 姿态推理、分析、像素形变和视频录制均在浏览器中进行。

## 快速开始

需要 Node.js 22.18 或更高版本（测试使用 Node.js 内置 TypeScript 执行能力）。

```bash
npm install
npm run download:model
npm run dev
```

首次运行会下载官方 `pose_landmarker_lite.task` 模型并校验 SHA-256；MediaPipe WASM 会从已安装的 npm 包复制到本地静态目录。应用运行时不依赖公网 CDN。

生产构建与验证：

```bash
npm run check
```

可选的已知形变正例生成（只能使用你有权处理的测试图片）：

```bash
python3 -m pip install -r requirements-test.txt
python3 scripts/make-synthetic-stretch.py input.png stretched.png --hip-line 0.46 --factor 1.35
```

## 当前合成烟测

| 样本 | 图片风险 | 视频风险 | 观察 |
|---|---:|---:|---|
| 未拉伸的生成式成年人全身像 | 0 | 0 | 二维/三维残差 0.3%，视频 0% 可疑帧 |
| 同一张图的 35% 下半身纵向合成拉伸 | 63 | 73 | 二维/三维残差 6.2%，视频 100% 可疑帧，建议校准 6% |

这是一对功能烟测，只证明当前流程能区分该合成正负例，不代表准确率、泛化性或真实人群阈值。

## 判断逻辑

单帧中同时计算画面坐标下的腿/躯干、腿/髋宽比，以及 MediaPipe 三维世界关键点中的同类比值。当二维投影相对三维先验持续变长时，风险上升：

```text
torso_factor = ratio_2d(leg / torso) / ratio_3d(leg / torso)
hip_factor   = ratio_2d(leg / hip_width) / ratio_3d(leg / hip_width)
stretch      = clamp(0.72 * torso_factor + 0.28 * hip_factor, 0.72, 1.45)
```

分数还会受关键点可见度和左右腿姿态差异抑制。当前合成标定 v0.2 把 1.5%–9% 的二维/三维残差映射到 0–100 原始风险；这不是经过真实人群标定的阈值。视频使用有效帧分数的 P80 与中位数组合，避免单帧动作峰值直接主导结论。详见 [docs/ALGORITHM.md](docs/ALGORITHM.md)。

## 还原语义

“还原”在本项目中是受姿态关键点约束的局部几何校准，不是恢复丢失像素，也不能证明某个校准强度就是“真实原图”。默认建议值最高受限，用户可保留 0% 的未处理版本。

## 项目结构

```text
src/analysis.ts       比例、可见度、风险和 ROI
src/analysis.test.ts  Node.js 内置测试的合成几何用例
src/pose.ts           MediaPipe IMAGE / VIDEO 推理
src/warp.ts           图片平滑局部逆向形变
src/video.ts          抽帧、时序聚合和视频帧校准
src/VideoLab.tsx      视频 Beta UI 与 WebM 录制
scripts/              模型下载校验和 WASM 资产准备
```

## 当前边界

- 只支持单人为主、肩/髋/膝/踝大部分可见的素材。
- 视频 Beta 限 30 秒、90MB；导出按原时长实时运行，音频保留取决于浏览器 `captureStream` 支持。
- 快速转身、遮挡、镜头切换与剪辑变速会导致抖动；当前还没有光流或分割边界约束。
- MediaPipe 的开源代码为 Apache-2.0；姿态模型不在本仓库再分发，使用前请自行核对官方模型条款。

## 路线图

MVP 之后的优先项是：同一人原图/修图成对数据集、镜头透视标定、髋部与背景分割、时序 ROI 平滑、MP4/H.264 导出以及移动端性能基准。详见 [docs/ROADMAP.md](docs/ROADMAP.md)。

## 贡献与安全

请阅读 [CONTRIBUTING.md](CONTRIBUTING.md) 和 [SECURITY.md](SECURITY.md)。如果贡献数据或评测结果，请确保拥有人像权与分享授权，不接受对真实个人的羞辱性评价或未经同意的素材。

## License

LegLens 代码使用 [Apache License 2.0](LICENSE)。第三方组件与模型信息见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
