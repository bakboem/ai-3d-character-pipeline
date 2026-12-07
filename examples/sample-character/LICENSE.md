# Sample Art & 3D Asset License (All Rights Reserved — Non-Commercial Demo Only)

Copyright (c) 2026 bakboem / senk.dev. All rights reserved.

While the **source code, scripts, CLI tools, Web Studio UI, and documentation text** in this repository are licensed under the [MIT License](../../LICENSE), the **bundled character art, 3D model, and demo motion** listed below are **excluded from the MIT License**:

- `examples/sample-character/*.png` (4-view character concept art)
- `examples/sample-character/sample_ranger.glb` (3D character mesh, rig & textures)
- `examples/sample-character/sample_ranger_motion.glb` (demo animation library baked from Mixamo packs via `clips.map`)

`clips.map` is a bake *recipe* (clip name mapping) and may be copied as documentation.

`sample_ranger_motion.glb` **is Mixamo-derived**. Mixamo clips may be used in a shipped game. This file is included so `npm run demo` and charpipe Studio can preview the pipeline locally. It is **not** a Mixamo asset pack for redistribution, and must **not** be used to train ML models.

## Third-party marks in `docs/assets/`

`docs/assets/tripo-logo-dark.png` and `docs/assets/tripo-logo-light.png` are **Tripo / VAST** brand marks. They are **not** bakboem copyrighted works, are **not** covered by the All Rights Reserved claim above, and remain the property of their owners. They appear only to identify the Tripo Studio product. All other images under `docs/assets/` (pipeline showcase photos/GIFs of characters produced with this pipeline) remain bakboem / senk.dev All Rights Reserved — non-commercial demo.

## Permitted Use

- Local pipeline evaluation, testing (`npm run demo`, `npm run ui`), and educational study of the 5-stage workflow.

## Prohibited Use (Without Prior Written Permission)

- Commercial use of the sample ranger art/GLB/motion in games, applications, videos, merchandise, or client work.
- Redistribution, resale, sublicensing, or inclusion in standalone asset packs.
- Training or fine-tuning AI/ML models on these character images, 3D assets, or Mixamo-derived clips.

---

# 示例美术与 3D 资产版权声明（保留所有权利 · 仅限非商业学习与测试）

Copyright (c) 2026 bakboem / senk.dev. 保留所有权利。

本仓库中的**源代码、自动化脚本、CLI 工具、Web Studio 界面与文档正文**采用 [MIT 协议](../../LICENSE) 开源；但以下随仓库附带的**示例角色原画、3D 模型与演示动作**均**不适用 MIT 协议**：

- `examples/sample-character/*.png`（示例角色正交四视图）
- `examples/sample-character/sample_ranger.glb`（示例 3D 角色网格、骨骼与贴图）
- `examples/sample-character/sample_ranger_motion.glb`（由 Mixamo 动作包经 `clips.map` 烘焙的演示动作库）

`clips.map` 只是烘焙配方（片段名映射）。`sample_ranger_motion.glb` **来源于 Mixamo**，随仓库提供是为了本地跑通 Studio / `npm run demo`，不是可二次分发的 Mixamo 素材包，也不可用于训练机器学习模型。

`docs/assets/` 中的 Tripo logo 为第三方商标，不属于本保留所有权利声明的客体；其余角色展示图/GIF 仍仅限非商业演示。
