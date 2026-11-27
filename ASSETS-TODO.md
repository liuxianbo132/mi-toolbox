# 小咪工具箱 V3.0 素材需求总表（剩余页面）

更新日期：2026-11-27。本文件是后续 ChatGPT 素材包的唯一清单；P0 素材已验收并导入，尚未开展页面重构。

## 本轮结论

- **必须新生成：5 张，均为 mascot。** products / icons / scenes 均无必须新图。
- **P0 验收：5 / 5 已通过并导入。** 四张方图已规范为 512×512，家庭横幅为 640×480；原 ZIP 已归档，原稿保留在 `assets-inbox/staging/3df02fc58ea48ce17bcd30d4cb83a8b93892f15038771ad91b294a294f9dc189/originals/`。
- **已有可直接复用：46 个**（29 个物品插画、4 个品类插画、6 个适配猫咪/场景、7 个业务 SVG 图标）。
- **已有但需简单处理：3 个。** `avatar.png` 改用 `home-brand-avatar.png`；`inventory-peek.png` 与 `home-missed-avatar.png` 虽有真实 Alpha，最高 Alpha 分别仅为 253 / 254，接入前须在白、暖杏、深底检查白边。
- **可用代码实现：19 类**；**可选增强：3 张**，均不阻塞开发。

所有新增小咪仅以 `assets/illustrations/v3-ref/mascot/xiaomi-original-inventory-full.png` 为角色参考：银灰渐层、白胸腹、圆脸、短四肢、深灰统一描边、粉耳和粉舌、扁平手绘卡通；无围脖、写实毛发、3D、文字、数字、按钮或页面背景。透明 PNG 须有真实 Alpha，边缘无白/米色杂边。

## 必须生成（P0）

| 文件名 | 中文名称 | 素材分类 | 使用页面 / 模块 | 目标保存路径 | 参考素材路径 | 构图要求 | 画幅 / 原稿 | 展示尺寸 | 视觉要求 | 优先级 | 缺失原因 | 导入目标路径 | 匹配词 | 页面引用 | 状态 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `mascot-medication-nurse.png` | 护士小咪 | mascot | 用药管理页「今日用药」卡 | `assets/illustrations/v3/mascot/mascot-medication-nurse.png` | `assets/illustrations/v3-ref/mascot/xiaomi-original-inventory-full.png` | 正面或 3/4 身，白护士帽（红十字）、抱红色听诊器或药丸、笑脸；主体偏右，左侧留数字区。 | 1:1，透明 PNG，512×512 | 120–144 rpx | 参考 IP 同一只猫；不含药名。 | P0 | `scenes/medication.png` 不能承担护士主视觉。 | `assets/illustrations/v3/mascot/mascot-medication-nurse.png` | — | — | 已接入 |
| `mascot-adherence-cheer.png` | 啦啦队小咪 | mascot | 依从性报告圆环旁 | `assets/illustrations/v3/mascot/mascot-adherence-cheer.png` | 同上 | 全身轻跳/站姿，双爪举黄色啦啦球，主体偏右，左侧留圆环。 | 1:1，透明 PNG，512×512 | 118–140 rpx | 黄色仅用于啦啦球，小尺寸可识别。 | P0 | 无庆祝姿态，普通头像不可替代。 | `assets/illustrations/v3/mascot/mascot-adherence-cheer.png` | — | — | 已接入 |
| `mascot-trash-recycle.png` | 整理回收站小咪 | mascot | 回收站空态 | `assets/illustrations/v3/mascot/mascot-trash-recycle.png` | 同上 | 小咪从绿色回收桶后探出、两爪扶桶；桶上仅白色循环箭头，周围 2–3 星星。 | 1:1，透明 PNG，512×512 | 176–208 rpx | 绿色桶为语义道具，主体居中。 | P0 | 现有 `tray.svg` 不符合新版 IP 空态。 | `assets/illustrations/v3/mascot/mascot-trash-recycle.png` | — | — | 已接入 |
| `mascot-allergy-record.png` | 医疗档案小咪 | mascot | 过敏档案空态 / 未登记提示 | `assets/illustrations/v3/mascot/mascot-allergy-record.png` | 同上 | 坐姿/站姿，双爪拿白色医疗档案夹，夹上只有红十字，少量金色星点。 | 1:1，透明 PNG，512×512 | 168–200 rpx | 仅以档案夹表达医疗；无业务文案。 | P0 | 当前只有文字空态。 | `assets/illustrations/v3/mascot/mascot-allergy-record.png` | — | — | 已接入 |
| `mascot-profile-family.png` | 家庭陪伴小咪 | mascot | 我的页家庭信息横幅 | `assets/illustrations/v3/mascot/mascot-profile-family.png` | 同上 | 半身靠右，闭眼微笑，抱暖杏爱心或轻扶无文字家庭相框；左侧/上方留白。 | 4:3，透明 PNG，640×480 | 宽 170–210 rpx | 适合叠在暖杏横幅，不切头。 | P0 | 当前仅有小头像，缺少家庭横幅主视觉。 | `assets/illustrations/v3/mascot/mascot-profile-family.png` | — | — | 已接入 |

