<div align="center">

# AI 3D 角色与动作全流程生产管线 (`charpipe`)

**兼容任意 AI Agent 的四视图出图 → Tripo Studio MCP（Nexus v2）建构 → Blender 精修与 Meshopt GLB 压制 → Mixamo 限流下载与 T→A 烘焙 → 19 个动作修复工具**

<sub>全面兼容 <b>Antigravity / Cursor / Windsurf / Claude Code / Codex CLI / Gemini CLI / OpenCode</b> 及任意自定义 MCP/CLI Agent（内置 <b>Codex CLI</b> 与 <b>Claude Code</b> 作为推荐预设 · 附通用 <a href="./AGENTS.md">AGENTS.md</a>）</sub>

[![CI](https://github.com/bakboem/ai-3d-character-pipeline/actions/workflows/ci.yml/badge.svg)](https://github.com/bakboem/ai-3d-character-pipeline/actions/workflows/ci.yml)
[![在线 3D 实机演示 — senk.dev](https://img.shields.io/badge/Live%203D%20Demo-senk.dev-238636.svg)](https://senk.dev)
[![请我喝杯咖啡](https://img.shields.io/badge/请我喝杯咖啡-Wise-9FE870?logo=wise&logoColor=163300)](https://wise.com/pay/me/fanb103)
[![License: MIT](https://img.shields.io/badge/License-MIT-2ea44f.svg)](./LICENSE)
[![Node.js >= 22.6](https://img.shields.io/badge/Node.js-%3E%3D22.6-339933.svg)](https://nodejs.org)
[![Blender 4.x / 5.x](https://img.shields.io/badge/Blender-4.x%20%2F%205.x-EA7600.svg)](https://www.blender.org)
[![Platforms](https://img.shields.io/badge/OS-macOS%20%7C%20Windows%20%7C%20Linux-58a6ff.svg)](#跨平台兼容性macos--windows--linux)

**[English](./README.md)** &nbsp;·&nbsp; **[简体中文](./README.zh-CN.md)** &nbsp;·&nbsp; **[在线 3D 实机展示 ↗ senk.dev](https://senk.dev)**

</div>

![AI 3D 角色全流程对比展示](./docs/assets/pipeline-showcase.jpg)

> **一个人、一条全自动管线——几分钟内从文字提示词直出 60fps 实机可用的 3D 绑骨动画角色（~1.1 MB GLB）。**
>
> **核心理念——用「整身穿装建模」的快速成型，彻底抵消独立开发者的换装维护成本：** 传统 3D RPG 把头盔、护肩、胸甲、靴子拆件叠在素体上，独立开发者往往会被无休止的权重传递、刷皮和关节穿模拖垮。这套管线反其道而行之——直接用四视图 + Tripo MCP 在 **~86 秒**内快速生成**整身穿装模型**，通过 `align_bones.ts` 将其骨骼绑定朝向与本体严格对齐（**< 0.5°**）并同步武器挂点，运行时直接整身切换 **~1.1 MB GLB**，**100% 共用同一套 Mixamo 动作库**——零护甲穿肉、零逐件手刷权重，把几周的维护成本压缩成一条命令。
>
> 从真实 3D 网页 ARPG（**[senk.dev](https://senk.dev)**）几十套角色、换装盔甲与人形怪物的量产实战中完整抽离，现将整套生产级自动化工具链彻底开源。

| 独立游戏 3D 角色量产卡点 | `charpipe` 自动化解法 |
|---|---|
| 传统分件换装刷权重、修穿模维护成本极高 | **整身穿装建模**：~86 秒快速成型整身套装 + 运行时整模切换，100% 共用同一套动作库，零护甲穿模 |
| 四视图背视图反复长出大拇指、手部朝向前后矛盾 | `mask_arms.py` 自动抹除参考图手臂 + 锁定四视图几何一致的拳头 Prompt 模板 |
| 盯着 Tripo 网页点 10 分钟、页面改版脚本就失效 | **2 次官方 Tripo Studio MCP 无头调用**（Nexus v2 低模 + Mixamo 绑骨，Tripo 端 **~86 秒**） |
| 穿装模型一播动作肩膀塌陷、武器拿反或穿手掌 | `align_bones.ts`（**< 0.5°** 骨骼朝向对齐）+ 空心拳通孔射线自动定挂点（`fist_socket.ts`） |
| Mixamo T-Pose 动作直接套进 A-Pose 模型双臂拧歪 | Blender 世界空间 `COPY_TRANSFORMS` 批量烘焙（`mixamo_char_bake.py`）+ 纯骨架动作库 |
| 原生动作脚陷地、普攻前冲飘移、拉弓歪斜 | **19 个动作精修工具**一键修复（贴地、原地化、镜像、拼接、手腕轴向求解等） |

---

## Three.js / WebGPU 实机效果与成品画廊

<table>
  <tr>
    <td width="34%" align="center" valign="middle">
      <a href="https://senk.dev"><img src="./docs/assets/showcase-live.gif" alt="Three.js / WebGPU 实机动画与拓扑线框扫描" width="100%" /></a>
      <br /><sub><b>Three.js / WebGPU 实机运行</b><br/>Mixamo T→A 烘焙动画 + 实时拓扑线框扫描（~1.1 MB GLB）· <a href="https://senk.dev">去 senk.dev 在线体验 ↗</a></sub>
    </td>
    <td width="66%" align="center" valign="middle">
      <a href="https://senk.dev"><img src="./docs/assets/models-gallery.jpg" alt="游戏级 3D 角色建模成品画廊" width="100%" /></a>
      <br /><sub><b>角色成品展示</b><br/>Tripo Studio MCP Nexus v2（~2.1 万面 · 4K 贴图 · 65 根 Mixamo 骨骼）与精修实机资产</sub>
    </td>
  </tr>
</table>

> **在浏览器里 360° 实机查看这些角色模型、多套装切换与 WebGPU 运行效果：** **[https://senk.dev](https://senk.dev)**

---

## 3 分钟极简 Quickstart（零积分跑通验证）

不需要先配一堆环境变量，也不用花任何额度——克隆后两条命令即可检测本机环境，并用仓库自带的四视图示例（`examples/sample-character/`）完成零消耗全流程演练：

```bash
git clone https://github.com/bakboem/ai-3d-character-pipeline.git
cd ai-3d-character-pipeline
npm install

# 1. 一键检测 Node、Python、Blender、Codex CLI、Claude Tripo MCP 与 basisu 状态
npm run doctor                 # 缺 Blender / Node / Python 时退出码非 0
npm run doctor -- --ci         # CI / 无 Blender：只要求 Node + Python

# （如存在缺失依赖）查看本机安装命令或一键自动补齐（自动适配 macOS brew / Windows winget / npm / MCP）
npm run setup
npm run setup -- --yes

# 2. 用自带示例四视图跑零成本全流程演练（0 Codex 额度，0 Tripo 积分）
npm run demo
node bin/charpipe.mjs qa examples/sample-character/sample_ranger.glb

# 3. 启动内置本地 3D Web 工作台（5 阶段可视化操作 + Three.js 模型/线框/骨骼/动作检视器）
npm run ui
# -> 自动打开 http://127.0.0.1:4173（加载示例角色 + 随仓库附带的 sample_ranger_motion.glb；若该文件缺失则回退占位 idle）
```

确认环境就绪后，用**任意支持 MCP 的 AI Agent**（Antigravity、Cursor、Windsurf、Claude Code、Codex CLI、Gemini CLI 或自定义 CLI）连接官方 Tripo Studio MCP（`https://msapi.tripo3d.ai/mcp`）即可跑出第一个真实 3D 绑骨 GLB：

```json
// 通用 MCP 配置（适用于 Cursor / Windsurf / Antigravity / Claude Desktop 等任意宿主）
{ "mcpServers": { "tripo": { "type": "http", "url": "https://msapi.tripo3d.ai/mcp" } } }
```

```bash
# 推荐命令行预设（Claude Code CLI）：
claude mcp add --transport http --scope user --client-id studio-claude-code --callback-port 3000 tripo https://msapi.tripo3d.ai/mcp
claude mcp login tripo

# 自动探测本机可用的 MCP CLI（claude [推荐] → codex → gemini），或传 --runner manual / custom 交给任意 IDE Agent 执行：
node bin/charpipe.mjs tripo mcp \
  --runner auto \
  --name sample_ranger \
  --input-dir examples/sample-character \
  --out-dir workspace/tripo/sample_ranger \
  --yes
# （约 130 Tripo 积分，Tripo 端约 86 秒）
```

---

## 成本、积分与耗时预期

所有会消耗外部额度的命令默认均为 **dry-run 演练模式**（必须显式传 `--yes` 才执行），并内置幂等键与额度守护，防止误跑光积分：

| 阶段 | 使用工具 / 服务 | 单角色预期成本 | 典型耗时 | 内置防踩坑与费用守护 |
|---|---|---|---|---|
| **1. 四视图出图** | Codex CLI（`concept.ts`） | **\$0 API 费用**（仅走 ChatGPT 订阅额度） | ~60–90 秒 / 张 | 强检 ChatGPT 登录、剥离付费 API Key、核对 `~/.codex/sessions` 额度 |
| **2. 3D 建构与绑骨** | Tripo Studio MCP（`smart_mesh` Nexus v2 + Mixamo 绑骨） | **约 130 Tripo 积分**（4K 贴图生成 110 + 绑骨 20） | **Tripo 端约 86 秒**（生成 ~68s + 绑骨 ~18s） | 确定性 `idempotency_key` + `record.json` 断点续跑，断线不重复扣费 |
| **3. Blender 精修与压制** | 本地 Blender + `gltf-transform` / `meshoptimizer` | **免费**（100% 本地） | ~45–60 秒 | `check_glb.py` + `face_rig.py --check` + `< 0.5°` 骨骼朝向硬门禁 |
| **4. Mixamo 烘焙** | Mixamo 网页 + 本地 Blender（`mixamo_char_bake.py`） | **免费**（允许商用） | 烘焙 ~1–2 分钟（下载 30s 限流间隔） | 强制 30 秒导出间隔防限流；拒绝扫描 `~/Downloads` |
| **5. 动作修复** | 19 个本地 Node / Blender CLI 工具 | **免费**（100% 本地） | 秒级 / 片段 | 非破坏性输出与偏差量化报告 |

---

## 跨平台兼容性（macOS / Windows / Linux）

本项目在 Apple Silicon macOS 上完成验证，同时完整兼容 **Windows 与 Linux**。CLI 会自动探测标准路径（macOS `/Applications/Blender.app/...`、Windows `C:\Program Files\Blender Foundation\Blender *\blender.exe`、Linux `PATH`），也可随时用 `BLENDER_BIN` 环境变量或 `pipeline.config.json` 覆盖：

```bash
# macOS
export BLENDER_BIN="/Applications/Blender.app/Contents/MacOS/Blender"

# Linux
export BLENDER_BIN="/usr/bin/blender"
```

```powershell
# Windows (PowerShell)
$env:BLENDER_BIN = "C:\Program Files\Blender Foundation\Blender 5.2\blender.exe"
node bin/charpipe.mjs doctor
```

```bat
:: Windows (CMD)
set BLENDER_BIN=C:\Program Files\Blender Foundation\Blender 5.2\blender.exe
node bin/charpipe.mjs doctor
```

也可以运行 `node bin/charpipe.mjs init` 后写入 `pipeline.config.json` 持久化：

```json
{
  "blender": "C:\\Program Files\\Blender Foundation\\Blender 5.2\\blender.exe"
}
```

> **Windows 说明**：`stage4-mixamo/bake_library.sh` 与 `preview_videos.sh` 可通过 Git Bash 或 WSL 运行；其余所有 Node/Python 单步与编排命令（`concept gen`、`tripo mcp`、`refine all`、`mixamo bake-one`、`mixamo merge` 及全部阶段 5 修复工具）均可直接在 Windows PowerShell / CMD 原生运行。
> **`basisu`（KTX2）为可选项**：macOS 可 `brew install basis_universal`，未安装时只需给 `refine all` / `process` 加上 `--no-ktx2` 即可自动改用 WebP 贴图压缩。
> **Python**：CLI（`check_glb.py`、Tripo dry-run、收集器等）只用 **Python 3.10+ 标准库**，见 `requirements.txt`。Blender 脚本跑在 Blender 4.x/5.x 内，使用自带的 `bpy` 与 `numpy`。`doctor` / `demo` / `qa` 无需 `pip install`。

---

## 核心解决的真实痛点

1. **背视图大拇指画反（阶段 1）**：参考图里有手，AI 就会把正视图的大拇指照抄到背视图上。`mask_arms.py` 在出背视图前自动把 A 字站姿正视图的两条手臂抹成背景灰，再配合锁定四视图几何一致性的拳头模板（`prompts/hands/`）彻底根治。
2. **防止意外触发按量 API 扣费（阶段 1）**：`concept.ts` 强制核实 `codex login status` 为 ChatGPT 订阅登录、剥离环境变量中所有 API Key、约束单次生成不自改重画，并在每次出图后读取 `~/.codex/sessions/*.jsonl` 核对周期额度与付费点数。
3. **告别脆弱的浏览器点网页建模（阶段 2）**：用官方 **Tripo Studio MCP** 两步调用（`smart_mesh` Nexus v2 直出低模带 4K 贴图 → `tripo_rig_model` Mixamo 绑骨）取代 10 分钟的人工/Agent 网页点击，同时规避了「先分件再贴图导致脸部脏斑」和「无烘焙 remesh 细节丢失」两大坑（详见 [docs/tripo-mcp-guide.md](./docs/tripo-mcp-guide.md)）。
4. **AI 自动绑骨进游戏必遇的形变与挂点问题（阶段 3）**：
   - `face_rig.py`：按网格解剖位置自动修正 Neck/Head 骨骼，将整脸/头盔锁定到 Head 权重，避免举手拉扯五官。
   - `torso_weights.py` / `arm_weights.py`：清除锁骨与上臂对胸口中央、脖子的错误权重渗透。
   - `align_feet.ts`：修正 Tripo 绑定脚掌相对 Mixamo 动作倾角 24°–35° 导致的鞋底插地/悬空问题。
   - `align_bones.ts` + `set_hand_sockets.ts`：将独立绑骨的套装/换装模型骨骼世界朝向对齐到本体（< 0.5°），且静止网格一像素不动，根治套装穿上去肩膀塌陷、武器拿反的问题。
   - `fist_socket.ts` / `hole_check.ts`：球面投影检测空心拳贯通孔，自动将 `socket_hand_*` / `socket_grip_*` 对准拳孔中心线。
   - `add_root.ts`：在 `Armature` 与 `mixamorig:Hips` 之间补标准 `Root`（绕 X 轴 −90°），防止套用 Mixamo 动作库时人物直接拍倒 90°。
5. **Mixamo T-Pose 与游戏 A-Pose 姿势不匹配（阶段 4）**：直接套 Mixamo 骨骼局部旋转会导致 A-Pose 角色双臂拧歪。`mixamo_char_bake.py` 在 Blender 里通过世界空间 `COPY_TRANSFORMS` 逐帧可视烘焙到目标角色骨架，再合并成极小体积的纯骨架动作库 GLB。
6. **原生动作素材的最后 10% 精修（阶段 5）**：19 个独立脚本覆盖脚陷地抬升、倒地贴地、去水平位移、左右镜像、双片段淡入拼接、局部骨骼轨道嫁接、手腕过扭检测与限幅、以及按时间窗自动旋转手腕对齐弓弦/武器轴向（`socket_wrist_align.ts`）。

---

## 分阶段命令速查

### 阶段 1：Codex 出图（正交四视图）

```bash
# 正式出正视图（不加 --yes 只演练不耗额度）
node bin/charpipe.mjs concept gen \
  --prompt prompts/multiview/character_front.md \
  --out workspace/concepts/hero_01/front.png --yes

# 正视图确认满意后，自动给正视图手臂涂灰并批量生成左/背/右视图
node bin/charpipe.mjs concept batch \
  --out-dir workspace/concepts/hero_01 \
  --front workspace/concepts/hero_01/front.png \
  --front-prompt prompts/multiview/character_front.md \
  --back-prompt prompts/multiview/character_back.md \
  --left-prompt prompts/multiview/character_left.md \
  --right-prompt prompts/multiview/character_right.md \
  --views left,back,right --yes

# 拼四视图审阅大图
node bin/charpipe.mjs concept review \
  --out workspace/concepts/hero_01/review.png \
  workspace/concepts/hero_01/{front,left,back,right}.png
```

### 阶段 2：Tripo Studio 官方 MCP 建构与自动绑骨

```bash
node bin/charpipe.mjs tripo mcp \
  --name hero_01 \
  --input-dir workspace/concepts/hero_01 \
  --out-dir workspace/tripo/hero_01 --yes

# 渲染正/背/左/右检查图与头部特写
node bin/charpipe.mjs tripo render workspace/tripo/hero_01/output/hero_01_rig.glb workspace/tripo/hero_01/check
node bin/charpipe.mjs tripo render workspace/tripo/hero_01/output/hero_01_rig.glb workspace/tripo/hero_01/head head
```

详见 [docs/tripo-mcp-guide.md](./docs/tripo-mcp-guide.md)（含实测对比、6 大避坑清单与 `stage2-tripo/legacy-canvas/` 网页画布备选脚本）。

### 阶段 3：Blender 精修与 GLB 压制

```bash
# 基础角色一键跑完精修全链路（质检 → face_rig → refine_body → torso_weights → process → 脚掌对齐 → 补 Root）
node bin/charpipe.mjs refine all \
  --in workspace/tripo/hero_01/output/hero_01_rig.glb \
  --out workspace/models/hero_01.glb

# 套装/换装模型：额外对齐本体骨骼朝向（< 0.5°）并按拳心偏差同步手部挂点
node bin/charpipe.mjs refine all \
  --in workspace/tripo/hero_01_armor/output/hero_01_armor_rig.glb \
  --out workspace/models/hero_01_armor.glb \
  --base workspace/models/hero_01.glb

# 可选：自动检测空心拳贯通孔并写入武器挂点
node bin/charpipe.mjs refine fist-socket --write --side R workspace/models/hero_01.glb
```

### 阶段 4：Mixamo 模型上传、批量下载与动作烘焙

```bash
# 1. 解码压缩 GLB 并转为可上传 Mixamo 的 FBX
node bin/charpipe.mjs mixamo decode workspace/models/hero_01.glb /tmp/hero_01_dec.glb
node bin/charpipe.mjs mixamo to-fbx /tmp/hero_01_dec.glb workspace/mixamo/upload/hero_01.fbx

# 2. HUMAN_GATE：在 mixamo.com 上传 FBX、Auto-Rigger，用官网 Download 存到 workspace/mixamo/_inbox（默认路径）。
node bin/charpipe.mjs mixamo gate --name hero_01
node bin/charpipe.mjs mixamo collect \
  --inbox workspace/mixamo/_inbox \
  --out workspace/mixamo/raw \
  --char hero_01 \
  --since "$(date +%s)" \
  --kind pack "Pro Melee Axe Pack"

# 3. 批量烘焙 Mixamo FBX 到目标角色 A-Pose 骨骼并合并为纯骨架动作库 GLB
node bin/charpipe.mjs mixamo bake \
  --map examples/sample-character/clips.map \
  --out workspace/animations/combat.glb \
  --models-dir workspace/models \
  --mixamo-dir workspace/mixamo/raw \
  --work-dir /tmp/bake_combat \
  --chars "hero_01"
```

详细操作与 HUMAN_GATE 清单见 [docs/mixamo-workflow.md](./docs/mixamo-workflow.md)。默认请用 Mixamo 官网 Download；`mixamo_page.js`（非官方导出接口）仅作可选项，可能违反 Adobe 条款。

### 阶段 5：动作修复与质检（19 个工具）

```bash
# 修复烘焙后动作里脚陷进地面的问题（合并前对单角色 bake GLB 运行）
node bin/charpipe.mjs motion foot-ground --in /tmp/bake_hero_01.glb --out /tmp/bake_hero_01_gnd.glb

# 去除水平移动，把前冲动作改为原地出招
node bin/charpipe.mjs motion in-place workspace/animations/combat.glb attack_slash__hero_01

# 左右镜像动作
node bin/charpipe.mjs motion mirror --in /tmp/bake_hero_01.glb --out /tmp/bake_hero_01_mir.glb

# 拼接两段动作（0.15 秒过渡，后段 1.2 倍速）
node bin/charpipe.mjs motion concat workspace/animations/combat.glb workspace/animations/combo.glb \
  combo_12__hero_01=slash_1__hero_01+slash_2__hero_01@0.15/1.2

# 按时间段自动旋转手腕，让弓弦/武器在瞄准期严格竖直（+Y），之后 0.2 秒平滑放开
node bin/charpipe.mjs motion wrist-align \
  --model workspace/models/hero_01.glb \
  --lib workspace/animations/combat.glb \
  --out workspace/animations/combat_fixed.glb \
  --socket socket_grip_R --keep \
  --clips '[{"clip":"bow_shoot__hero_01","dir":[0,1,0],"until":0.37,"fade":0.2}]'
```

---

## 目录结构

```text
├── bin/charpipe.mjs             # 统一 CLI（doctor / demo / qa / run / init 及 5 大阶段）
├── lib/                         # 共享模块（doctor、QA、status.json、Studio 安全、动作包装层）
├── pipeline.config.example.json # 管线配置模板
├── examples/sample-character/   # 四视图 PNG + sample_ranger.glb + sample_ranger_motion.glb + clips.map
├── prompts/                     # 通用正交四视图与防大拇指/空心拳 Prompt 模板
├── stage1-concept/              # Codex 出图、手臂/多边形遮罩、批量出图与审阅大图
├── stage2-tripo/                # Tripo 官方 MCP 编排、GLB 质检、正交渲染与 legacy-canvas/
├── stage3-refine/               # Blender 绑骨/权重精修 + GLB 压制与挂点/对齐工具
├── stage4-mixamo/               # GLB→FBX、可选 Mixamo 控制台脚本、回收、T→A 烘焙与预览
├── stage5-motion-repair/        # 19 个动作修复工具（贴地、原地、镜像、拼接、手腕求解等）
└── docs/                        # 视觉对比资产与深度避坑文档
```

---

## 第三方服务条款说明

- **Codex CLI / OpenAI**：请遵守 OpenAI 关于 ChatGPT 订阅与图像生成的使用条款。
- **Tripo Studio**：模型生成积分与授权以 Tripo Studio 官方条款为准。仓库默认指向官网 `https://www.tripo3d.ai`。`lib/env.mjs` 中的 `TRIPO_STUDIO_AFFILIATE_URL`（`tripo.pxf.io`）是可选联盟/邀请链接，**不是默认值**，若使用须明确披露。
- **Mixamo**：Mixamo 动作可在成品游戏中商用，不可用于训练机器学习模型。本仓库随附一份供本地演示的 Mixamo 烘焙动作库 `examples/sample-character/sample_ranger_motion.glb`（由 `clips.map` 烘焙），方便 Studio / `npm run demo` 预览。额外的 Mixamo 包请本地烘焙后放进 gitignore 的 `workspace/`。`stage4-mixamo/biped_skeleton.glb` 为空骨架层级；示例原画、角色 GLB 与该动作文件仅限管线评估。

## 实机项目展示

想直接体验这套流水线量产的几十套 3D 角色模型、换装系统与 Mixamo 实机动画？欢迎访问 **[senk.dev](https://senk.dev)**。

## 请我喝杯咖啡

如果这套管线帮你在 3D 穿装建模、Blender 绑骨精修或 Mixamo 动作修复上省下了大量时间，欢迎通过 Wise 请我喝杯咖啡 ☕（金额随意）：

[![通过 Wise 请我喝杯咖啡](https://img.shields.io/badge/☕%20请我喝杯咖啡-Wise-9FE870?style=for-the-badge&logo=wise&logoColor=163300)](https://wise.com/pay/me/fanb103)

## 开源协议与资产版权声明

- **代码、自动化脚本、Prompt 模板、Web Studio 与文档**：采用 [MIT 协议](./LICENSE) 开源 © bakboem（BAI FAN）。
- **示例角色原画、3D 模型与演示动作（`examples/sample-character/` 的 PNG、`sample_ranger.glb`、`sample_ranger_motion.glb`）**：**保留所有权利——仅限本地学习与管线测试**。其中动作 GLB 来自 Mixamo 烘焙，仅作本仓库本地预览。详见 [examples/sample-character/LICENSE.md](./examples/sample-character/LICENSE.md)。
- **`docs/assets/tripo-logo-*.png`** 为第三方商标，不在上述「保留所有权利」声明范围内。
