# Roadframe 验证记录

[返回项目](../README.md) · [四城驾驶图册](gallery.md) · [引擎说明](engine.md)

生产包在 Linux、Node.js 24.22.3、Chromium 156 / SwiftShader、Playwright WebKit 26.5 和 Firefox 153 下验证。下表中的浏览器检查使用打包后的应用。另用 Vite 开发服务验证涩谷实时地图、两条模块 Worker、设置地图标记后立即起步及关闭页面时的清理。测试脚本只在测试标签页注入观测器，生产网页不暴露调试对象。截图来自实际渲染画面。

## 路口与店面净空

从涩谷站前用 GT 出发，按住 **W** 经分流岛左侧驶入道玄坂。要进右侧的文化村通，可以在接近斑马线前松油门，滑行到约 60 km/h 后短按 **D**。

按 **B** 核对碰撞范围。青色中心线可以跨过，橙色轮廓给车身留出了半车宽。遇到真正的断头路可以倒车，或在路端按 **R** 面向出口回正。触屏设备可从「遥测」面板切换「道路边界」，点击旁边的回正按钮返回道路中心。

下图为相同机位的实际渲染。前两组比较接入实测路口轮廓前后的样子，后两组比较修复前后的两条穿楼街道。车流、行人随拍摄时刻变化。

| 位置 | 修复前 | 修复后 |
| --- | --- | --- |
| 109 前分流岛 | [![分叉处多余的路缘伸入车道](junctions/drive-before.jpg)](junctions/drive-before.jpg) | [![连续路缘和两条转向导线](junctions/drive-after.jpg)](junctions/drive-after.jpg) |
| 同一处俯视 | [![两条带状道路相交](junctions/fork-before.jpg)](junctions/fork-before.jpg) | [![三个开口和圆角分流岛](junctions/fork-after.jpg)](junctions/fork-after.jpg) |
| 站前南侧 | [![建筑首层横穿道路](junctions/south-before.jpg)](junctions/south-before.jpg) | [![墙面退到道路两侧，保留楼上空间](junctions/south-after.jpg)](junctions/south-after.jpg) |
| 站前北侧 | [![店面横跨街道](junctions/north-before.jpg)](junctions/north-before.jpg) | [![保留两侧店面和连续的车道](junctions/north-after.jpg)](junctions/north-after.jpg) |

### 分路口怎么判断

下图的两条路线都能通过。看橙线在哪里断开。主路和侧街连通的地方，路缘和橙线一起让出开口。斑马线、白色引导线和青色中心线都可以压过。两条单行道隔着分流岛平行延伸时，即使地图上估算的路宽相互重叠，直行也要保持在原来那一侧。

| 进入路口 · 按 **B** | 俯视同一开口 · 地图驾驶模式 |
| --- | --- |
| [![车前的两条青色线分别指向道玄坂和文化村通，橙线环绕分流岛](junctions/route-choice.png)](junctions/route-choice.png) | [![俯视可见分流岛及几处 T 形路口的开口](junctions/map-edges.png)](junctions/map-edges.png) |
| **持续加速 · 道玄坂** | **减速右转 · 文化村通** |
| [![持续加速从左侧驶出](junctions/dogenzaka.png)](junctions/dogenzaka.png) | [![右转完成，右侧支路也有开口](junctions/bunkamura.png)](junctions/bunkamura.png) |

### 两幅路与匝道