验收记录：五项导出文件的透明像素 RGB 残留为 0；白底与 `#FFF4E8` 暖杏底目视无背景残留或边缘杂色。五张图的圆脸、银灰虎斑、白胸腹、粉耳和深灰描边一致，且均不含业务文字、数字或页面背景。

## 可直接发送给 ChatGPT 的独立说明

1. **`mascot-medication-nurse.png`**：生成透明 PNG，512×512。以 `xiaomi-original-inventory-full.png` 的银渐层手绘小咪为唯一角色基准：圆脸、银灰渐层、白胸腹、粉耳、深灰统一描边。正面或 3/4 身，戴小白护士帽（小红十字），双爪抱红色听诊器或红色药丸，笑脸；主体右置，左侧留白。无文字、数字、按钮、整页背景、围脖、写实或 3D，边缘干净透明。
2. **`mascot-adherence-cheer.png`**：生成透明 PNG，512×512。沿用同一只参考小咪，全身轻跳或站姿，开心张嘴，双爪各举一只黄色啦啦球；主体偏右，左侧留白给圆环。无文字、百分比、按钮、背景、围脖、写实或 3D，边缘干净透明。
3. **`mascot-trash-recycle.png`**：生成透明 PNG，512×512。沿用同一只参考小咪，从简洁绿色回收桶后探出，两爪扶桶、开心微笑；桶上只有白色循环箭头图形，周围 2–3 小星星。无业务文字、按钮、背景、围脖、写实或 3D，边缘干净透明。
4. **`mascot-allergy-record.png`**：生成透明 PNG，512×512。沿用同一只参考小咪，坐姿或站姿，双爪抱白色医疗档案夹，档案夹只有红色十字，神情温和可靠，少量金色星点。无业务文字、按钮、背景、围脖、写实或 3D，边缘干净透明。
5. **`mascot-profile-family.png`**：生成横向透明 PNG，640×480。沿用同一只参考小咪，半身位于右侧，闭眼微笑，抱小暖杏色爱心或轻扶无文字家庭相框；左侧和上方留白给昵称。无文字、数字、按钮、背景、围脖、写实或 3D，边缘干净透明。

## 现有资源与工程实现

