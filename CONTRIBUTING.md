# Contributing

感谢你帮助 LegLens 变得更可靠。

1. 先开 Issue 说明错误场景、期望行为和隐私状况。
2. 不要上传没有明确授权的真人图片或视频；优先提供可重现的几何数据、合成素材或脱敏指标。
3. 修改启发式阈值时，必须附评估集描述、分层结果和误报/漏报变化。
4. 保持产品文案为“风险”和“校准”，不要把输出包装成事实鉴定。

本地检查：

```bash
npm install
npm run download:model
npm run check
```

如需复现合成拉伸正例，可使用 `scripts/make-synthetic-stretch.py`；请记录 `--hip-line`、`--factor`、输入素材授权来源和实际风险输出。

提交应尽量小且可审查，新增核心数学逻辑时同步增加测试与 `docs/ALGORITHM.md` 说明。
