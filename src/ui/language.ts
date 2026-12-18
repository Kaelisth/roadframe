import { DEPARTURES, STREET_STARTS } from '../core/cities'

export type Language = 'en' | 'zh'
const preference = 'roadframe.ui.language'

const zh: Record<string, string> = {
  'V12 hypercar':'V12 旗舰超跑','Air brake':'空气刹车',
  'Launch timer':'直线计时',
  'Aurora':'极光青',aurora:'极光青','Coast Watch':'海岸观察','Eldhusøya walk':'环岛步道',
  '3D workshop':'立体车库','Auto rotate':'自动环绕','Save car photo':'保存车辆照片',
  'Drag to rotate. Pinch or scroll to zoom.':'拖动旋转，双指或滚轮缩放','Factory trim':'恢复原厂外观',
  'Apply and drive':'应用并驾驶','Setting the lights…':'正在布置灯光…',
  'Workshop unavailable':'车库暂时不可用','Photo ready':'照片已生成','Photo unavailable':'照片生成失败',
  'Wheel design':'轮圈款式',Alloy:'金属表面','Light set':'灯光主题','High beams':'远光灯','Brake lights':'刹车灯',
  'Preview lights only. Street lighting follows the time of day.':'此处仅预览车灯。上路后，车灯将跟随时段自动调节。',
  'Steering angle':'转向角','Straighten wheels':'回正车轮',Acceleration:'加速',Brakes:'制动',Grip:'抓地',Agility:'灵活',
  Body:'车身',Wheels:'轮圈',Lighting:'灯光',Paint:'车漆',Livery:'涂装',
  Softbox:'柔光',Neon:'霓虹',Sunset:'落日','Split six':'六辐', 'Cross mesh':'交叉辐条',Stock:'原装',Turbofan:'涡扇',
  Original:'原色','Brushed silver':'拉丝银','Satin bronze':'缎光铜',Obsidian:'曜石黑',Ivory:'象牙白',
  Factory:'原厂',Solid:'纯色',Club:'双线',Spectrum:'棱彩',Contours:'等高线',
  Front:'前侧',Rear:'后侧',Above:'俯拍',Wheel:'轮毂',Side:'正侧',
  'Gravel special':'砂石拉力车','Single-seater':'单座方程式赛车',
  Transmission:'变速箱',Automatic:'自动挡',Manual:'手动挡','‑speed':' 速','Manual · Q down / E up':'手动挡 · Q 降挡 / E 升挡',
  'Slow down before downshifting':'转速过高，请先减速','Press V for manual transmission':'按 V 切换到手动挡',
  'Auto / manual':'切换自动或手动挡','Shift down / up':'降挡 / 升挡',Downshift:'降挡',Upshift:'升挡',
  'Shift with Q / E, LB / RB or the on-screen paddles.':'用 Q / E、手柄肩键或屏幕 − / + 换挡。按住 Shift 可强化加速。',
  Rally:'准点赛','Regularity rally':'准点拉力赛','Target time':'目标时刻',
  'On time':'准点',Early:'提前',Late:'晚到','Gate times':'检查点时刻',
  'Hit each gate within ±0.6 s. Follow the suggested speed. Both early and late arrivals lose points.':'按建议车速通过每个检查点。误差在 ±0.6 秒内得满分，早到和晚到都会扣分。',
  'Elevation profile':'海拔剖面','Drag to inspect the route':'拖动查看沿途海拔和坡度',
  'Total ascent and descent':'累计爬升和下降','Hairpin left':'左发卡弯','Hairpin right':'右发卡弯',
  'Left bend':'左弯','Right bend':'右弯',
  Departures:'出发区','Shot list':'摄影挑战',Album:'本地相册',stars:'颗星',flare:'流霞金',
  'Photo challenge':'摄影挑战','Face subject':'朝向主体','Start here':'返回取景地','In frame':'主体已入镜',
  'Wait for the fog to lift':'请先切换到晴朗天气','Ready to shoot':'构图就绪，按下快门',
  'Reduce blur to 50% or less':'虚化调至 50% 以下','Frame the car in the lower half':'让车身出现在画面下半部',
  'Hide the car':'隐藏车辆','Widen the lens to 65° or more':'镜头调至 65° 或更广','Zoom in to 32° or less':'镜头调至 32° 或更窄',
  'Electric Shibuya':'霓虹涩谷','Over the crest':'坡顶俯瞰','Midnight ball':'午夜光球',Afterglow:'凯旋余晖',
  'Suspended in gold':'悬于金色之上','Gothic skyline':'哥特天际线','City of lights':'灯火之城',Vermilion:'朱红塔影',
  'Above the lake':'湖上雪峰','The concrete arch':'潮水与拱桥','First descent':'山道初弯','Moonlit highway':'月下公路',
  'California Street':'加利福尼亚街','One Times Square':'时代广场一号','Golden Gate south tower':'金门大桥南塔',
  'Mount Fuji':'富士山','Maple bend':'红叶弯道','Mesa skyline':'远山台地',
  'Pick a scene. Open Photo mode to line up your shot.':'选择取景地，进入摄影模式后按提示构图。',
  'Open Photo mode to start the challenge':'打开摄影模式，按提示开始取景',
  'Download your favorites before clearing site data.':'清除网站数据前，记得下载喜欢的照片。',
  'Take a photo and choose Keep to add it here.':'在摄影模式拍照后，点「收藏」即可存入相册。',
  'Album unavailable. Try again.':'相册暂时不可用，请重试。','This browser only':'仅存于本浏览器','This session only':'仅本次有效',
  'Keep in local album':'收藏到本地相册',Keep:'收藏',Kept:'已收藏','In Travel book · Album':'已存入旅行护照 · 本地相册',
  'Session only. Save PNG to keep a copy.':'仅本次有效，请保存 PNG 留存。','Album unavailable. Save PNG instead.':'相册暂不可用，请保存 PNG。',
  'Album full. Save PNG or free up space.':'相册已满，请保存 PNG 或释放空间。',
  'Revisit start':'重返出发点',Delete:'删除',Cancel:'取消','Delete this photo?':'删除这张照片？',
  Cruise:'观光巡航','Scenic cruise':'观光巡航','Cruise complete':'巡航已到达',
  'Steer or brake to take over':'转向或踩踏板接管',
  'Scenic cruise · steer or brake to take over':'观光巡航 · 转向、加速或刹车即可接管',
  'Steer, brake or accelerate to take over. No scores on a cruise.':'转向、刹车或加速即可接管。巡航不计成绩和里程。',
  'Manhattan Bridge':'曼哈顿大桥','Blue steel':'蓝色钢桥','The approach':'引桥','Canal Street':'坚尼街',
  'Take the upper deck across the East River and descend into Chinatown.':'从上层桥面跨越东河，沿引桥驶向唐人街。',
  'Tenjō waterfront':'天上山湖滨','The eastern basin':'东湖环线',
  'Circle the inlet from the pier and return across Kawaguchi Bridge.':'从游船码头出发，绕过湖湾，经河口湖大桥返回。',
  'Ropeway':'观光缆车','Hillside':'山脚','Lake road':'湖滨公路','The inlet':'湖湾',
  'Ryokan row':'旅馆街','North shore':'北岸','Fuji view':'富士山远眺','South bank':'南岸',
  'Garden turn':'庭院弯道','Town centre':'町中心','The promenade':'湖滨步道',
  'Golden Gate crossing':'飞越金门','East River crossing':'横跨东河','Lake crossing':'河口湖逐景',
  'Follow the northbound deck past the south tower.':'沿北向桥面直行，驶过金门大桥南塔。',
  'Pass both stone towers towards Manhattan.':'驶过两座石塔，向曼哈顿出发。',
  'Follow the southbound causeway towards Mount Fuji.':'沿跨湖大桥向南，迎着富士山前行。',
  'South tower':'南塔','The strait':'海峡','Midspan':'桥中央','Brooklyn tower':'布鲁克林桥塔','Manhattan tower':'曼哈顿桥塔',
  'Open water':'湖心','South shore':'南岸','Lakeside':'湖畔',
  'Iroha descent':'伊吕波下坡赛','Two bridges':'双桥穿越','Cabrillo sprint':'卡布里洛海岸冲刺',
  'Coast road':'滨海公路','Clifftop':'崖顶','Mile 59':'59 英里路标','Highway 1':'加州 1 号公路',
  'Rocky Creek Bridge':'洛基溪桥','Finish line':'终点',
  'Run all 28 bends in order. Brake before the hairpins.':'按顺序挑战 28 道弯，进入急弯前记得减速。',
  'Cross Rocky Creek and Bixby Creek before the southern climb.':'向南穿越洛基溪桥和比克斯比溪桥，驶向沿海坡道。',
  'Cross the arch and climb the southbound coast road.':'穿过拱桥，沿南向海岸公路爬坡。',
  'Travel book':'旅行护照','Travel book (L)':'旅行护照 (L)','Close travel book':'关闭旅行护照',
  'Finish a drive':'完成城市任务','Mileage':'累计里程','Special paint':'限定车漆',
  'stamps':'枚印章', 'Match lighting':'匹配画面时段','Here':'当前',
  'Choose a picture to depart.':'选择一张照片，从这里出发。','Choose a place to drive on offline streets.':'选择地点后，将切换到离线实景路网。',
  'Drive completed':'任务完成','Photo collected':'摄影留念', 'Unlocked':'已解锁',
  iris:'鸢尾幻紫',jade:'翡翠碧绿',aurum:'日曜金',
  'Photo mode':'摄影模式','Photo mode (K)':'摄影模式 (K)','Exit photo mode':'退出摄影','Photo tools':'摄影工具',
  'Drone camera':'航拍相机','Toggle drone (N)':'切换航拍 (N)',Drone:'航拍',Land:'降落',
  'Next aerial view (X)':'切换航拍机位 (X)',View:'机位','Track subject (F)':'跟踪主体 (F)',Track:'跟踪',
  'Circle subject (O)':'环绕主体 (O)',Orbit:'环绕','Move camera':'移动相机','Ascend (E)':'上升 (E)','Descend (Q)':'下降 (Q)',
  'Roof clearance':'避让障碍','Range limit':'抵达飞行边界',Height:'高度',Pitch:'俯仰',Bearing:'朝向',
  'WASD move · Q/E altitude · Drag to aim':'WASD 移动 · Q/E 升降 · 拖动取景','Drone in photo mode':'摄影模式内航拍',
  'Sky controls':'天空控制',Sky:'天空',Azimuth:'方位',Altitude:'高度',Clouds:'云量',Haze:'薄雾',Stars:'星空',
  'Place light':'布光','Place light on upper right third':'将太阳或月亮放到右上三分点',
  'Thirds grid':'九宫格','Show car':'显示车辆','Location stamp':'地点印记','Reset camera':'重置镜头',
  'Drag to orbit. Pinch or scroll to zoom. Tap to hide tools.':'拖动环绕，双指捏合或滚轮变焦，轻点隐藏工具','Take photo':'拍照',
  'Developing photo…':'正在生成照片…','Photo unavailable. Try again.':'照片暂未生成，请重试。',
  'Captured photograph':'拍摄的照片','Save PNG':'保存 PNG',Retake:'重拍',Decrease:'减小',Increase:'增加',
  Lens:'镜头',Distance:'距离',Aim:'仰角',Pan:'平移',Roll:'倾斜',Exposure:'曝光',Blur:'虚化','Lens controls':'镜头控制',
  Garage:'车库','Grand tourer':'长途轿跑','Open roadster':'双座敞篷','Track special':'赛道版','Vintage fastback':'复古溜背轿跑',
  'Round score':'本轮得分',Banked:'已入账','Best chain':'最佳连段','Best drift':'刷新连段纪录','Chain lost':'连段中断',
  'Your line':'行车轨迹','Plotting a route…':'正在规划路线…',
  Overtake:'穿流','Clean pass':'安全超车','Clean passes':'超车数','Best streak':'最长连超',
  'Switch bonus':'换侧奖励',Interruptions:'中断次数',
  'Traffic is unavailable on this road.':'当前路段的车流还没就绪，请稍后再试。',
  'Pass cleanly for 90 seconds. Alternate sides for a bonus. Contact, reversing or a reset breaks your streak.':
    '90 秒内尽量安全超车。交替从左右两侧超车有额外加分，擦碰、倒车或回正会中断连超。',
  'Free route':'自由路线','Longest slide':'最长漂移',Chains:'连段次数',
  'Steer and tap the handbrake. Link slides within 1.8 s. A wall breaks the chain.':'转弯时轻点手刹。1.8 秒内继续漂移可叠加连段。碰到路边会中断连段。',
  'Personal best':'个人最佳','Gold pace':'金牌配速',Ghost:'影子车',Retry:'重新挑战',Split:'分段差距',
  'The start is outside the current street network.':'起点已离开当前路网，请换一条路线。',
  'Choose a region. Open City drives (J) to race.':'点选赛区，再打开城市任务（J）参赛。',
  'Open City drives (J) to join the grid':'打开城市任务（J），进入发车位',
  'Road Cup':'公路杯',pts:'分',cobalt:'钴蓝幻彩',Cup:'公路杯','Club class':'俱乐部',Pro:'专业组',
  'Non-contact race. Follow the gates and use the slipstream to accelerate.':'非接触比赛。依次通过检查点，紧跟前车可借尾流加速。',
  'Join grid':'上发车位','Race results':'比赛结果','Race order':'即时排名',
  'Grid':'发车阵容','You':'你','Roll out':'发车','Go!':'出发！','Slipstream':'尾流加速',
  'Championship':'锦标赛','Winner':'冠军','Practice only':'练习赛','Personal score':'本区最佳',
  'Only the best finish per region counts.':'每区只计最高分。','Finished':'完赛',
  'City drives':'城市任务','City drives (J)':'城市任务 (J)', 'Time trial':'计时赛',Delivery:'城市配送',Explore:'寻访',
  'Pass every gate in order. The timer starts when you move.':'依次通过全部检查点，起步时自动开始计时。',
  'Stop for one second at each marker. Smooth driving protects your cargo.':'在取货点和送达点各停稳一秒。平稳驾驶，保持货物完好。',
  'Follow the route to a nearby place. Set a pin on the city map to choose your own.':'沿路线前往附近地点，也可以先在城市地图上标记目的地。',
  'Finding connected streets…':'正在规划通行路线…','No route nearby. Drive to a connected road and try again.':'附近没有可用路线，请驶入连通的街道再试。',
  'Route preview':'路线预览','Change route':'换一条路线','More drives':'更多任务','Start drive':'出发','End drive':'结束任务','Free drive':'自由驾驶',
  'Current position':'当前位置','Gold target':'金牌目标','Delivery target':'目标用时','Street stop':'街道停靠点',gates:'个检查点',
  'Keep cargo intact':'尽量保持货物完好','Cargo condition':'货物完好度','Turn left':'左转','Turn right':'右转',
  Continue:'直行','Turn around':'掉头',Checkpoint:'检查点','Stop here':'在此停车',Gate:'检查点',Collect:'取货',Deliver:'送达',
  'Accelerate to start':'加速起步','Stay stopped':'保持停车','Recalculating…':'重新规划中…','Drive complete':'任务完成','New personal best':'刷新个人纪录',
  'In progress':'任务进行中','Route expired':'路线已失效','The street network changed. Choose a fresh route.':'当前路网已更换，请重新选择路线。',
  'The pin is outside the reachable streets.':'标记点不在当前可达范围内。','Unable to reconnect to the route.':'无法返回原路线。',
  Close:'关闭',Best:'最佳',Refresh:'刷新',Gold:'金牌',Silver:'银牌',Bronze:'铜牌',Finish:'已抵达',
  'Valley of stone':'赤岩天际线','Take US 163 south. Follow the mesa skyline into the climbing bends.':'沿美国 163 号公路南下，穿过谷底后转入上坡弯道。',
  'Scenic turnout':'观景岔路','Valley floor':'谷底',Southbound:'南行', 'Red earth':'赤土台地','The rise':'爬升',Sandstone:'砂岩坡',
  'Furka Pass':'富尔卡山口','Hôtel Belvédère':'贝尔维德酒店','Glacier terrace':'冰川观景台',
  'Switzerland':'瑞士','The glacier bend':'冰川发卡弯','Route 19':'19 号公路',Gletsch:'格莱奇',
  'To the high pass':'冲上山口','The full ascent':'格莱奇爬山赛',
  'Climb from Gletsch to the summit past Hôtel Belvédère.':'从格莱奇出发，经过贝尔维德酒店，登上富尔卡山口。',
  'Follow Route 19 to the crest of the Furka Pass.':'沿 19 号公路驶向富尔卡山口。',
  'The switchbacks':'连续发卡弯','River valley':'河谷',Moraine:'冰碛','Old stone':'石墙',
  'The traverse':'横切山腰','Upper balcony':'上层崖道','The notch':'豁口','Glacier view':'冰川眺望台',
  Gallery:'明洞','The hairpin':'回头弯',Icefields:'冰原','Granite ridge':'花岗岩山脊',
  'Above the clouds':'云上公路',Valais:'瓦莱州','Furka summit':'富尔卡山口',
  'Monument Valley':'纪念碑谷','US Route 163':'美国 163 号公路',
  'Big Sur':'大苏尔','Bixby Creek Bridge':'比克斯比溪桥','Nikkō':'日光市',Irohazaka:'伊吕波山道',
  'Bay Bridge':'海湾大桥','Oakland Skyway':'奥克兰海上高架','Lower deck':'海湾大桥下层',
  'Twin suspensions':'双悬索桥','Into San Francisco':'驶入旧金山','To Oakland':'开往奥克兰',
  'Cross both suspension spans above the bay.':'沿上层桥面穿过四座桥塔，驶向旧金山。',
  'Take the skyway, tunnel and west span to the waterfront.':'从海上高架出发，经独塔桥和隧道，沿西桥驶入旧金山。',
  'Drive the lower deck to the island and emerge on the skyway.':'从下层钢桁架驶入岛上隧道，沿海上高架前往奥克兰。',
  'Bay lights':'海湾灯光','West anchorage':'西锚碇','Rincon Hill':'林孔山','Channel':'航道','East pier':'东桥墩',
  'The truss':'钢桁架','Central anchorage':'中央锚碇','City view':'城市天际线','Yerba Buena':'耶尔巴布埃纳岛',
  'Double tunnel':'双层隧道','East span':'东桥','White tower':'白色桥塔','The sweep':'海上长弯',
  'The viaduct':'高架桥','Tide flats':'潮滩','Oakland':'奥克兰',
  'Shibuya Express':'飞越涩谷','Take the upper deck west over Shibuya Station and climb past Dōgenzaka.':'沿首都高速上层向西，越过涩谷车站，爬上道玄坂。',
  'Station viaduct':'车站高架','Rail crossing':'飞越铁道','Sakuragaoka':'樱丘町','Westbound':'西行线','Dōgenzaka':'道玄坂',
  'The split':'分流匝道','West curve':'西侧弯道','Nanpeidai':'南平台町',
  'Meiji-dōri South':'明治通南行','Follow Meiji-dōri through the station district toward Ebisu.':'沿明治通穿过车站东口，驶向惠比寿。',
  'Miyamasuzaka':'宫益坂','East plaza':'东口广场','Under Route 3':'3 号线桥下','Shibuya Stream':'涩谷河畔','Riverside':'沿河路段',
  'Higashi':'东街区','South sweep':'南弯','Narrow bend':'窄弯','Ebisu approach':'惠比寿入口',
  'Street scenes':'特色街道','Shibuya Route 3':'首都高速 3 号涩谷线','Meiji-dōri':'明治通 · 涩谷东口','Nob Hill':'诺布山','Embarcadero':'滨海大道','Hyde Street':'海德街',
  'Scenic drives':'风景线路','Golden Gate Bridge':'金门大桥','Eiffel Tower':'埃菲尔铁塔','Brooklyn Bridge':'布鲁克林大桥',
  'Tokyo Tower':'东京塔','Lake Kawaguchi':'河口湖 · 远眺富士山',Fujikawaguchiko:'富士河口湖町',
  Tokyo: '东京', Shibuya: '涩谷', Japan: '日本', 'San Francisco': '旧金山', 'Financial District': '金融区',
  'New York': '纽约', Manhattan: '曼哈顿', 'United States': '美国', Paris: '巴黎', 'Arc de Triomphe': '凯旋门',
  France: '法国', 'Custom location': '自定义地点', Coordinates: '坐标', 'Change destination': '更改目的地',
  'Time of day': '时段', night: '深夜', dusk: '黄昏', day: '白天', 'Wet road': '湿路',
  Gamepad:'标准手柄', 'Left stick':'左摇杆',
  'Drive controls': '驾驶控制', 'Switch camera (C)': '切换视角 (C)', 'Unmute sound (M)': '开启声音 (M)',
  'Mute sound (M)': '静音 (M)', 'Pause simulation': '暂停驾驶', 'Resume simulation': '继续驾驶', Resume: '继续',
  'Display and help': '显示与帮助', 'Show telemetry (H)': '显示遥测 (H)', 'Hide telemetry (H)': '隐藏遥测 (H)',
  'Driving controls (?)': '操作指南 (?)', 'Hide HUD (P)': '隐藏界面 (P)', 'Enter fullscreen': '进入全屏',
  'Exit fullscreen': '退出全屏', 'Local map': '小地图', 'Instrument cluster': '仪表盘', Gear: '挡位',
  'Roads near your car, facing the direction of travel': '前进方向朝上的周边路线图',
  'Keyboard controls': '键盘操作', Drive: '驾驶', Boost: '加速', Drift: '漂移',
  'Touch driving controls': '触屏操作', 'Steer left': '左转', 'Steer right': '右转',
  'Brake or reverse': '刹车或倒车', Accelerate: '油门', 'Overtake boost': '超车加速', Handbrake: '手刹',
  'Photorealistic imagery attribution': '实景影像署名', '3D imagery': '三维影像',
  'Drive settings': '驾驶设置', 'Close drive settings': '关闭驾驶设置', Destination: '目的地',
  'Custom coordinates': '自定义坐标', 'Go to destination': '前往目的地', Go: '前往', Latitude: '纬度', Longitude: '经度',
  'Drive on': '通行方向', 'Right side': '靠右行驶', 'Left side': '靠左行驶',
  'Paint finish': '车漆', ember: '熔岩橙', alpine: '冰川白', riviera: '湖湾青', garnet: '石榴红', graphite: '石墨灰',
  Camera: '视角', Chase: '跟车', Cockpit: '驾驶舱', 'Tilt-shift': '移轴', Weather: '天气',
  'Sync current weather at your location': '同步车辆所在位置的天气', 'Live weather': '同步当地天气',
  'Syncing…': '同步中…', Synced: '已同步', Clear: '晴朗', Rain: '雨天', Fog: '雾天',
  'Master sound': '主音量', 'Unmute sound': '开启声音', 'Mute sound': '静音', Muted: '已静音', 'Sound on': '已开启',
  'Local FM': '当地电台', 'Off air': '已关闭', 'Tuning…': '调频中…', 'Radio unavailable': '电台暂不可用',
  'Turn on Local FM': '开启当地电台', 'Turn off Local FM': '关闭当地电台', 'Next station': '切换电台',
  'Visuals & 3D Tiles': '画面与三维瓦片', Quality: '画质', High: '精致', Fast: '流畅',
  'Cinematic Post': '电影感后处理', 'High only': '仅精致模式', On: '开', Off: '关', Loading: '加载中',
  'Real 3D Buildings': '实景 3D 建筑', 'Google Maps API key': 'Google Maps API 密钥', Apply: '应用',
  'Clear key': '清除', 'Uses your Google Maps quota. Key stays in this tab.': '会使用你的 Google Maps 配额。密钥仅保留在本标签页内存中。',
  'Loading local 3D imagery…': '正在加载本地三维影像…', 'Google imagery active · OSM roads': '已开启 Google 影像与 OSM 道路',
  '3D Tiles unavailable — using procedural city': '实景暂不可用，已恢复程序化城市',
  'Data providers': '数据来源', 'Weather by Open-Meteo': '天气由 Open-Meteo 提供',
  Telemetry: '遥测', 'Draw calls': '绘制调用', Triangles: '三角面', Geometries: '几何体', 'Tile stream': '瓦片流',
  'Loaded tiles / active window': '已加载瓦片 / 当前窗口', 'Road constraint': '道路约束', 'Current road': '当前道路',
  Searching: '查找中', 'No nearby road': '附近没有道路', Layer: '层级', Structure: '结构', 'Edge slide': '贴边滑行',
  'Toggle centerlines and corridor limits (B)': '显示或隐藏道路中心线及边界 (B)', 'Road boundaries': '道路边界',
  'Recenter on road (R)': '回正到道路 (R)', 'Data source': '数据源', Connecting: '连接中', 'Map source': '地图来源',
  'Use the bundled streets near this departure':'使用出发点附近内置的真实街道', Offline:'离线', 'OSM Offline':'OSM 离线街区','NVDB Offline':'NVDB 离线公路',
  Auto: '自动', Mock: '模拟', 'OSM Live': 'OSM 实景路网', 'Mock Fallback': '模拟路网',
  'Try OpenFreeMap with automatic fallback': '使用 OpenFreeMap，失败后自动切换', 'Use deterministic offline tiles': '使用本地模拟瓦片',
  motorway: '高速公路', trunk: '快速路', primary: '主干道', secondary: '次干道', tertiary: '支路', minor: '街道',
  service: '服务道路', Surface: '地面', bridge: '桥梁', tunnel: '隧道', ford: '涉水段', Active: '滑行中', Inactive: '未触发',
  'Against one-way traffic': '单行路逆向行驶', 'One-way traffic': '单向通行',
  'Driving controls': '操作指南', 'Close controls': '关闭指南', 'Accelerate / reverse': '油门 / 刹车与倒车',
  'Steer left / right': '左转 / 右转', or: '或', 'Handbrake / drift': '手刹 / 漂移', 'Recenter on road': '回到道路中心',
  'Cycle camera': '切换视角', 'Orbit while parked': '停车时环视', 'Drag the scene': '拖动画面',
  'Mute / unmute': '静音 / 开启声音', 'Toggle telemetry': '显示遥测', 'Cycle lighting': '切换时段',
  'Hide / show HUD': '隐藏 / 显示界面', 'Pause / resume': '暂停 / 继续', 'Return to departure point': '回到出发点',
  'Returned to departure point': '已回到出发点', 'Fullscreen is unavailable in this view': '当前窗口暂不支持全屏',
  'No roads here. Try another location or switch to Mock.': '附近没有公共道路。请更换目的地或切换到模拟路网。',
  'City map': '城市地图', 'City map (G)': '城市地图 (G)', 'Close map': '关闭地图', 'Zoom in': '放大', 'Zoom out': '缩小',
  'Center on car': '回到车辆', 'Tap a street to pin it': '点选一条街道做标记', 'Drag to pan': '拖动平移地图',
  'Straight-line distance': '直线距离', 'Remove waypoint': '清除标记', 'Waypoint': '目的地标记', 'Landmark':'城市地标',
  'North-up map. Tap a street to set a waypoint.': '上北下南。点按道路设置标记。', 'Map mode': '地图驾驶模式', 'Map mode · WebGL 2 unavailable':'地图模式 · 未检测到 WebGL 2',
  'Shibuya 109':'涩谷 109', 'Empire State Building':'帝国大厦', 'Transamerica Pyramid':'泛美金字塔',
  'Three-dimensional city driving view': '三维城市驾驶画面',
}
Object.assign(zh,{
  'Lap distance':'比赛圈数','Starting grid':'发车区','Lap':'圈','Laps':'圈','Best lap':'最快圈',
  'Lap line':'计时线','Harbour starting grid':'港湾发车区','Pole position':'杆位视角',
  'Start on Albert Ier. Complete each lap in order through the harbour and hotel tunnel.':'从阿尔贝一世大道发车，依次通过酒店隧道和港口，冲过计时线完成一圈。',
  'Start at the grid':'从发车区起步','Circuit day':'赛道日','Flying lap':'飞驰圈',
  'Rainbow Express':'彩虹大桥高速环线','Shibaura Spiral':'芝浦螺旋环线',
  'Daiba Route':'台场线','Rainbow Bridge':'彩虹大桥','Bayshore Route':'湾岸线',
  'Harumi Route':'晴海线','Toyosu':'丰洲','Ariake Junction':'有明枢纽','Shibaura':'芝浦',
  'Sea gate':'海上门架','Odaiba':'台场','Shiodome':'汐留','Shiba Park':'芝公园',
  'Upper crossing':'上层桥面','Main cable':'主缆','East anchorage':'东锚碇',
  'Spiral climb':'螺旋上坡','Spiral descent':'螺旋下坡','Yurikamome':'百合海鸥线',
  'Run both directions above the bay via Shiodome, Shiba Park and Toyosu.':'从高架眺望东京湾，沿汐留、芝公园和丰洲往返彩虹大桥。',
  'Climb the spiral, run beside the railway and return from Odaiba.':'沿螺旋匝道爬升，与百合海鸥线并行，抵达台场后折返。',
  Monaco:'摩纳哥','Harbour circuit':'港湾环道','Monte Carlo':'蒙特卡洛','Closed circuits':'封闭赛道','Open streets only':'开放街道可用',
})
Object.assign(zh,{
  'Atlantic Road':'大西洋公路','Storseisund Bridge':'斯托尔塞松桥',Norway:'挪威',Vevang:'韦旺',Kårvåg:'科尔沃格',
  'Into the afterglow':'驶入余晖','Seven bridges east':'七桥向东','Seven bridges west':'七桥向西',
  'The Atlantic crest':'大西洋之巅','Surveyed coast':'实测海岸',
  'Cross seven bridges from Vevang to Kårvåg.':'从韦旺出发，跨过七座海桥抵达科尔沃格。',
  'Follow the Atlantic Road west across the skerries.':'沿大西洋公路向西，穿过海中的礁屿。',
  'Climb Storseisund Bridge and descend to Vevang.':'攀上斯托尔塞松桥，沿海岸驶向韦旺。',
  Atlanterhavsvegen:'大西洋公路',Skerries:'礁屿','Skarvøyvågen':'斯卡沃伊湾','Hågå':'霍戈',Klipabrua:'克利帕桥',Hulvågbrua:'胡尔沃格桥',
  Myrbærholmbrua:'米尔贝尔霍尔姆桥',Storseisundbrua:'斯托尔塞松桥',Eldhusøya:'埃尔德胡斯岛',Geitøybrua:'盖特岛桥',
  'Sea spray':'浪花',Causeway:'海堤',Storlauvøybrua:'大劳沃岛桥',Litllauvøybrua:'小劳沃岛桥',Averøy:'阿沃尔岛',
})
for (const { city, district } of [...DEPARTURES,...STREET_STARTS]) zh[`${city} · ${district}`] = `${zh[city]} · ${zh[district]}`
for (const time of ['night', 'dusk', 'day']) {
  zh[`${time} lighting`] = zh[time]
  zh[`${time} lighting (T)`] = `${zh[time]} (T)`
}