| 项目 | 状态 | 结论 |
| --- | --- | --- |
| `v3/products/*.png`（29）、`v3/categories/*.png`（4） | 1. 直接复用 | 食品、药品、日用品、宠物用品、调味料与品类 picker 均齐；不再生成物品图。 |
| `home-brand-avatar.png`、`home-welcome-wave.png`、`inventory-empty.png` | 1. 直接复用 | 已接入正式路径。 |
| `scenes/medication.png`、`location.png`、`search.png` | 1. 直接复用 | 分别覆盖无用药任务、无位置、搜索无结果。 |
| `inventory-peek.png`、`home-missed-avatar.png`、`avatar.png` | 2. 简单处理 | 前两张做边缘抽检；最后一张实现时替换为 `home-brand-avatar.png`。 |
| `family.png`、`empty-basket.png`、`xiaomi-standard.png`、`xiaomi-avatar.png` | 5. 可选增强 | 与目标线条/比例不完全一致；不得作为本轮新增页面主视觉，暂不阻塞。 |
| 计划、过敏、依从性、记录、回收站、编辑、新增/使用 | 3. 工程 SVG | 复用 `pill.svg`、`shield.svg`、`clock.svg`、`tray.svg`、`edit.svg`，缺的补同线宽 SVG。 |
| 冰箱、冷冻、厨房、客厅、其他位置；家庭、导出、大字、关于、帮助 | 3. 工程 SVG + 原生 switch | 位置类型映射和设置行不需要 AI 图。 |
| 扫码/相册/闪光灯/手动录入；暖杏背景、爱心、星星、猫爪、卡片、按钮、标签、圆环、柱图、猫耳扫码和底栏 | 3. 小程序能力 + WXSS/SVG/Canvas | 统计数据必须绑定接口，底栏正式文案固定“用药”。 |

## 可选增强（P2）

`mascot-medication-no-plan.png`（无进行中计划）、`mascot-family-empty.png`（无家庭空态）和 `mascot-search-nothing.png`（搜索专属姿态）均可暂缓：仅在最终稿要求同屏区分，或现有小图验收失败时再生成。

## 补充设计稿需求

1. 物品详情的批次管理：新增、开封、用完、报废、转移、历史批次、操作记录。
2. 物品新增/编辑与拍照识别：权限、上传隐私、识别中/失败/结果可编辑、首批批次两种日期模式。
3. 用药计划列表和编辑/停用：历史、过敏禁用、核对失败、保存重试。
4. 回收站非空、恢复/彻底删除确认；过敏档案非空、删除确认。
5. 扫码完整状态：权限拒绝、无法启动、已存在/未命中条码、相册、闪光灯、手动录入。
6. 家庭空间：创建/加入、邀请码、成员移除/退出、导出文件选择。
7. 统一登录、未加入家庭、加载、失败、空态和大字模式规范；普通确认弹窗套统一组件，无需逐一出图。

## 已接入素材历史记录

以下为已接入产品与首页/库存正式素材的保留记录；状态字段均表示“已有”，不属于本轮待生成清单。

| 文件名 | 中文名称 | 分类 | 保存路径 | 使用场景及视觉要求 | 优先级 | 原因 | 目标路径 | 匹配词 | 页面引用 | 状态 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `cat-dry-food.png` | 猫干粮 | 宠物食品 | `assets-preview/cat-dry-food.png` | 列表与详情，直立粮袋与少量棕色颗粒，和猫砂区分 | P1 | 目前只有宠物湿粮与猫条 | `assets/illustrations/v3/products/cat-dry-food.png` | 猫干粮、猫粮、干猫粮、猫咪干粮 | — | 已接入 |
| `soy-sauce.png` | 酱油 | 厨房调味料 | `assets-preview/soy-sauce.png` | 临期与库存，深棕细口瓶，和金色食用油瓶区分 | P1 | 缺常用液体调味料图 | `assets/illustrations/v3/products/soy-sauce.png` | 酱油、生抽、老抽 | — | 已接入 |
| `sauce-jar.png` | 瓶装酱料 | 酱料 | `assets-preview/sauce-jar.png` | 库存与详情，宽口矮玻璃罐与红褐色内容物，和金属罐头区分 | P1 | 缺酱料通用图 | `assets/illustrations/v3/products/sauce-jar.png` | 瓶装酱料、辣椒酱、豆瓣酱、番茄酱、果酱 | — | 已接入 |
| `tofu-pack.png` | 冷藏豆腐 | 冷藏食品 | `assets-preview/tofu-pack.png` | 临期与库存，浅色方盒与白豆腐块 | P2 | 缺冷藏生鲜的产品代表 | `assets/illustrations/v3/products/tofu-pack.png` | 冷藏豆腐、盒装豆腐、嫩豆腐、豆腐 | — | 已接入 |
| `frozen-dumplings.png` | 冷冻饺子 | 冷冻食品 | `assets-preview/frozen-dumplings.png` | 库存与详情，冷色密封包装和少量有褶饺子 | P2 | 缺冷冻食品的产品代表 | `assets/illustrations/v3/products/frozen-dumplings.png` | 冷冻饺子、速冻饺子、冻水饺、水饺 | — | 已接入 |

