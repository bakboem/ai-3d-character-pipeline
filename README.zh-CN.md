# AI 3D 角色与动作全流程生产管线 (`charpipe`)

[English](./README.md) | [简体中文](./README.zh-CN.md)

一套经过实战验证的开源 3D 角色资产自动化生产管线，覆盖从 2D 概念出图到**可进游戏运行的绑骨、精修、动画烘焙、动作修复与压缩 GLB** 全链路：

```text
[阶段 1] Codex 出图（正交四视图）
        │  A 字站姿四视图模板、ChatGPT 订阅额度守护、背视图手臂遮罩防大拇指画错
        ▼
[阶段 2] Tripo Studio 官方 MCP 建构（3D 建模 + 自动绑骨）
        │  Nexus v2 智能网格（2 万面 + 4K 贴图）→ Mixamo 人形绑骨 → GLB 收货质检
        ▼
[阶段 3] Blender 精修与 GLB 成品管线
        │  颈/头/躯干权重整理、+Z 朝向统一、UV 接缝焊点、武器挂点与拳孔自动对准、
        │  KTX2/meshopt 压制、脚掌平地绑定校准、套装骨骼朝向对齐（< 0.5°）、补 Root 层
        ▼
[阶段 4] Mixamo 模型上传、批量下载与 T→A 烘焙
        │  GLB→FBX 上传准备、30 秒限流批量下载、多角色并排预览视频、
        │  世界空间 COPY_TRANSFORMS 烘焙（T-Pose → A-Pose）→ 骨架动作库合并
        ▼
[阶段 5] 动作修复与质检工具集
           脚/身体贴地、去位移原地化、镜像、拼接、局部骨骼嫁接、倒放、
           髋部/根骨对齐、剥离手指轨道、手腕过扭限幅、按片段武器挂点朝向求解
```

本工具集从真实 3D Web ARPG 生产流程中抽离脱敏而来，去掉了所有游戏私有配置与素材依赖，保留了每一条在真实踩坑中沉淀下来的工程解法。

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

## 环境依赖

| 依赖 | 用途 | 说明 |
|---|---|---|
| **Node.js >= 22.6** | CLI 及阶段 1/3/4/5 | 原生执行 `.ts`（Node Type Stripping） |
| **Python 3.10+** | 阶段 1/2/3/4/5 | 仅用标准库（可选安装 `pillow` 加速拼审阅图） |
| **Blender 4.x / 5.x** | 阶段 1/2/3/4/5 | 通过 `BLENDER_BIN` 或 `pipeline.config.json` 指定 |
| **Codex CLI** | 阶段 1 | 需使用 ChatGPT 订阅登录（`codex login status`） |
| **Claude Code CLI + Tripo MCP** | 阶段 2 | 接入官方 Tripo Studio MCP（`https://msapi.tripo3d.ai/mcp`） |
| **`basisu`** *（可选）* | 阶段 3（KTX2） | `brew install basis_universal`；也可传 `--no-ktx2` 改用 WebP |

---

## 快速上手

```bash
# 1. 安装 Node 依赖
npm install

# 2. 初始化本地配置文件并自检环境
node bin/charpipe.mjs init
node bin/charpipe.mjs doctor
```

### 阶段 1：Codex 出图（正交四视图）

```bash
# 先 dry-run 检查计划（不加 --yes 不消耗额度）
node bin/charpipe.mjs concept gen \
  --prompt prompts/multiview/character_front.md \
  --out workspace/concepts/hero_01/front.png

# 正式出正视图（仅走 ChatGPT 订阅额度）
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

首次接入 Tripo Studio MCP（浏览器点一次 OAuth 授权，无需输密码）：

```bash
claude mcp add --transport http --scope user --client-id studio-claude-code --callback-port 3000 tripo https://msapi.tripo3d.ai/mcp
claude mcp login tripo
```

一条命令完成上传 → `smart_mesh` Nexus v2 生成（2 万面 + 4K 贴图）→ Mixamo 绑骨 → 下载 → 收货质检：

```bash
# 演练计划
node bin/charpipe.mjs tripo mcp \
  --name hero_01 \
  --input-dir workspace/concepts/hero_01 \
  --out-dir workspace/tripo/hero_01

# 正式执行（支持断点续跑，幂等键防重复扣费）
node bin/charpipe.mjs tripo mcp \
  --name hero_01 \
  --input-dir workspace/concepts/hero_01 \
  --out-dir workspace/tripo/hero_01 --yes

# 渲染正/背/左/右检查图与头部特写
node bin/charpipe.mjs tripo render workspace/tripo/hero_01/output/hero_01_rig.glb workspace/tripo/hero_01/check
node bin/charpipe.mjs tripo render workspace/tripo/hero_01/output/hero_01_rig.glb workspace/tripo/hero_01/head head
```

如需在网页版试用 H3.5 预览模型，备选工具保留在 `stage2-tripo/legacy-canvas/`，详见 [docs/tripo-mcp-guide.md](./docs/tripo-mcp-guide.md)。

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

# 2. 在 Mixamo 网页上传 hero_01.fbx 完成自动绑定，在控制台粘贴 stage4-mixamo/mixamo_page.js 发起限流下载，
#    并在终端用 collect 从专用收件箱回收：
node bin/charpipe.mjs mixamo collect \
  --inbox workspace/mixamo/_inbox \
  --out workspace/mixamo/raw \
  --char hero_01 \
  --since "$(date +%s)" \
  --kind pack "Pro Melee Axe Pack"

# 3. 批量烘焙 Mixamo FBX 到目标角色 A-Pose 骨骼并合并为纯骨架动作库 GLB
node bin/charpipe.mjs mixamo bake \
  --map clips.map \
  --out workspace/animations/combat.glb \
  --models-dir workspace/models \
  --mixamo-dir workspace/mixamo/raw \
  --work-dir /tmp/bake_combat \
  --chars "hero_01"
```

详细操作与映射表格式见 [docs/mixamo-workflow.md](./docs/mixamo-workflow.md)。

### 阶段 5：动作修复与质检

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
├── bin/charpipe.mjs             # 统一 CLI 入口（doctor / init 及 5 大阶段全部子命令）
├── lib/config.mjs               # 跨平台配置加载与 Blender 自动探测
├── pipeline.config.example.json # 管线配置模板
├── prompts/                     # 通用正交四视图与防大拇指/空心拳 Prompt 模板
├── stage1-concept/              # Codex 出图、手臂/多边形遮罩、批量出图与审阅大图
├── stage2-tripo/                # Tripo 官方 MCP 编排、GLB 质检、正交渲染与 legacy-canvas/
├── stage3-refine/               # Blender 绑骨/权重精修 + GLB 压制与挂点/对齐工具
├── stage4-mixamo/               # GLB→FBX、Mixamo 限流下载脚本、回收、T→A 烘焙与预览
├── stage5-motion-repair/        # 19 个动作修复工具（贴地、原地、镜像、拼接、手腕求解等）
└── docs/                        # 深度避坑与流程文档
```

---

## 第三方服务条款说明

- **Codex CLI / OpenAI**：请遵守 OpenAI 关于 ChatGPT 订阅与图像生成的使用条款。
- **Tripo Studio**：模型生成积分与授权以 Tripo Studio 官方条款为准。
- **Mixamo**：Mixamo 动作免费可商用，但原始角色与动作文件不得单独二次分发或用于训练机器学习模型。本仓库仅包含处理脚本与一个空的 24 节点标准 Mixamo 骨架层级（`biped_skeleton.glb`，0 网格、0 贴图、0 动作片段）。

## 开源协议

[MIT](./LICENSE)
