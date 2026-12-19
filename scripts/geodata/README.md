# 开放城市测绘数据

## 涩谷区

[日本国土交通省 Project PLATEAU](https://www.mlit.go.jp/plateau/open-data/) 提供的 2025 年涩谷区 3D 都市模型，依据 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) 使用。PLATEAU 数据目录的条目为 `13113_bldg_lod2_no_texture` 和 `13113_tran_lod3`。脚本内保留了数据集版本对应的官方地址。

- `shibuya.py` 按建筑 ID 还原 Draco 网格，转换 ECEF 坐标到起点相对米制平面，从主要屋面高度截取若干水平剖面。去除面积很小的碎片，保留内院，在 0.1 米格网上简化轮廓。`shibuya.bin` 包含中心点距出生坐标 365 米以内的 643 栋建筑，共 1,276 个高度剖面。数值量化精度不等于测绘精度。
- `frontage.py` 使用同一地区的有纹理版本 `13113_bldg_lod2`。从两个 Draco 数据块的批次表读取建筑层数。将沿街立面分成 25 厘米采样格，按重心坐标回查航拍纹理，取每层的中位色。输出 `shibuya-fronts.json`，记录路口 5 栋楼的 13 面墙、外墙高度、层数和色彩。分层使用等高近似，屋檐和退台对齐实测剖面。店铺内部、广告、露台与折纸鹤是艺术重建。首层商业门面只使用色彩统计。
- `shibuya_skin.py` 将 `13113_bldg_lod2` 的建筑按 `gml:id` 对到已烘焙的剖面。保留三角面、坡屋面、退台和公共的首层切高。剔除重复面后重新排布 16,271 片相连纹理区域，挤出边缘色、做曝光校准，合成 2,560² 的 `shibuya-cladding.webp`。`shibuya-shells.bin` 含 643 栋建筑的 132,982 个三角面，按四个 z15 瓦片编排，局部顶点以 1/64 米量化。一栋楼的多个部分可以分属不同瓦片。商业立面和手工地标保持自己的展示优先级。缺少颜色的墙面、窗内照明、玻璃反射与楼层划分由着色器重建。
- `yamanote.py` 从涩谷、港、目黑、世田谷四区的 2025 年 PLATEAU LoD2 建筑简化出近 1.82 公里范围内 6,684 栋远景建筑、210,318 个三角面。`shibuya-skyline.bin` 只绘制 404 米外的部分，不重复叠加近景。`shibuya-hills.bin` 由日本国土地理院高程瓦片 DEM5A 和 DEM 补点并滤波生成，20 米间距，257 × 257 个采样点。站前广场和轨道基准锁平，坡度与外围边界经过平滑处理。
- `shibuya_canopy.py` 对涩谷附近的全国最新写真（シームレス）进行投影、局部色调校正、植被覆盖率提取和聚类。`shibuya-basin.webp` 为 1,280² 地表色彩参考，`harajuku.bin` 记录 7,000 组远景树冠中心、估计半径与高度。近景树木独立绘制。未将原始瓦片打包。出典：[国土地理院ウェブサイト](https://maps.gsi.go.jp/development/ichiran.html)，国土地理院の標高タイルと全国最新写真（シームレス）を加工して作成，[PDL 1.0](https://www.gsi.go.jp/kikakuchousei/kikakuchousei40182.html)。
- `meiji.py` 合并涩谷站东口的 `frn`、`tran`、`veg_SolitaryVegetationObject` 三个 LoD3 图层与 `brid_Bridge` LoD2 网格。以道路和标线的相邻高程估算局部基准面，用 2 厘米格网合并路面与 7 类铺装细节。灯具与树群保留实际坐标，分别驱动地面光照与分枝树模型。两段连廊的下方按通行净空重新建模，补齐被上盖截断的路面。`meiji.bin` 按远景桥梁、中景设备、近景栏杆的顺序排列，分级共用一个 16 位索引缓冲。复现 OSM 东侧扩展时在 `districts.mjs` 缓存目录后附加 `tokyo` 参数。
- `shuto.mjs` 依据东京区块、OSM 线位和 PLATEAU 桥墩位置复算桥架。用地面道路实际半宽筛选柱脚，保留 34 组共 60 根立柱、38 个上部设施站位。`src/map/shuto.ts` 按测绘桥面高程进行分段三次插值，并在尚未分离的匝道共用坡面。超出调查段后按地面或原有地图层级收坡。路牌、入口收费棚、桥底灯和梁柱外形由程序建模，非实时交通设施。近站 286、303 号屋面临桥一侧分别做不超过 1.61 m 和 2.03 m 的平面校准，固定相邻一侧。线位、路网衍生文件按 ODbL 共享，测量模型来源同上。
- `crossing.py` 提取涩谷站前路口及相接路段的 LoD3 车道、人行道边界，合并、裁剪并生成路缘。`crossing.bin` 存放其平面轮廓。路面材质、斑马线、广告、玻璃、邻近细部和交通信号均为本项目重建。
- `src/workers/shibuya.ts` 只在匹配的真实瓦片启用剖面，按占地替换重叠的 OSM 建筑。109 展示模型拥有优先权。`scramble.ts` 对齐真实路口。模拟路网不会混入这一组建筑或道路。数据由 Worker 导入，无需向玩家提供额外的下载服务。

复现时在仓库根目录运行以下命令。Python 环境及下载缓存可放在仓库外。普通开发、打包和游玩无需安装这些工具。

```sh
python -m pip install DracoPy==2.2.0 numpy==2.3.5 shapely==2.2.0 pyproj==3.8.0
python scripts/geodata/shibuya.py ../plateau-cache
python scripts/geodata/crossing.py ../plateau-cache
python -m pip install Pillow
python scripts/geodata/frontage.py ../plateau-textured
python -m pip install scipy==1.17.0 fast-simplification==0.2.0 Pillow==13.0.0
python scripts/geodata/meiji.py ../plateau-cache
node scripts/geodata/districts.mjs ../mvt-cache tokyo
node scripts/geodata/shuto.mjs
python scripts/geodata/shibuya_skin.py ../plateau-cache
python scripts/geodata/yamanote.py ../plateau-cache
python scripts/geodata/shibuya_canopy.py ../plateau-cache
```

公开数据不保证永久地址稳定。已提交的二进制数据可独立用于构建。`scripts/notices.mjs` 把来源和许可证写入静态站点与单文件版。

## 纽约中城与下曼哈顿

[NYC Open Data](https://www.nyc.gov/opendata/get-started/FAQs) 的 [NYC 3-D Building Model](https://data.cityofnewyork.us/d/tnru-abg2) 和 [Building Footprints](https://data.cityofnewyork.us/d/5zhs-2jue) 来自纽约市技术与创新办公室（OTI）。建筑模型是 2014 年测绘快照。轮廓属于持续更新的数据集，脚本会打印各区输入的 SHA-256。另有 DUMBO 的 DA19 数据和 1,145 个用于估计平移的地块。布鲁克林输入的 SHA-256 为 `7c9421efd9fe4f85762e497fc3502141dff41eb300971e82e7256e5d6aa1d740`，当前中城为 `5a726a69894f820fb64cb15c36171b68de7389e22313fe78a3f81e0271532da6`，下曼哈顿为 `91404624d0260c20e4bc71864662e005d3f29793de49fb2a3c5148024ddcfb3a`。

```sh
python -m pip install numpy shapely pyproj mapbox-earcut
python scripts/geodata/manhattan.py ../nyc-cache
```

- 通过范围请求读取 CityGML 压缩包中的 DA12 和 DA19 成员，流式解压并校验 CRC。用 BIN 和 DOITT_ID 联合匹配，分别从 2,996 和 2,225 个稳定地块估算两期测量的平移中位数，约向西 0.12 米、向北 0.92 米。先在 EPSG:2263 中完成对齐和美制测量英尺换算，再投影到瓦片。
- 保留 6,466 个与较新轮廓相符的三维模型，包括斜屋面、孔洞、退台和机房。另有 425 个按较新轮廓重建，其中 `ny_towers.py` 为世贸一号、范德堡一号和西 57 街 111 号补建塔身与冠部。楼高、地块和朝向参考测绘，塔冠、立面及灯光由 Roadframe 设计。保留时代广场已按 OSM 墙面安装的大屏和独立的帝国大厦模型。
- `src/data/city` 两个 gzip 文件按区加载。`NYC1` 先索引 Z15 小瓦片，再以 1/32 米的本地坐标记录每栋楼。跨界楼保留整栋后在工作线程裁切。较高的 1,209 栋（曼哈顿 52 米以上，布鲁克林 26 米以上）按原始模型生成共享顶点的远景，并抑制对应 OSM 简模。缺少数据时继续使用原本的 OSM 建筑与道路。

## 东河与纽约行道树

```sh
python -m pip install numpy 'shapely>=2.1' pyproj scipy Pillow laspy lazrs
node scripts/geodata/plan.mjs ../nyc-cache brooklyn new-york
node scripts/geodata/quays.mjs ../osm-cache ../nyc-cache
python scripts/geodata/east_river.py ../nyc-cache
```

- [USGS 3DEP 的 NY_NewYorkCity 点云](https://s3-us-west-2.amazonaws.com/usgs-lidar-public/NY_NewYorkCity/ept.json) 提供桥面主跨、树冠与水面样本。桥面用轴向每 10 米分箱的众数附近中值拟合二次曲线，排除缆索、上层行人步道和列车等回波。`river.json` 保存每 100 米的二次项和中心高度。±220 米内的三个桥面各有 45 个分箱，三条曲线样本内绝对残差的中位数为 0.06–0.12 米。引桥采用斜率连续的曲线接回游戏街道，纽约的街道按平地处理。这些数值不能用于工程或导航。
- [NYC Parks · Forestry Tree Points](https://data.cityofnewyork.us/d/hn5i-inap) 提供位置、树种、胸径与状态。剔除失效记录和与道路、建筑冲突的位置后，中城保留 1,473 株，东河保留 4,793 株。高度按胸径推算。东河用 3DEP 和 [USGS、USDA NAIP 航拍影像](https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPImagery/ImageServer) 的绿度与树冠回波修正部分树高，并估计另外 618 个树位。树种造型、枝叶和叶色变化属于游戏美术。输入会更新，可保留 `mid-trees.json`、`river-trees.json`、`riverA.jpg` 和 `ept/` 以重复本地构建。
- `src/data/city/quays.bin` 来自 © OpenStreetMap contributors，经 OpenFreeMap / OpenMapTiles 提取，按 [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) 分发。以布鲁克林大桥轴线为局部坐标，单位为分米。前九组为草地、岩滩、球场、码头、铺地、步道、自行车道、远岸陆地、水域。各组由有符号环长和 16 位整型点对组成，负长度表示内孔，0 表示分组结束。末组记录约 5.66 公里岸线，以折线点数和点对表示。两条地铁、灯船 Ambrose、帆船 Wavertree、Jane’s Carousel 的模型、细节和运动均为独立创作。

## 离线出发区与远景

[离线路网和天际线数据](../../src/data/atlas/README.md) 取自 OpenFreeMap 的 OpenMapTiles 图层。© OpenStreetMap contributors，按 [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) 分发。`source.mjs` 记录源版本。`districts.mjs` 按游戏所需字段精简道路、街名、建筑、绿地、水面和地点。`horizons.mjs` 用轮廓长边估算包围矩形，保留标记高度，用于远景剪影。两份提取物各自可用，格式及复现命令见数据目录。

## 马林岬角与富士山

`ridges.bin` 是 [Mapzen Terrarium 高程服务](https://registry.opendata.aws/terrain-tiles/) 的两个规则高程采样网格。来源、加工说明和致谢随应用的 `licenses.txt` 发布。仅从 RGB 编码还原数值，不分发原始瓦片图像。每组包括小端浮点数 `lat:float64 lon:float64`，随后是 `n:uint16 step:uint16`，再接从西北角开始的 `n × n` 个 `int16` 米制海拔值。中间采样点对应给定的经纬度。步长以当地地面米为单位，分别为 125 米和 203 米。这组网格供马林岬角和富士山简版地形使用。河口湖的完整测绘数据就绪后，会替换这张远景网。

```sh
python -m pip install numpy pypng==0.20220715.0
python scripts/geodata/terrain.py ../elevation-cache
```

桥塔和桥面轴线参考 OSM 几何，桁架、索缆、灯饰、河岸高度、树木、船只和积雪为程序化重建。三个数据源都有不同的采集时间和空间尺度。游戏路线不得用于真实通行判断。

## 巴黎市政测绘与旧金山行道树

以下巴黎数据来自 © Ville de Paris，按 [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) 提供。派生数据库同样按 ODbL 1.0 分发。仓库内保留了逐项下载和处理脚本。

- [Volumes bâtis](https://opendata.paris.fr/explore/dataset/volumesbatisparis/) 是建筑体块边界与楼层数。`paris.bin` 包含凯旋门附近的 844 个地面体块，按底层 3.8 米、标准层 3.25 米推算檐口。509 个体块可在向内偏移 1.53 米后做出抬高 2.97 米的锌皮坡顶。烟囱、老虎窗和坡顶形状是推算结果。
- 巴黎道路图的[车行道](https://opendata.paris.fr/explore/dataset/plan-de-voirie-chaussees/)、[人行道](https://opendata.paris.fr/explore/dataset/plan-de-voirie-trottoirs-emprises/)与[过街线](https://opendata.paris.fr/explore/dataset/plan-de-voirie-passages-pietons/)组成 `etoile.bin`。删除了穿入驾驶走廊的人行道片段并补齐环岛。建筑和人行道都在 Worker 按瓦片精确裁剪。
- [Les arbres](https://opendata.paris.fr/explore/dataset/les-arbres/) 提供点位、属、周长和树高。[Éclairage public](https://opendata.paris.fr/explore/dataset/eclairage-public/) 提供灯杆编号、坐标、灯头、杆高和色温。保留独立杆件，把同一灯杆的多个灯头合并。缺测尺寸采用对应树型或灯型的估计值。
- [San Francisco Street Tree Inventory](https://data.sfgov.org/d/tkzw-k3nq) 来自 San Francisco Public Works，原始数据依据 [PDDL 1.0](https://opendatacommons.org/licenses/pddl/1-0/) 提供。胸径从英寸换算为米，树高按胸径估算。清除移除标记和空树穴，依据道路和楼体做净空检查。

复现市政图层需已生成对应的离线城区。先生成建筑，重新以新建筑轮廓导出平面，再清理路灯、树木及路缘碰撞。下载的缓存只放在工作目录，避免提交原始记录。上游数据随市政更新变化。

```sh
python -m pip install 'shapely>=2.1' numpy
node scripts/geodata/plan.mjs ../urban-cache
python scripts/geodata/public_works.py ../urban-cache buildings
node scripts/geodata/plan.mjs ../urban-cache
python scripts/geodata/public_works.py ../urban-cache streets
python scripts/geodata/public_works.py ../urban-cache trees
python scripts/geodata/public_works.py ../urban-cache lights
```

`paris.bin` 和 `etoile.bin` 均为小端有符号 16 位整数。坐标是相对 48.8738° N、2.2950° E 的东、南分米。每个图层以零结束，环以点数及坐标对编码，负点数表示内环。每个建筑依次记录檐高、基底多边形和坡顶内缩多边形。道路依次为行车面、人行面、路缘带和过街带。树木与灯具的格式见 [atlas](../../src/data/atlas/README.md)。

## 旧金山金融区、诺布山和渡轮大厦

制作时需要 Python 3、NumPy、SciPy、Shapely 2、Pillow、pypng、curl 和 `laspy[lazrs]`。从仓库根目录执行下面的步骤。缓存目录保存原始数据和诊断，不随游戏发布。市政服务会更新记录。使用新的快照时，应重新核对地标、统计和单元测试。

```sh
python scripts/geodata/grade.py ../sf-cache
python scripts/geodata/bay_city.py ../sf-cache
```

- [DataSF · 2016 Building Footprints](https://data.sfgov.org/d/ynuv-fyni) 的分栋轮廓以既有航测为基础。旧轮廓向东校正 0.26 米、向南校正 0.69 米。以 [Tall Buildings Inventory](https://data.sfgov.org/d/5kya-mfst) 和点云复核高楼。155 幢有吻合的屋顶回波，5 个待确认记录未覆盖旧轮廓。泛美金字塔另有单独模型。
- [DataSF · Assessor 数据](https://data.sfgov.org/d/wv5m-vpq2) 只在服务端按地块位置汇总 2025 年的年代、层数、材质与用途。数据包没有地址、业主、估价或房产明细。这三项市政源遵循 [PDDL 1.0](https://opendatacommons.org/licenses/pddl/1-0/)。
- [USGS 3DEP · CA_SanFrancisco_1_B23](https://s3-us-west-2.amazonaws.com/usgs-lidar-public/CA_SanFrancisco_1_B23/ept.json) 取 203 个 LAZ 节点、7,754,634 个回波。用 940,370 个地面分类点拟合局部切平面，稀疏处过渡到 [Mapzen Terrarium](https://registry.opendata.aws/terrain-tiles/) z14。坡地采样 4 米，经平滑、限坡和降采样后写入 `nob-hill.bin`。文件为 241 × 241 个双向差分高度，格距 20 米，每单位 1/32 米。相对金融区中心向东、向南为正，垂直高程参考 NAVD88。边界平缓过渡到普通地面。
- [USGS、USDA NAIP 航片](https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPImagery/ImageServer) 的四幅 2048 × 2048 样本仅用于估计屋顶色彩。按户剔除遮挡与极端回波，依据屋面高度分布和内缩范围重建楼翼。`src/data/city/downtown-sf.bin` 使用 gzip、`SFC1` 小端分瓦片索引，量化单位为 1/32 米。共 7,329 组轮廓，2,050 组有多层退台，5,362 组有层数信息。跨瓦片保留同一地基和完整多边形，在工作线程裁切。远景只保留可辨识的天际线。
- 钟塔、181 Fremont的斜撑、Salesforce Tower 的弧形幕墙、教堂的玫瑰窗和海德街的凸窗为造型复原。体块颜色、门窗分格和楼顶造型含推断。实测数据年代不一，个别屋顶缺测，建筑与道路可能局部相交。地图只用于游戏。

## 海湾大桥与耶尔巴布埃纳岛

先按上节准备旧金山测绘环境。还需要 pydelatin 0.4.0、Shapely 2.1 或更新版本（含 GEOS 3.10 以上的约束三角化）。若保留仓库中的 24 块旧金山 z14 数据，可以跳过第一步。开放地图更新后，必须重新核对 `bay_crossing.py` 的车道段序号与方向。提取时会校验类别、单行标志、里程单调性与接缝。

```sh
node scripts/geodata/districts.mjs ../osm-cache san-francisco
ROADFRAME_RAW_CROSSING=1 node scripts/geodata/plan.mjs ../sf-cache san-francisco
python scripts/geodata/bay_crossing.py ../sf-cache
node scripts/geodata/plan.mjs ../sf-cache san-francisco
node scripts/geodata/bay_basin.mjs ../osm-cache ../sf-cache/ridges
python scripts/geodata/bay_ridges.py ../sf-cache
```

- 对 [CA_SanFrancisco_1_B23](https://s3-us-west-2.amazonaws.com/usgs-lidar-public/CA_SanFrancisco_1_B23/ept.json) 与 [CA_AlamedaCo_2_2021](https://s3-us-west-2.amazonaws.com/usgs-lidar-public/CA_AlamedaCo_2_2021/ept.json) 两区的 USGS 3DEP 点云做空间和层级筛选。用桥面分类点沿轴线每 7 米取中位数，稳健拟合连续高程。`suspension.json` 保存插值节点。下层不可见段按两层间距推算，隧道内由洞口实测约束。桁架、塔柱、灯光与指路牌依据道路位置重新绘制，采用适合游戏视距和通行净空的间距。
- `yerba.bin` 是岛体地面和隧道底部的高度网格。`tunnel.bin` 保存上方山体的 117 × 37 个五米间隔剖面样点，每单位 0.5 米。`eucalyptus.bin` 保存 4,111 个根据非地面回波估计的候选树冠，运行时会排除桥面和净空区域。未辨识真实树种。
- 远景取 [Mapzen Terrarium](https://registry.opendata.aws/terrain-tiles/) 的高程、© OpenStreetMap contributors 的水域边界与 USGS、USDA NAIP 的地表统计。四幅航片只参与取样。水面和地形分别为 9,571 和 33,505 个三角形。相关派生数据库依据 [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) 发布。[编码](../../src/data/atlas/README.md#bay-crossing)
- 生产包检查可执行 `python tests/browser/bayBridge.py http://127.0.0.1:3000/`，加 `--east --phone` 检查触屏竖屏和东行下层。固定步长验证流送、车高、声场切换与资源回收，不能据此推断设备帧率。

## 金门大桥与马林岬角

沿用旧金山的 Python 依赖。在仓库根目录执行 `python scripts/geodata/marin.py ../marin-cache`。脚本调用 `marin-plan.mjs`，从内置的金门区 OSM 数据提取海岸线、建筑和车道，区分 US 101 桥面与下方地形。桥头横向位置也使用该路网的双向车道中点。原始点云与影像留在外部缓存。

- [USGS 3DEP · CA_SanFrancisco_1_B23](https://s3-us-west-2.amazonaws.com/usgs-lidar-public/CA_SanFrancisco_1_B23/ept.json) 提供桥面与陆地高程。用 10,858 个桥面回波求出 109 个有效中位数，补齐岸边后保存为 121 个间距 25 米的纵坡样点。海面取局部高度 −60 米。路面偏移 42 厘米已经从纵坡和桥头地形中扣除。
- [Mapzen Terrarium](https://registry.opendata.aws/terrain-tiles/) 填补远处山坡。USDA NAIP 影像仅提取植被覆盖和地物亮度，结合激光雷达回波、建筑和道路净空生成树木锚点。
- `src/data/relief/gate.bin` 解压后含 `GGT1` 标识、两个 16 位计数、桥面厘米样点、513 × 513 个间距 12 米的地形差分高程、1024 × 1024 双通道四位地表分类和 7,075 个树木锚点。随目的地加载。切换到其他城市时释放显存。

## 大苏尔海岸和日光伊吕波山道

`bixby` 和 `iroha` 将开放的 [Terrarium](https://registry.opendata.aws/terrain-tiles/) 地形数值与 © OpenStreetMap contributors 的路网和土地利用图层结合。离线路网、林地格网与地形派生数据库依据 [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) 提供，格式见 [atlas](../../src/data/atlas/README.md)。桥拱与机件按桥面实长、山谷剖面和典型结构比例重建。路标、林分与路面坡度均经过适合驾驶的调整。

`src/data/relief/` 的 gzip 内依次存储 513 × 513 个行内差分道路高度、同尺寸的地面与道路高差、单字节净空格网，以及 177 × 177 个远景行内差分高度。每行第一项为该行起始高程。高度为小端有符号 16 位数，近景每格 8 米、每单位 1/16 米，远景每格 96 米、每单位 0.5 米。大苏尔以海平面作零点，桥面和谷底分别采样。日光以海拔 1,100 米作零点，另有左上角、宽高四个 16 位字段和 1,184 × 576 个按 1 米步长拟合的路床样点，每单位 1/32 米，−32768 表示使用主格网。细格网用于连续过弯，原始高程数据的分辨率低于这些间距。

```sh
python -m pip install numpy scipy pypng pillow pyproj rasterio tifffile imagecodecs pydelatin==0.4.0
node scripts/geodata/districts.mjs ../osm-cache bixby iroha
node scripts/geodata/plan.mjs ../urban-cache bixby iroha
node scripts/geodata/habitat.mjs ../urban-cache
python scripts/geodata/ecology.py ../nature-cache ../urban-cache
python scripts/geodata/wilderness.py ../elevation-cache ../urban-cache ../nature-cache
```

### 海岸与林线调查

`ecology.py` 离线计算植被、地表亮度、地形遮阳与海岸线，`wilderness.py` 在道路 18 米范围外逐渐混入高分辨率高程。没有把整幅航拍照片直接贴到地面上。原始传感器精度、8 米格网采样间距和最终显示精度各不相同。道路、车辆和植被共享同一个经纬度基准，天气、材质与植物造型属于游戏的视觉演绎。

- 大苏尔使用 [USGS 3DEP](https://www.usgs.gov/3d-elevation-program) 的 1 米激光雷达派生高程 `10_x59y403 CA_AZ_FEMA_R9_Lidar_2017_D18` 与 [USGS, USDA, The National Map: Orthoimagery](https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPImagery/ImageServer) 的 NAIP 彩色测量。仅采集一块海岸区域。原服务会更新，缓存 `spect.jpg` 以重复生成同一版本。
- 日光山道使用[日本国土地理院 DEM5A](https://maps.gsi.go.jp/development/ichiran.html#dem5a)。出典：国土地理院ウェブサイト。国土地理院の標高タイル（基盤地図情報数値標高モデル DEM5A）を加工して作成。[公共データ利用規約 第1.0版](https://www.gsi.go.jp/kikakuchousei/kikakuchousei40182.html)。
- Contains modified Copernicus Sentinel data 2024, 2025. [Sentinel‑2 L2A COGs](https://registry.opendata.aws/sentinel-2-l2a-cogs/) 经 [Earth Search](https://earth-search.aws.element84.com/v1) 获取。取 `S2B_54SUF_20241112_0_L2A` 和 `S2B_10SEF_20250920_0_L2A` 的绿、红、近红外波段，计算归一化植被指数、色调、陆水掩膜。对应秋季和旱季的观感，非实时卫星图像。

远景高度和日光精细路床之间写入两张 768 × 768 的单字节格网。每张格网的低 6 位存植被或明暗，高 2 位分别储存正午或傍晚的地形可见日照。地面到归一化纹理坐标的换算为 `asinh(metres / 480) / 6.48 + 0.5`，中心网格约 4 米，外圈延展至约 6.1 千米。仅主渲染器使用这些字段，瓦片 Worker 只接收路床。表面使用同一贴图坐标系，不随局部原点重置滑动。

大苏尔另在双通道格网末尾存放高画质海岸模型。`headlands.py` 把 1 米激光高程投影到 2 米采样格，在陡崖、峡谷和海岸提高三角化密度。道路附近强制经过原有 8 米节点，分割方向和驾驶物理一致。外侧边长 4,096 米的正方形每 64 米保留一个接缝点，运行时和更大范围的地平线共用索引。Fast 档使用低分辨率的同心网格。

格式依次为顶点数和三角面数（小端无符号 32 位），X、Z、Y 的行进差分（小端带符号 16 位，水平单位 1 米，垂直单位 1/32 米），每个三角形最小顶点下标的差分、其余两个顶点相对该最小下标的偏移（小端无符号 16 位）。每一列连续写入。

## Material and mesh scans

Run `node scripts/geodata/scan.mjs /path/to/cc0-cache` with ImageMagick 7
and the project dev dependencies installed. The script downloads nine
[CC0 Poly Haven assets](https://polyhaven.com/license) at 1K into the
external cache, checks their published MD5 digests, then generates
`src/data/scans/`. Author names and IDs are listed in
`scripts/notices.mjs` and shipped in the web and standalone builds.
No keys or calls to the Poly Haven API are needed at runtime.

The rock meshes use vertex-welded, reduced photogrammetry and baked
diffuse samples. They represent the *material*, not a survey of those
individual boulders. A spatial index over the USGS-derived surface
constrains near placement and shoreline outcrops. The road, bark and
geological maps store the diffuse residual in JPEG Y, the mean-centred
horizontal and vertical normals in chroma. The shaders reconstruct both
from one texture read. Colour, height, shadows and the underlying
vegetation maps remain independent. In Fast mode these maps can be dropped.

## 纪念碑谷与 US 163

从犹他州南部公路观景点出发，近景与天际线使用两档 [USGS 3DEP](https://www.usgs.gov/3d-elevation-program) 裸地高程。`canyon.py` 按地理范围读取源 GeoTIFF 的数据块。

- 近景覆盖 8.192 × 8.192 公里，来自 `UT_WestEast_B22` 一米高程，UTM 12N，x58–59、y411–412。以两米间隔投影到出生点的局部坐标系。路基横断面经过整平，驾驶区的 16 米格网与三角网使用相同的对角线。
- 远景覆盖 40.96 × 40.96 公里，来自 1/3 角秒产品 n37w110、n37w111、n38w110、n38w111。投影后以十米间隔采样，按起点对台地的视角对轮廓加权简化。外圈的驾驶高程每 128 米采样，逐渐回到普通地面的基准高度。实际道路和山峰的高度不能用于导航。
- 地表色调、干草和灌丛密度参考 [USGS, USDA, The National Map: Orthoimagery](https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPImagery/ImageServer) 的四个 NAIP 采样区。仅保留量化后的统计量。车辆、植物、牧场围栏、路标和地层细节为游戏模型。
- `monument.bin` 与另两个地形文件同样使用 gzip，末尾是 32 位小端顶点数与三角面数，随后是 X、Z、高度的 16 位差值流和三组索引。X / Z 以米为单位，累加后按 16 位有符号整数回绕。Y 的单位为 1/32 米，基准为海拔 1,500 米。各三角形最小索引在前，依次保存最小索引的差值、另外两点相对它的偏移。
- `approach.json` 及路网与高程联合派生数据按 [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) 公开。沿用上文的 Python 环境和摄影测量脚本依赖。

```sh
mkdir -p ../us163
node scripts/geodata/districts.mjs ../osm-cache monument
node scripts/geodata/plan.mjs ../us163 monument
node scripts/geodata/habitat.mjs ../us163 monument
python scripts/geodata/canyon.py ../us163 build
```

## 低矮灌木

`node scripts/geodata/sprigs.mjs ../cc0-cache` 读取 Poly Haven 的 [Wild Rooibos Bush](https://polyhaven.com/a/wild_rooibos_bush) 模型（James Ray Cock、Jenelle van Heerden，[CC0](https://creativecommons.org/publicdomain/zero/1.0/)）。同一目录的 `scan.mjs` 也处理 [Sand Rocks Small 01](https://polyhaven.com/a/sand_rocks_small_01)（Rob Tuytel、Rico Cilliers，CC0），以 384 个三角面表现路边小石堆。灌木工具保留主干骨架，按连通性提取 142 个枝叶位置，展宽树冠。`sprigs.ts` 在这些位置生成近景折叶或中景叶簇。此处借用植物的分枝结构表现低矮旱生灌木，不能据此判断当地物种。

## 天空与月面

夜间地平坐标系默认使用恒星时 21.35 小时与各出发区的当地纬度。夏末构图可复现。月相、月亮在画面中的视直径、黄昏方向与星等经过艺术处理，不能用作观测预报。晴朗郊外可看见银河，城区则模拟灯光造成的天空增亮。

- [Deep Star Maps 2020](https://svs.gsfc.nasa.gov/4851/)，NASA Scientific Visualization Studio，Ernie Wright。星图含 Hipparcos-2、Tycho-2 和 Gaia DR2（Gaia team/ESA）数据。使用 ICRF/J2000 天球投影的 4K 线性 EXR。在等效角度邻域中保留 6,822 个亮点，量化像素坐标、强度及偏色，另外积算低频弥散星光。
- [CGI Moon Kit](https://svs.gsfc.nasa.gov/4720/)，NASA Scientific Visualization Studio，Ernie Wright。Lunar Reconnaissance Orbiter Camera，NASA/GSFC/Arizona State University。由 LROC WAC 全球底色估计可见半球明暗，再在球面上计算光照。
- 安装 ImageMagick 7，在仓库根目录执行 `node scripts/geodata/observatory.mjs ../svs-cache`。脚本验证输入数据的 SHA-256，构建和游戏本身都无需访问这些服务。署名也保存在下载版的第三方声明中。数据提供方未参与游戏制作。

云体使用本地生成的数据。安装 NumPy 与 SciPy 后运行 `python scripts/geodata/cumulus.py` 可重建 `src/data/sky/cumulus.bin`。固定种子的周期格点、气压场与对流核形成 160 × 160 × 32 个采样点，交错记录水滴密度和向上的透光量。水平覆盖 10.9 公里。云量、运动和高度是视觉模拟，与 Open-Meteo 的预报栅格无关。摄影调节的是光学强度和恒星时偏移。

## 富尔卡山口与冰川酒店

© [swisstopo，瑞士联邦地形局](https://www.swisstopo.admin.ch/)。经 [官方数据目录](https://data.geo.admin.ch/) 获取 swissALTI3D、SWISSIMAGE、swissTLM3D、swissBUILDINGS3D 3.0 的开放数据，重新投影、取样及简化。路线位置、通行属性、水面和冰川多边形来自 © OpenStreetMap contributors。混合派生路网、地形数据库按 [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) 提供。远处轮廓沿用 Mapzen Terrarium，石材为 Rob Tuytel 的 [Castle Wall Slates](https://polyhaven.com/a/castle_wall_slates)，CC0。

- 采用瑞士 LV95 米制格网 2669–2676、1155–1162，每格一平方公里。`swiss-sheets.json` 锁定全部 128 个高程与正射产品的原始文件名和 SHA-256。地形高程与材质参考都采用 2 米版，实际游戏地表为自适应三角面。地表色彩、雪线与植被混合权重按航片和坡度重建。道路与楼房由单独的网格渲染。各批次拍摄日期不同，雪量与冰川轮廓不能用来判断当前路况。
- `passline.py` 从 2026 年 2 月的 swissTLM3D 路网筛选三维道路中心线，拼接穿越山口的连续爬坡剖面。`furka.py` 将坡高映射到 OSM 可行驶道路。以酒店附近为中心、2,230 米为高度零点。物理网格在道路附近加密到 3 米，使用稀疏分页。地形网格覆盖约 41 公里，车道附近增加点密度，着色时将远峰投影在城市裁剪面以内。
- `belvedere.py` 还原酒店的方向、墙长、圆楼半径与屋脊高度。立面、百叶窗、石墙凹凸、内凹窗洞、屋顶和招牌依照历史风貌设计。游戏中亮灯的酒店为艺术复原，真实酒店已歇业。`chalets.py` 将山口沿线另外 31 栋楼的实测屋面、墙面与占地边界保存为局部量化网格。
- 需要上述 Python GIS 环境、scipy、rasterio、Shapely 2 和可读取 FileGDB 的 GDAL 命令行工具。脚本按需下载原始数据，下载缓存留在项目外。普通游玩无需这些工具。

```sh
mkdir -p ../swiss
node scripts/geodata/districts.mjs ../osm-cache furka
node scripts/geodata/plan.mjs ../swiss furka
node scripts/geodata/habitat.mjs ../swiss furka
python scripts/geodata/swiss.py ../swiss
python scripts/geodata/passline.py ../swiss
python scripts/geodata/furka.py ../swiss
python scripts/geodata/icefield.py ../swiss
python scripts/geodata/belvedere.py ../swiss
python scripts/geodata/chalets.py ../swiss
node scripts/geodata/scan.mjs ../cc0-cache
```

## 河口湖、天上山与富士山

`?city=fuji` 从桥上出发，`?city=tenjo` 从东岸的国道 137 号出发。它们共用同一套数据。以北纬 35.5129363°、东经 138.7656247° 为局部水平原点。道路使用米制坐标，海拔基准 839.5 米，湖面约 830.5 米。启动其他地区无需下载这份地形。

- 出典：国土地理院ウェブサイト。地理院タイル（[標高タイル DEM・DEM5A](https://maps.gsi.go.jp/development/ichiran.html#dem5a) 及び [全国最新写真（シームレス）](https://maps.gsi.go.jp/development/ichiran.html#seamlessphoto)）を加工して作成。[地理院コンテンツ利用規約・PDL 1.0](https://www.gsi.go.jp/kikakuchousei/kikakuchousei40182.html)。从 z12 和 z14 的 DEM 以及山顶 z15 的 DEM5A 解码海拔。对火山口、积雪沟谷、岸线和桥下通航段分别保留细节。采样间隔随范围变化，插值不会增加原始测量精度。湖畔从 z16 正射影像提取植被、铺装和相对亮度，用于地面材质和选址。游戏包中不包含原始航片。
- Contains modified Copernicus Sentinel data 2025. [Sentinel-2 L2A](https://registry.opendata.aws/sentinel-2-l2a-cogs/) 的 `S2B_54STE_20250322_0_L2A` 和 `S2B_54STE_20250421_0_L2A` 用于估计融雪分界和植被反射率。积雪代表固定的春季景观，不会随实时天气更新。
- © OpenStreetMap contributors，OpenFreeMap，ODbL 1.0。z15 中心 5×5 的道路、轮廓、水面和停车场 POI 用于地形整平和净空。加载窗口仍是 3×3。环湖赛道只额外读取北岸的少数规划路段。码头位置、观光航线与索道端点参考 OSM，船型、停靠时间、缆索垂度、建筑立面、庭院和停车位为艺术重建。短隧道在游戏中处理成明挖路段，行驶层级不变。
- `fuji.bin` 的地形字段、压缩顺序与单位见 `kawaguchi.py` 和 `src/map/terrainDecode.ts`。本次高精度网格含 145,984 个顶点和 291,664 个三角形。渲染时按镜头挑选索引区间，接地查询直接使用同一张三角网。桥牌、湖面、码头、山坡和建筑共用一次原点重置。

以下步骤从仓库根目录执行。普通构建和游玩都不需要 Python。请为河口湖单独准备目录，避免与其他地区的中间高程文件重名。下载缓存可复用。原始数据更新时，请先检查路口、航线和车厢净空，再替换发行包。

```sh
npm ci
python -m pip install numpy scipy Pillow pydelatin pyproj pypng tifffile imagecodecs rasterio
node scripts/geodata/districts.mjs ../kawaguchi fuji
node scripts/geodata/plan.mjs ../kawaguchi fuji
node scripts/geodata/habitat.mjs ../kawaguchi fuji
python scripts/geodata/kawaguchi.py ../kawaguchi
node scripts/geodata/forecourts.mjs ../kawaguchi
node --test tests/kawaguchi.test.mjs tests/cruise.test.mjs
```

## 摩纳哥 · 港湾环道和蒙特卡洛市区

以下步骤使用普通 Python 虚拟环境和仓库根目录。`node` 命令使用 [OpenFreeMap](https://openfreemap.org/) 固定版本的 URL 模板，读取所需的公开矢量瓦片。`monaco.py` 使用 [Geofabrik 摩纳哥节选](https://download.geofabrik.de/europe/monaco.html) 和 [IGN Géoplateforme](https://data.geopf.fr/) 的公开 WMS、WFS 数据。`harbour.py` 另需 Mapzen Terrarium 远景。请保留缓存以免反复请求。

```sh
npm ci
python -m pip install numpy scipy Pillow pydelatin pyproj pypng osmium shapely rasterio
mkdir -p ../harbour-cache ../osm-cache
node scripts/geodata/districts.mjs ../osm-cache monaco
node scripts/geodata/bay_basin.mjs ../osm-cache ../harbour-cache monaco
for layer in monaco harbour harbour_blocks marina jardins riviera; do
  python "scripts/geodata/$layer.py" ../harbour-cache || exit 1
done
node --test tests/harbour.test.mjs tests/cruise.test.mjs
```

- © OpenStreetMap contributors，ODbL 1.0。随附数据使用 Geofabrik 于 2026-12-16 21:21 UTC 发布的快照，文件 SHA-256 为 `79e6e80756e28d2b4a04764adafa77312e3a24268bceeea991412bf4ba1d5d57`。后续版本的 OSM 道路有可能已拆分、移位或改向，需复查 `monaco.py` 中关系 148194 的路径连通性。公开市区与封闭活动使用独立路网，后者绕开维修通道和分叉出口。
- © IGN France，2026-12-17 获取，按 [Licence Ouverte 2.0](https://www.etalab.gouv.fr/licence-ouverte-open-licence/) 再使用。将 BD TOPO 建筑、BD ORTHO 影像、LiDAR HD 高程产品 MNT 和 MNS 转至统一米制坐标。0.5 m 指请求栅格的采样间距。部分区域经过插补、简化或缺测，地表和屋顶不能当作现场点云测量。隧道拟合内部标高。用法、单位和许可详见 [atlas](../../src/data/atlas/README.md)。
- `harbour_blocks.py` 排除重复轮廓和赛道净空，用 OSM 墙线和 IGN 楼层、栅格特征合成体量。`marina.py` 按水域、码头和影像亮区推算停泊姿态。`jardins.py` 合并 OSM 单棵树和林冠簇。`riviera.py` 制作植被、遮挡和路网三通道材质控制图。赛道广告、看台、观众、建筑装饰、船型和临时设施为游戏演绎。
- `tests/browser/harbour.py` 在生产包上运行，用 `--cup --laps 5` 检查五圈比赛，`--phone --weather rain` 检查窄屏和隧道遮雨，`--lifecycle` 检查装配中断并切回，`--blocked` 检查 Worker 不可用时的回退。模拟时钟推进所有物理步，渲染选定的检查点。该测试不测帧率。

## 东京湾双层赛道

`src/data/atlas/daiba` 是独立的离线包，在线游玩也使用本地打包的环线。玩家无需自行下载 GIS 文件。以下命令只用于重新构建，需在仓库根目录、装有 curl 的环境中执行。给缓存预留约 2 GB。

```sh
python -m pip install DracoPy numpy 'shapely>=2.1' pyproj scipy osmium Pillow rasterio mapbox-earcut pydelatin pypng
mkdir -p ../tokyo-bay
python scripts/geodata/daiba.py ../tokyo-bay --trace
for layer in daiba shiodome daiba_water daiba_ground; do
  python "scripts/geodata/$layer.py" ../tokyo-bay || exit 1
done
node --test tests/daiba.test.mjs tests/expressTraffic.test.mjs
```

- © OpenStreetMap contributors，ODbL 1.0，[BBBike 东京提取](https://download.bbbike.org/osm/bbbike/Tokyo/)，2026-12-12。`Tokyo.osm.pbf` 的 SHA-256 为 `d42d5bfd2bd957789ed8aee883842f8b8078ec368e302e157c8a8df78c390044`。按 OSM way ID 串接道路、海鸥线和岸线。镜像会更新，若切换快照请换空缓存，核对节点、首尾闭环、桥面净空、站台和港池。
- 日本国土交通省 [Project PLATEAU](https://www.mlit.go.jp/plateau/open-data/) 2025 年港区、品川区、中央区、江东区三维城市模型，[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)。`tokyo_bay.py` 保存数据集 URI，`--trace` 从桥梁和交通表面提取高度样本。`daiba.py` 中的纵剖面控制点经过人工筛选，弯角、回转匝道、横断面、坡度、桥下余量和主跨抛物线都是游戏拟合值。
- [日本国土地理院](https://maps.gsi.go.jp/development/ichiran.html) 的標高タイル与全国最新写真（シームレス），按 [PDL 1.0](https://www.gsi.go.jp/kikakuchousei/kikakuchousei40182.html) 使用。以 139.763° E、35.636° N 为公共米制原点，水面为 −4.37 m。`shiodome.py` 提取近景三角网格和远处屋面轮廓，过滤赛道侵入并采样色调。`daiba_water.py` 生成 DEM 远山、港池、驳岸与地表属性。`daiba_ground.py` 推断近景树冠、辅路和车位。没有在游戏中分发原始航片。
- 码头装卸区沿 OSM 的两个集装箱码头方向布置，泊位、箱位、船型和班次均属场景设计。`tests/daiba.test.mjs` 直接对发布水域三角形及桥墩执行船体边界检测。`tests/browser/tokyoBay.py` 可在生产包上运行 `--course rainbow --cup --quality high --time night --weather rain --lifecycle` 或 `--course shibaura --phone --passes`。固定步长模拟手柄输入，采样真实渲染帧，结果不代表设备实时帧率。

## 挪威大西洋公路

路线使用 Statens vegvesen 的 NVDB 线性参考 `FV64 S13D1`。存盘沿官方里程桩号每 2.5 m 采样一次，从 0 到 8220。里程表使用按出发地纬度缩放的水平投影距离，全线约 8188 m。物理、道路丝带、反向竞赛和桥栏共用相同剖面。源数据的桥梁长度字段、桩号差和游戏内里程可能略有差异。

| 原始资料 | 处理和范围 |
| --- | --- |
| [Statens vegvesen · NVDB](https://www.vegvesen.no/fag/teknologi/nasjonal-vegdatabank/) | [道路网](https://nvdbapiles.atlas.vegvesen.no/vegnett/api/v4/)与[道路设施](https://nvdbapiles.atlas.vegvesen.no/vegobjekter/api/v4/) v4 的 [NLOD 1.0](https://data.norge.no/nlod/no/1.0) 开放数据。59 段道路拓扑核对、中心线插值、路宽、标线、桥长、护栏、路牌、路灯、休息区和两条步道。路面与桥上高度有修正。 |
| [© Kartverket](https://www.kartverket.no/en/api-and-data/terms-of-use) | [DTM 裸地与 DOM 地表](https://hoydedata.no/arcgis/rest/services/)依据 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) 使用。EPSG:25833，大西洋沿岸近景 8192 × 3072 m 的 DTM / DOM 间距 1 m，中远距离 DTM 间距 8 和 32 m。计算裸岩与植被、拟合海岸、桥面、坡屋顶和悬空步道。 |
| [Copernicus Sentinel-2](https://dataspace.copernicus.eu/) | Contains modified Copernicus Sentinel data 2025. 通过 Element 84 Earth Search 读取 `S2C_32VMQ_20250716_0_L2A` 蓝绿红与近红外波段，派生近岸色彩和植被密度。浅滩为光学颜色推算，不提供水深测量。 |
| [Overture Maps Foundation](https://docs.overturemaps.org/attribution/) | Buildings `2026-12-16.0`，[STAC 00239](https://stac.overturemaps.org/2026-12-16.0/buildings/building/00239/00239.json)。© [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) 和 [Microsoft ML Buildings](https://github.com/microsoft/GlobalMLBuildingFootprints)。按来源检查许可证，重投影、裁剪，结合表面高度重新拟合檐口和屋脊。`src/data/norway/cottages.bin` 与 `villages.bin` 作为独立衍生数据库按 [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) 提供。 |

生成顺序如下。对正常的开发、构建和离线游戏均无此依赖。缓存保留原始响应，使用同一缓存可避免上游数据更新改变结果。所有测绘和海岸资产都在生产包中，游戏不会向这些数据站点上传用户的位置。

```sh
python -m pip install numpy scipy shapely==2.2.0 pyproj rasterio pydelatin pyarrow pillow pypng
for step in nordic_data atlantic roadside skerries overture fjord_roofs verges heath boardwalk coast_chart
do
  python "scripts/geodata/$step.py" ../fv64-cache || exit 1
done
```

- `fv64.bin` 的第一对小端 int32 表示平面原点，后续四个有符号 int16 为毫米级水平增量、绝对高度（毫米）和横坡（万分之一）。公式使用东向 X、南向 Z，向东行车时正侧移在右侧。主跨坡面取裸地或地表的横向中位数，剔除车顶和栏杆等离群值。模型几何内部对齐精度不代表外部测绘精度。
- `hustadvika.bin` 为压缩三角网、地貌通道、潮间带距离和近岸水色。`heath.bin` 给出分簇的树木、海滨植物和岩石基点。`paving.bin` 在已有地形三角形上裁出辅路与停车坪，`walks.bin` 保存两条观景步道的轴线与净空。`lookout.json` 为休息区场景内拟合的停车位和导览板。
- `cottages.bin` 的每条记录依次为 x、z、局部角、地面、最低点、檐墙高、坡顶增高、进深、类型、离路距离和成对的纵横坐标。角度为弧度 ×4096，距离字段以米计，其余位置和尺寸以 1/32 m 计。982 个轮廓中，405 个拟合坡顶、224 个拟合平顶、其余 353 个用类型与尺寸估计。`villages.bin` 将这些轮廓按 z15 切分。`soundings.bin` 单独存放根据地形得到的岸线和 NVDB 停车场、桥梁、步道。二者均为 gzip JSON，每环为有符号顶点数、地物类别、以瓦片西北角为基准的 1/8 m 坐标对。
- 桥墩、外立面、栏杆细节、车位、渔船航迹、海鸟和极光使用程序化美术重建。数据会简化地形并估计细节，游戏不可用于驾驶或航海导航。