首批 12 类的代表图都可接入，暂时没有必须重做的首批素材。

## 首页正式素材

| 文件名 | 使用位置 | 正式素材要求 | 当前实现 | 目标路径 | 匹配词 | 页面引用 | 状态 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `home-welcome-wave.png` | 杏色迎宾区右侧 | 透明背景，手绘银渐层小咪正面抬爪挥手，银灰渐层、白胸腹、圆脸、微笑、无围脖。构图保留耳朵和爪子，主体靠右，与左侧问候语留出间距。 | 现有 `welcome.png` 过渡 | `assets/illustrations/v3/mascot/home-welcome-wave.png` | — | home:home-cat:/assets/illustrations/v3/mascot/welcome.png | 已接入 |
| `home-brand-avatar.png` | 首页品牌头像 | 透明方形，按迎宾款绘制同一只小咪的正面圆脸，闭眼微笑，保留虎斑和白下巴，缩至 32 px 仍可辨识。 | 已接入正式资源 | `assets/illustrations/v3/mascot/home-brand-avatar.png` | — | home:home-avatar:/assets/illustrations/v3/mascot/home-brand-avatar.png、inventory:inv-avatar:/assets/illustrations/v3/mascot/home-brand-avatar.png | 已接入 |
| `home-missed-avatar.png` | 珊瑚红漏服条 | 透明方形，同一只小咪探头提醒，银灰渐层、白下巴、无围脖。表情温和，边缘适合贴在横条左底部。 | 与品牌共用 `avatar.png` 过渡 | `assets/illustrations/v3/mascot/home-missed-avatar.png` | — | home:home-missed-cat:/assets/illustrations/v3/mascot/avatar.png | 已接入 |

正式素材按目标路径接入。猫耳按钮、扫码框、暖杏色背景与爱心已用 WXSS 和组件绘制。

## 库存页正式素材

| 文件名 | 使用位置 | 正式素材要求 | 当前实现 | 目标路径 | 匹配词 | 页面引用 | 状态 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `inventory-peek.png` | 「我的库存」暖杏标题区右侧 | 同一只银渐层小咪，两爪搭在卡片边缘，闭眼微笑，保留银灰渐层、白下巴和统一描边，无围脖。透明背景，边缘适合与标题区底部衔接。 | 已接入正式资源 | `assets/illustrations/v3/mascot/inventory-peek.png` | — | inventory:inv-hero-cat:/assets/illustrations/v3/mascot/inventory-peek.png | 已接入 |
| `inventory-empty.png` | 库存为空 | 同一只小咪和简洁的空收纳篮，浅暖色调，无文字，透明背景。 | 现有库存场景图过渡 | `assets/illustrations/v3/scenes/inventory-empty.png` | — | inventory:empty-state:/assets/illustrations/v3/scenes/inventory.png | 已接入 |

牛奶、酸奶、鸡蛋、吐司、药瓶等已有工程插画通过共享映射接入。宠物干粮和厨房常用品的缺口见上表。

## 本地导入

将命名后的 PNG 打入 ZIP，保存到 `assets-inbox`，在项目根目录运行

```powershell
uv run --no-project --with pillow python scripts/import-v3-assets.py
```

已有 Pillow 的 Python 可直接运行 `python scripts/import-v3-assets.py`。默认扫描收件目录顶层 ZIP。已解压的包可用 `--folder <直接子目录名>` 处理。只接入表中登记的文件，`alternatives` 是备选区。

检查报告和原图位于 `assets-inbox/staging/<内容哈希>/`。处理后的 ZIP 移到 `assets-inbox/archive/<内容哈希>/`，原始 ZIP 内容不变。ZIP 结构异常会保留在收件目录。单图异常随可用素材一起记录，修正后把新原图以同名 PNG 打入新 ZIP。已接入的同名资源遇到不同内容时会报冲突，便于人工确认替换。