下面两组都用 GT、白天、干路和离线地图。每组分别从同一个起点按住 **W** 同样长的时间。路宽会改变车速和横向位置，因此前后画面的相机位置略有差别。对比基准是 [97831c6](https://github.com/Kaelisth/roadframe/commit/97831c62dee9eb46ad4a459b01303b75fc809263)。

| 地点 | 旧路宽 | 修复后 |
| --- | --- | --- |
| 明治通，27.55 秒 | [![两幅路面重叠，内侧车道线消失](junctions/meiji-before.png)](junctions/meiji-before.png) | [![两侧车道线清晰，中央分隔带在支路让开](junctions/meiji-after.png)](junctions/meiji-after.png) |
| 池尻入口，37.05 秒 | [![匝道宽度与整条高速主路相同](junctions/ikejiri-before.png)](junctions/ikejiri-before.png) | [![单车道入口与左边主路各自保留车道线和护栏](junctions/ikejiri-after.png)](junctions/ikejiri-after.png) |

明治通在斜支路附近的两条单行道中心相距约 8.7 米。旧地图每一幅都按 13 米铺设，两幅车道互相覆盖。现在该段每幅按 7.25 米估算，车道之间留出分隔带，横穿支路仍有完整开口。池尻入口按一条 4.36 米的匝道处理，汇入宽约 7.52 米的首都高速主路。地图带宽度、车道数或本地测绘剖面的路段优先使用这些信息。

### 复查方法

在项目根目录运行。浏览器检查需要 Python Playwright 与 Chromium，使用 `CHROMIUM_PATH` 可指定本机浏览器。下面的 URL 指向正在运行的生产包。

```sh
node --test tests/mvtSeams.test.mjs tests/roadDetail.test.mjs tests/junctions.test.mjs
node tests/roadClearance.mjs --all
node tests/atlasPassages.mjs
node tests/atlasCuts.mjs
node tests/atlasTurns.mjs
node tests/atlasTurns.mjs --outer
node tests/atlasTurns.mjs --lanes
python3 tests/browser/junctions.py http://localhost:3000/ --continuous
python3 tests/browser/roadPlan.py http://localhost:3000/
python3 tests/browser/junctions.py http://localhost:3000/ --right --phone --portable dist/download/Roadframe.zip
```

### 车道净空

`roadClearance.mjs` 按八个出发地点各自的九张瓦片，联合检查相邻路段。修复前有 546 段能生成门店的近地墙面横过道路中心线。修复后检查整条车道的宽度和高度，覆盖 386,404 条近地墙段和 42,554 个路灯、信号杆、绿植、招牌的安装点，未检出侵入。进一步加上 `--all` 遍历 14 个区域的 441 张瓦片，对照 79,721 段道路的全宽和离地 0.16–3.1 米的高度，抽检 695,620 条墙段、255,947 个山路建筑竖面和 87,924 个设施安装点，没有检出侵入。这里统计的是各区域的采样记录，邻区可能覆盖同一地点。检测不包含高处树冠、悬臂和实时第三方实景模型。

`atlasPassages.mjs` 在涩谷站附近两处旧版店面横穿道路的地点分别驾驶 GT。每次在距旧墙面 9 米处起步，通过后再开 9 米。两头分别测试，横向位置取中线及其左右 1.35 米，入口速度为 30 / 60 / 120 km/h，物理更新频率为 20 / 60 Hz。全程使用车辆动力和碰撞模块，持续踩油门。

| 路段 | 通过次数 | 物理子步 | 贴边、误刹、回正、错层 |
| --- | ---: | ---: | ---: |
| 神宫通（神宮通り） | 36 | 3,980 | 0 |
| 井之头通（井ノ頭通り） | 36 | 3,978 | 0 |

另取 OpenFreeMap 的 `20261214_190122_pt` 版本，解码涩谷九宫格所在的 4 份 z14 父瓦片。对应的 9 张 z15 瓦片含 8,266 段道路、87,901 段近地墙面和 5,695 个设施安装点，按相同规则未检出侵入。以 GT 从站前持续加速 42 秒，与离线数据同速重放，840 个采样时刻的水平位置和车速在保留三位小数后相同。联网数据会更新，以上结果仅对应这次取样。

### 路口和接缝

- `atlasCuts.mjs` 对 14 个内置区域的 441 份瓦片逐对核对。选择方向连续、等宽同层且两侧各有至少 3 米直线的 2,406 处接缝。高度采样产生的共线短段连续计量，按落点投影逐段核对归属。在筛选等宽道路前，还对跨 z14 父瓦片的 149 处地面单行主、次干道接缝核对路宽，两侧差值均小于 2 厘米。2,406 处接缝各以 120 km/h 从中心和两侧分别双向行驶 4 米，共 14,436 次。逐步检查位移、速度、前进距离和出缝后的路段归属。这里直接控制运动向量，急弯、变宽和转向另测。`mvtSeams.test.mjs` 还复现了玉川通隧道口、东百老汇斜交、山手通分流与涩谷高速公路宽度变化。
- `atlasTurns.mjs` 在同一批地图上找到 10,193 个至少有三个方向的同层交点。按选定出口提供运动向量，用两段直线和一段弧线验证连接。73,808 次定向通过中有 1,122 次涉及不足 2.6 米的短段，使用更短的切线和更细的步长。没有选错出口、额外位移或意外减速。测试允许逆行，不含两条射线夹角小于约 53° 的回头弯。它单独验证碰撞求解，不代表车在任意车速都能转过来。涩谷 109、首都高和曼哈顿双层桥有独立测试。
- `atlasTurns.mjs --outer` 用 120 km/h 在近直行的接续处靠两侧通过，横向偏移取车身中心允许范围的 86%，不打方向。19,120 个候选起点中，10 个越出离线数据范围。其余 19,110 次共走了 926,952 个物理子步，驶出路段全部正确，未检测到额外位移或卡停。390 次驶近下一处封闭路端时有主动减速，独立核对制动与贴边状态。
- `atlasTurns.mjs --lanes` 从两个方向的偏置位置转弯。横向偏移取较窄道路上车身中心允许范围的 50%。筛选转角约 46°–105°、两段都至少 5.9 米且较窄一段不宽于 13.24 米的同层街道，排除专门建模的跨层通道。72,644 条候选轨迹中有 24 条起点超出样本范围。其余 72,620 次转向共 2,886,360 个子步，逐步核对位置、速度和最终匹配的出口，没有选错出口、额外位移或意外减速。
### 实车、立交和桥面

- `terrainContacts.test.mjs` 检查格莱奇车站支路、日光连廊下的净高、湾桥东西向四条匝道和旧金山市内引道。用竖向射线对比轮下高度和柏油面三角形，并检测钢梁与桥墩是否占用行车空间。
- `marin.test.mjs` 对金门大桥两幅车道及桥头约 5.49 公里的网格取样 61,435 次，轮下高度和柏油面三角形的最大偏差为 2.78 毫米以内。另对 13,798 个桥体构件抽查净空，在主跨南北两向各以 412 km/h 走 2,052 米，未触发贴边。
- `junctions.test.mjs` 检查不同夹角的 T 字路口、缓分岔、五路交汇、立交、平行道路、断头路回正、调试线释放和模型切换。涩谷站前真实路网上的 56 趟 GT 测试以 20 / 60 Hz 模拟前进和不同打方向时机，均从两个有效开口之一驶出。另让车库的七辆车分别在两种步长下持续全油门驶入道玄坂。从分流岛入口到下游约 65 米的区间内，检查车速、方向变化和车身净空，覆盖岛尾。另按大西洋大道、南街、外苑东通和亚历山大大道的局部几何重建相邻岔口，对比内侧、外侧和正中的轨迹、不同步长和两种路段顺序。测试还以 216、267.84、396 km/h 在对称且可反向定义的 13 米宽入口驶入 7.52 米宽的出口，核对车辆全程留在路内、回正时不损失纵向动量，并在转向输入后立即交还控制。明治通的回归场景还让一条斜街穿过中心相隔 8.7 米的两幅单行道。先贴近边缘直行，再从同一个开口转向掉头，左右镜像与两种路段排列顺序分别测试。
- `tests/browser/junctions.py` 用真实按键或触控事件驾驶，模拟步长 50 ms，在入口、路中和出口渲染。GT 持续按住油门通过涩谷 109 前约 129–140 km/h，明治通与国道 246 交汇处约 170–179 km/h。松油门后右转约 54–60 km/h。单文件模式用本机临时端口直接读取压缩包内的 HTML，拦截其他请求。读完文档即切入离线网络环境。页面退出后，Three.js 的几何体和纹理、WebGL 的缓冲、纹理、VAO、帧缓冲、渲染缓冲和程序均无残留。
- `--continuous` 从涩谷按住 **W**，模拟驾驶 45 秒。GT 经过 5 张 z15 瓦片，行驶约 2.45 公里，局部坐标原点重置 1 次。第 41–45 秒经过池尻汇入口时，仪表从 260 升至 268 km/h，未读到降速。路程统计跳过原点切换的一步。在软件 WebGL 环境下，只渲染 10 个检查点，其他时间照常计算驾驶和碰撞。同一命令还从明治通模拟驾驶 32 秒，渲染 8 个检查点。最后 6 秒经过斜支路时，120 次读数都在本侧，没有误报逆行。这项检查不衡量实时帧率。

## 极速、车顶和水面

以下记录来自 Chromium / SwiftShader 运行的生产包。使用固定模拟步长，指定帧实际渲染到 WebGL。耗时是游戏内计时，不能据此推算设备帧率。

- `tests/browser/fullThrottle.py --vx` 在金门大桥用 W 拉到 8 挡。HUD 在 18.05 秒显示 412 km/h，50 ms 帧间最大位移 5.723 米以内。全力刹停用去 286.36 米。读取两批车身绘制时的 WebGL uniform，翼面和支架共用行程，极速时 0.173 米、0.022 弧度，制动时 0.213 米、0.787 弧度，停车后全部回零。切换画质和相机后销毁，Three.js 与 WebGL 六类对象计数归零。
- `tests/browser/fullThrottle.py` 在金门大桥内置路网从静止全油门起步，只按 W。F6 在约 13.9 秒时显示 332 km/h，八挡。50 ms 帧间最大位移 4.612 米以内。随后按 S 制动约 192 米，再切换画质、三种视角和窗口尺寸。
- `tests/browser/drive.py` 在确定性街区用 GT 连续跑过七张中心瓦片，约 6.35 km，稳定在 268 km/h。三次移动原点时相机相对位置的最大偏差小于 10⁻¹⁰ 米。开关道路边界八次后回到原始几何体数。再切源、切天气和视角，等待九张新来源瓦片驻留后关闭页面。
- `tests/browser/shibuya.py --east` 在 846 × 494 桌面和 387 × 805 触屏模拟下开过车站东口、高架下方和国道 246 路口。两次峰值 206 km/h，三段路的最大横向偏差不超过 0.93 米。切换 Fast、传送巴黎并返回，关闭后几何体和纹理均为零。
- `tests/garage.test.mjs` 比较七种车型在 20、60、144 Hz 下的加速与制动。`tests/cup.test.mjs` 检查专业组的动力、不同路宽与入弯制动、发车后切换车型时的配速一致性。2.2 km 宽直道上，四组最快对手分别达到 199.5、262.1、299.3 和 324.7 km/h。
- `tests/optics.test.mjs` 检查立面采样、停驶反射、浮动原点、切城清理、阴影坐标、车身深度、裁剪位置及渲染失败时的状态恢复。不同分辨率下用投影矩阵验证亚像素对齐，最高测试到 2730 × 1536 横屏、1080 × 2100 竖屏。

### 直线计时与桥面遮挡

- `tests/browser/launch.py --vx --link --zh` 在生产包实测 0–100、200、300、400 km/h 分别为 2.264、4.854、9.205、16.775 秒。1 km 用时 14.967 秒。继续加速到 412 km/h，第 18.35 秒开始制动，全程 23.65 秒。100–0 刹停距离 19.56 米。
- `tests/browser/launch.py` 在金门大桥从静止起步，使用普通油门，中途暂停再继续，冲线后按住制动。F6 加速到 100、200、300 km/h 分别用时 2.193、5.181、10.944 秒，四分之一英里用时 8.845 秒，1 km 用时 15.753 秒，峰值 332 km/h。100–0 km/h 的制动距离 19.16 m 在仪表上显示为 19.2 m。
- 20 Hz 和模拟 10 Hz 都在 6.70 秒达到 233 km/h。另在触摸模拟下每隔 400 ms 推进一帧，丢弃超出 100 ms 的时间，防止切回页面后车辆一次跳过多个街区。暂停期间计时不增加。制动灯在停车后保留 550 ms，松开重按即倒车。
- 1240 × 732 桌面，Fast，真实车速 321 km/h 时，金门大桥里程约 724 m 的复现点曾丢失车道线。逐层读取线性颜色后定位为 2010 m 的连续底板在特定投影下覆盖了路面。将宽板分为最多 32 m 的共端点单元后，绘制结构前后的取样颜色完全一致。路面和钢梁的绘制批次不变。`tests/landscape.test.mjs` 同时检查金门与布鲁克林两座大桥的端点和长度。

### 反光的连续性

`tests/browser/reflections.py` 使用固定 30 Hz 时钟，采集不含界面文字的 WebGL 画布。明治通使用 576 × 360 的原车追尾镜头，从静止踩下油门，逐帧跟踪同一组车身顶点，投影后以 σ = 0.63 像素的高斯核和双线性插值采样。水面使用 480 × 302 的固定朝向检查镜头，沿海岸匀速移动，比较固定矩形中的像素。前后版本使用相同视点、光照、时钟、取样区域和序列长度。

表中亮度按 sRGB 码值加权，范围 0–255。变化量为相邻两帧样本亮度差的绝对值均值。大幅变化占比统计差值超过 16 的样本。两项均包含真实运动和遮挡变化，不能直接视为纯闪烁率。对照版本是 `73c0613`。

| 场景 | 帧数 × 每帧采样点 | 变化量，原版 → 本版 | 大幅变化，原版 → 本版 |
| --- | ---: | ---: | ---: |
| 明治通，GT 车顶 | 27 × 153 | 11.12 → 4.39 | 23.33% → 3.67% |
| 明治通，GT 后窗 | 27 × 164 | 4.33 → 1.89 | 5.39% → 0.05% |
| 明治通，Fast 车顶 | 20 × 153 | 17.19 → 8.20 | 41.90% → 15.45% |
| 明治通，Fast 后窗 | 20 × 164 | 5.47 → 2.79 | 6.93% → 1.64% |
| 金门大桥，黄昏海面 | 25 × 7208 | 7.08 → 0.33 | 9.22% → 0.03% |
| 挪威海岸，横向涌浪 | 19 × 7684 | 6.45 → 1.24 | 9.23% → 0.12% |

金门大桥的取样区域平均亮度从 183.0 变为 183.9。另用短序列检查大苏尔太平洋海岸、东京湾、摩纳哥港和河口湖。脚本还检查画面明暗层次与 WebGL 错误。完整驾驶测试在主动释放上下文前核对 Buffer、Texture、VertexArray、Framebuffer、Renderbuffer 和 Program 的创建与删除，记录均归零。

```sh
base=http://127.0.0.1:3000/
python tests/browser/fullThrottle.py "$base"
python tests/browser/drive.py "${base}?source=mock&quality=fast&car=gt&lang=en"
python tests/browser/shibuya.py "$base" --east
python tests/browser/shibuya.py "$base" --east --phone
python tests/browser/launch.py "$base" --link
python tests/browser/launch.py "$base" --phone --zh --ms 100
python tests/browser/launch.py "$base" --phone --compact --ms 400 --ui
python tests/browser/reflections.py "$base" --city meiji --frames 27
python tests/browser/reflections.py "$base" --city meiji --fast --frames 20
python tests/browser/reflections.py "$base" --city gate --frames 25
python tests/browser/reflections.py "$base" --city atlantic --frames 19
for site in bixby rainbow monaco fuji
do
  python tests/browser/reflections.py "$base" --city "$site" --frames 7 || exit 1
done
```

## 明治通与首都高速 3 号涩谷线（早期版本）

`tests/browser/shibuya.py` 使用生产包与内置 OSM 底图，`--east` 从车站东口往南开，`--express` 从青山侧上高速。两条路线各跑一次桌面和一次 `--phone` 竖屏。这里是包含后处理的指定单帧，Fast 帧取自沿途不同地点。SwiftShader 只用于检查绘制内容和资源生命周期，无法代表真机帧率。

| 路段、画质和时段 | 846 × 494 桌面，绘制次数 / 三角形 | 387 × 805 触摸模拟，绘制次数 / 三角形 |
| --- | ---: | ---: |
| 明治通东口起点，High 雨后夜景 | 99 / 1,114,281 | 91 / 781,479 |
| 明治通高架下方，High 夜景 | 90 / 766,237 | 90 / 614,713 |
| 明治通国道 246 附近，Fast 夜景 | 35 / 365,482 | 30 / 293,098 |
| 首都高速青山侧，High 黄昏 | 92 / 1,014,920 | 91 / 907,982 |
| 首都高速向西巡航末端，Fast 黄昏 | 26 / 335,957 | 23 / 239,596 |

- 明治通经车站、高架底部到南侧弯道。按住加速实测峰值 120 km/h，单步不超过 1.667 米。首都高速西行巡航经过三张中心瓦片，沿左车道行驶 1,249.82 米，峰值 60 km/h。路书长度含终点容差为 1,252.38 米。
- `tests/shuto.test.mjs` 对行驶面和两侧边界按实际车道采样，检查桥面和接缝的高度、下方道路与临街建筑的净空。`tests/meiji.test.mjs` 分别检查街道设施的三个细节层级、材质、图集、树木与延迟加载。
- 四次均切换画质、离开东京再返回。销毁后 Three.js 的 geometries / textures 为 0。独立拦截 WebGL2 的创建与删除，在 `forceContextLoss()` **之前**检查 Buffer、Texture、VertexArray、Framebuffer、Renderbuffer、Program，四次全部为 0。包括渲染器构造时分配的占位纹理和内部帧缓冲。触摸版在最后一处路边建筑收檐微调之前测量，桌面版在微调之后测量。

## 航拍摄影

`tests/browser/drone.py` 在生产页面上操作真实按键、摇杆与快门。测试替换游戏时钟，不改相机。移动端使用 Chromium 触摸事件，同时按住左摇杆和上升键，取消两根手指后检查位置稳定。另检查 320 × 568、710 × 320、568 × 320、844 × 390 及 387 × 805 五种布局下控件的中心可点击。

| Chromium / SwiftShader，涩谷黄昏，内置底图 | 站前起飞帧 | 十字路口俯拍帧 | 实际 PNG 尺寸 |
| --- | ---: | ---: | ---: |
| 桌面 850 × 510 High | 69 次绘制，938,249 个三角形 | 55 次，734,640 个 | 2560 × 1536 |
| 竖屏 387 × 805 Fast | 23 次绘制，206,087 个三角形 | 27 次，354,461 个 | 923 × 1920 |

这是航拍版本的单帧记录，包含后处理。软件渲染器上导出大图有明显等待，受并发负载影响。第一次并发运行桌面导出超过 180 秒的测试时限。优化完全向下的天空计算后重跑，桌面 66.63 秒、竖屏 30.33 秒。负载不同，无法单独量化优化带来的加速。这些时间不代表硬件加速设备的表现。两次降落前后相机位置、四元数和视场角一致。飞行中关闭页面，Three.js 的几何体与纹理计数、底层 Buffer、VAO、Renderbuffer 和 Program 均为零。Three.js 的 4 个占位纹理和 3 个内部帧缓冲随上下文释放，最终存活对象为零。

`tests/drone.test.mjs` 覆盖高纬度、跨瓦片和坐标重置、74 m/s 障碍物接近、迟到的测绘数据、跟踪爬升、触屏中断、徒步机位以及倾斜和宽幅构图的天空判断。`tests/envelopes.test.mjs` 对三个机位各模拟 43 秒，每 0.1 秒检查一次朝向车辆的视线段（取半径的 20% 至 100% 区域），本轮 1,290 个采样时刻没有建筑屋顶穿过被检查的线段。

## 涩谷立面与谷地

`tests/browser/shibuya.py` 在 Chromium 生产包阻断 OpenFreeMap 请求，用内置真实地图依次加载涩谷、巴黎、涩谷。脚本只在测试标签页覆盖检查机位。第一个机位位于站前广场上方 143 米，第二个机位在 242 米处朝北看。`--phone` 检查触控竖屏，`--output 目录` 保留实拍。检查切入 Fast 后的纹理释放、退出再进入东京的加载、着色器报错、地面法线和最终像素读回。日间每个机位的近黑像素比例必须小于 0.8%。

`tests/envelopes.test.mjs` 校验 643 个源轮廓、纹理方向和标高，检查测绘图缺失时道路图完全一致，并核对 7,000 组树冠与坡地网格。摄像机在三处位置做向下射线与路面高程比对。站前接入细分地面时共绘制 18,248 个地面三角形，未发现零法线。切城及画质切换后，离开区域的图像解码不能覆盖新区。最后一帧关闭前的底层计数和上下文释放后的存活量分别检查。

## 挪威海岸、跨岛驾驶和徒步

`tests/browser/atlantic.py` 通过游戏内的观光巡航或模拟标准手柄实际驾驶。测试脚本单独解码 `fv64.bin`。根据每一步车辆在道路横断面中的横向位置与超高，计算车轮基面应有的高度。下表的误差反映驾驶与游戏测绘模型的一致性，不能用来推断公路测量误差。里程按车辆轨迹计算，到达终点判定圈即结算。

| Chromium / SwiftShader，生产包 | 行驶里程 | 最高时速 | z15 中心瓦片 | 原点重置 | 最大高度差 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Vevang 向东，白天，高画质，观光巡航 | 8104.75 m | 48 km/h | 21 | 3 | 0.96 mm |
| Kårvåg 向西，深夜，390 × 798 流畅档，公路杯 | 8107.39 m | 119 km/h | 21 | 3 | 0.07 mm |
| 浏览器拒绝创建 Worker，主桥 → 巴黎 → 主桥，向西巡航 | 3957.40 m | 48 km/h | 10 | 1 | 0.99 mm |

移动视口杯赛使用 F6。16 个门，第一名，模拟计时 4:10.30。脚本加速逻辑时钟，在指定路段实际绘制追尾、驾驶舱和俯瞰视角。不能用该计时估算手机帧率或实际操作难度。

`coastWatch.py` 在主桥东侧停车，沿步道自动行走，用指针控制望远镜追踪地标、渔船和自己的车，检查三个观察点、相机、奖励、脚步声和返回车位。行驶和徒步用例各自触发真实 `pagehide` 清理路径。检查 Three.js 的几何体和纹理，以及 WebGL 的 Buffer、Texture、VertexArray、Framebuffer、Renderbuffer、Program 计数归零，并等待 AudioContext 关闭。

```sh
export CHROMIUM_PATH=/usr/bin/chromium
python tests/browser/atlantic.py http://127.0.0.1:3000/ --time day --course vevang --quick
python tests/browser/atlantic.py http://127.0.0.1:3000/ --course karvag --quality fast --phone --time night --cup
python tests/browser/atlantic.py http://127.0.0.1:3000/ --course atlantic --quality fast --blocked --lifecycle --quick
python tests/browser/coastWatch.py http://127.0.0.1:3000/ --time dusk
```

## 云层和摄影布光

`tests/browser/skylight.py` 在 Chromium / SwiftShader 生产包中观察了实际提交的云层绘制、摄影画面及退出后的 GL 资源。使用纪念碑谷内置街区，暂停确定性时钟，在相邻检查点之间保留云层更新、跳过重复的城市绘制。以下数据用于功能和资源回归，不能用来推断硬件帧率。

| 视口 | 两轮完整云层更新后的贴图宽度 | 黄昏和夜间布光 | 退出后的资源 |
| --- | --- | --- | --- |
| 桌面 846 × 474 | 1792 | 太阳和月亮投影均在右上三分点，实拍 PNG 2560 × 1434 | 全部为 0 |
| 竖屏触控模拟 362 × 738 | 1280 | 中英文面板、轻点隐藏、星图旋转、复位与返回驾驶通过 | 全部为 0 |

两组均在切换流畅、精致、雾天和晴天后验证。计数包含 Three.js 几何体和纹理及 GL 的 Buffer、Texture、VertexArray、Framebuffer、Renderbuffer 和 Program。手机一行使用浏览器模拟触控和视口，真机功耗需另测。

```sh
python tests/browser/skylight.py http://127.0.0.1:3000/ --print
python tests/browser/skylight.py http://127.0.0.1:3000/ --phone
```

## 初版重构的历史基线

### 构建和回归

```sh
npm ci
npx tsc --noEmit
npm test
npm run bundle
```

初版重构通过 90 项 Node 测试，包含此前的道路、气候、材质、音频、地标和资源回收用例。`npm run bundle` 会执行 `npm run build`、`npm run portable` 并生成下载页。从 Git 归档重新安装并完整构建，静态站点和单文件版与测试产物逐字节一致。本轮浏览器检查使用的生产入口为 `index-DHMhGVtI.js`。离线应用缓存包括 13 个文件，共约 1,140 KiB。下载包中有一个自包含 HTML，静态部署包中有 22 个文件。校验值写在 `dist/download/SHA256SUMS.txt`。

## 画面开销

从 OpenFreeMap 加载涩谷 z15 九宫格。在 640×420 测试视口暂停驾驶，锁定夜间湿路视角，等待缓存稳定后取样。电影效果依次打开、关闭、再打开，恢复后与首轮计数一致。

| High 视角 | 电影效果 | 参与绘制的瓦片 | Draw calls | 三角形 | Three 纹理数 |
| --- | --- | ---: | ---: | ---: | ---: |
| 正常追尾 | 开 | 2 | 38 | 162,128 | 25 |
| 正常追尾 | 关 | 2 | 34 | 162,124 | 20 |
| 全九格检查 | 开 | 9 | 76 | 2,558,552 | 25 |
| 全九格检查 | 关 | 9 | 72 | 2,558,548 | 20 |

全九格检查将测试相机临时抬至 4,400 m，强制所有瓦片进入视锥。这一帧提交 1,512 棵树、2,160 簇灌木、910 个灯杆、607 组信号设施、2,282 个行人实例、550 个招牌和 42 个航空灯。日常三种视角按街区裁剪。正常追尾样本只提交 32 棵树、22 簇灌木、21 个行人和 51 个招牌。

本轮合并车身和跨格设施、优化泛光及裁剪之前，电影效果开启时同机位测得 50 次绘制，全九格压力视角测得 131 次。正常追尾固定机位达到了 40 次以内的目标。全九格压力视角和湿路更新镜面的帧仍可能超过这个目标。

### 同一视角的画质对比

在 1440×860 视口使用白天干路，下面两张图取自相同车位和镜头角度。可以对照左侧树冠、街角行人、右侧建筑投影及车身轮廓。点击图片可查看原分辨率。

| 精致 High | 流畅 Fast |
| --- | --- |
| [![涩谷白天高画质](shibuya-high.jpg)](shibuya-high.jpg) | [![涩谷白天流畅画质](shibuya-fast.jpg)](shibuya-fast.jpg) |
| 39 次绘制，197,023 个三角形 | 25 次绘制，188,947 个三角形 |

同一位置切至夜间湿路，High 刷新倒影时测得 58 次绘制、301,150 个三角形。计数随视角、交通分布、镜面和阴影刷新、机型及地图更新变化。

### 静态网格数组占用

`node tests/profileTiles.mjs` 可用模拟数据复测。提供含 `14-x-y.pbf` 文件的本地目录路径，可测四城对应的真实父瓦片。下表为同一批真实几何的数组长度比较，包含位置、索引、附加属性等。法线与颜色由浮点改为归一化的有符号和无符号字节。数值不含地图库、纹理、实例和渲染目标，不能用于估计整个进程的峰值内存。

| 九宫格 | 静态三角形 | 浮点颜色与法线 | 压缩后 |
| --- | ---: | ---: | ---: |
| 东京 | 1,030,870 | 112.78 MiB | 79.00 MiB |
| 旧金山 | 960,174 | 92.52 MiB | 64.93 MiB |
| 纽约 | 975,900 | 92.68 MiB | 64.97 MiB |
| 巴黎 | 849,492 | 82.24 MiB | 57.64 MiB |

## 驾驶与浏览器

| 脚本 | 检查范围与结果 |
| --- | --- |
| `cityVisuals.py --live` | 四城真实瓦片、四座地标锚点及屋顶重叠检查，路缘地砖、女儿墙、灯牌和电影效果。地标锚点上方均无普通建筑屋顶。纽约航拍视口移至帝国大厦附近。 |
| `roadTrips.py --live` | 模拟标准手柄，四城各从预设点吸附上路。起步道路分别为 tertiary、service、secondary、primary。各行驶约 14.7 m 后达到 54 km/h，单次位移最大约 0.75 m。 |
| `drive.py`（早期动力配置） | 模拟道路，50 ms 固定时间步，最高 120 km/h，约 2.97 km，经过四个瓦片地址和一次原点移动。相机与车的水平相对位置误差小于 10⁻¹⁰ m。八轮边界开关后几何数恢复到 27。 |
| `quality.py` | 三种时段下切换 High 与 Fast，检查像素比上限、干湿路面帧缓冲差异和释放。追加 `--ldr` 模拟无法渲染至浮点颜色附件的 WebGL 2 设备，同一套检查通过且 `gl.getError()` 为 `NO_ERROR`。 |
| `devices.py` | Chromium 触摸事件测试三指油门、转向和高速档，校验中断松手、雨天驾驶舱、语言切换、车漆、自定义城市和干净画面。方向和踏板均可命中，控件无重叠。 |
| `immersion.py` | 传送、左右行、视角、雨滴与雨刮、天气同步、声音和电台播放及失败回退。天气和电台用可重复的响应及音频样本。 |
| `resilience.py` | 禁用 WebGL 和 Worker 后地图仍可驾驶、标点和换城。模拟 WebGL 中断后恢复九格街景、车漆、湿路、地图标记和调试线。 |
| `offline.py` | 首次缓存后断网重载网页。单文件包含两个内联 Worker，开车和关闭正常。本机 Chromium 策略拦截 `file://`，此项用离线空白文档加载相同 HTML 字节。 |
| `compatibility.py` | WebKit 和 Firefox 分别打开网页与本地 `file://` 单文件，切换语言、地图标记、传送巴黎和加速。WebKit 走 WebGL 2，离线和在线两次首屏均有 97.95% 像素超过测试亮度阈值。当前无头 Firefox 自动使用二维地图。 |
| `embedded.py` | 在两个不同端口模拟跨域预览。子目录内分别进入轻量地图和 WebGL，检查两条 Worker 资源路径、弹窗焦点、关闭弹窗后立即起步、手动暂停和地标标记。 |
| `downloads.py` | 四种视口、中英界面、实际点击下载，核对 ZIP 校验值和逐文件解压内容。 |

触控尺寸为 320×568、568×320、390×844、844×390、667×375、360×740、768×1024 和 1024×768。以上为浏览器模拟，未测实体手机发热、续航或各型号峰值帧率。长距离驾驶用固定时间步推进，在检查点真实渲染，验证连续性和回收，不能据此推断硬件帧率。

## 网络与释放边界

- Google 端点使用无效凭据实测返回 HTTP 400。另模拟 403、429、断网及带纹理 GLB 成功路径，检查凭据只在请求头中、影像署名、路面保留和关闭恢复。未使用付费密钥，真实摄影测量的覆盖范围和高差仍需在目标地点确认。
- 单项测试结束时，`renderer.info.memory` 的 geometries 与 textures 均回到 0。显式释放后，在丢弃上下文前记录的 Buffer、VertexArray、Renderbuffer、Program 均为 0。Three 内部占位纹理与临时帧缓冲最多仍有 4 和 3 个，丢弃上下文后所有跟踪的 WebGL 资源归零。音频测试同时确认 AudioContext 进入 closed。
- 实时地图和天气结果会随上游变化，公共电台也可能受地区、格式或服务可用性限制。离线回归不需要个人密钥。

## 复现浏览器测试

先执行上面的构建命令，再于项目根目录运行 `python -m http.server 3000 --bind 127.0.0.1 --directory dist`。另开终端，使用装有 Python 和 Playwright 的环境。

```sh
python -m pip install playwright
python -m playwright install chromium webkit firefox
base=http://127.0.0.1:3000
for suite in quality devices immersion resilience drive offline compatibility
do
  python "tests/browser/$suite.py" "$base/index.html" || exit 1
done
python tests/browser/quality.py "$base/index.html" --ldr
python tests/browser/downloads.py "$base/download/"
python tests/browser/embedded.py
python tests/browser/cityVisuals.py "$base/index.html" --live
python tests/browser/roadTrips.py "$base/index.html" --live
```

需要系统浏览器时可指定 `CHROMIUM_PATH`。后两个脚本去掉 `--live` 可使用确定性模拟瓦片。诊断地标时给 `cityVisuals.py` 添加 `--pictures 路径` 即可留存检查画面。