export function initialLanguage(locale: string, saved?: string | null): Language {
  return saved === 'zh' || saved === 'en' ? saved : /^zh(?:-|$)/i.test(locale) ? 'zh' : 'en'
}

export function readLanguage() {
  let saved: string | null = null
  try { saved = sessionStorage.getItem(preference) } catch { /* Sandboxed previews may not allow storage. */ }
  if (!saved && typeof location!=='undefined') saved=new URLSearchParams(location.search).get('lang')
  return initialLanguage(navigator.language, saved)
}

export function translate(language: Language, text: string) {
  if (language !== 'zh') return text === 'Clear key' ? 'Clear' : text
  return zh[text] ?? zh[text.toLowerCase()] ?? text
}

/** Bind only text that was part of our original template. Never inspect typed
 * values, selected stations or provider credits when switching languages. */
export function bindLanguage(root: HTMLElement, signal: AbortSignal, onChange: () => void) {
  let language = readLanguage()
  const t = (text: string) => translate(language, text)
  const toggle = root.querySelector<HTMLButtonElement>('[data-action=language]')!
  const apply: (() => void)[] = []
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node.parentElement?.closest('[data-field], [data-mute-text], .rf-setting-switch')) continue
    const original = node.textContent ?? ''
    const key = original.trim()
    if (!key || translate('zh', key) === key) continue
    const text = node
    apply.push(() => { text.textContent = original.replace(key, t(key)) })
  }
  for (const element of root.querySelectorAll('[aria-label], [title],optgroup[label]')) {
    for (const attr of ['title', 'aria-label','label']) {
      const key = element.getAttribute(attr)
      if (key && translate('zh', key) !== key) apply.push(() => element.setAttribute(attr, t(key)))
    }
  }

  function refresh() {
    document.documentElement.lang = language === 'zh' ? 'zh-CN' : 'en'
    document.title = language === 'zh' ? 'Roadframe · 城市驾驶模拟器' : 'Roadframe · City Driving Simulator'
    document.getElementById('world')?.setAttribute('aria-label', t('Three-dimensional city driving view'))
    for (const update of apply) update()
    toggle.textContent = language === 'zh' ? 'English' : '中文'
    toggle.lang = language === 'zh' ? 'en' : 'zh-CN'
  }
  toggle.addEventListener('click', () => {
    language = language === 'zh' ? 'en' : 'zh'
    try { sessionStorage.setItem(preference, language) } catch { /* Switching still works in memory. */ }
    refresh()
    onChange()
  }, { signal })
  refresh()
  return { t, get chinese() { return language === 'zh' } }
}
