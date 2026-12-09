# Roadframe

浏览器端的真实城市驾驶实验。阶段 1 从东京涩谷开始，使用 Three.js 白模、OpenFreeMap 免费矢量瓦片和确定性离线城市，验证跨瓦片行驶与资源回收。默认位置为北纬 35.6595°、东经 139.7004°，初始车头朝西。

## 运行

使用 Node.js 22.12+ 或更新的 LTS 版本，在支持 WebGL 2 的浏览器打开开发服务器。

```sh
npm install
npm run dev
```

默认开发端口为 3000。使用下面的命令检查 TypeScript 并生成静态站点，然后通过 HTTP 预览。可将整个 `dist/` 目录部署到静态托管，支持子目录部署，无需 API 密钥。

```sh
npx tsc --noEmit
npm run build
npm run preview
```

## 驾驶与调试

- W / ↑ 加速，S / ↓ 倒车，A、D / ←、→ 转向。普通前进上限 54 km/h，同时按住 Shift 可加速到 120 km/h。
- **Auto** 尝试在线瓦片，失败的格子继续显示程序化城市。**Mock** 强制所有瓦片使用离线生成器。状态文字显示车辆所在格子实际使用的数据源。
- **Pause** 暂停行驶。右上角的帮助菜单可以将车辆送回涩谷原点。触屏设备提供方向与加速按键。
- HUD 的 draw calls 和 triangles 取自上一次实际渲染。Geometries 统计渲染器已上传的几何体，九宫格展示当前可见窗口的就绪状态。

## 瓦片管线

1. `LocalFrame` 在 JS 双精度下保存 EPSG:3857 原点。局部 X 向东、Y 向上、Z 向南，米制平面使用原点纬度的余弦缩放。每块网格以本瓦片中心纬度换算物理尺寸，瓦片根节点补偿与当前参考纬度的尺度差。建筑竖直高度始终以米为单位。
2. 车辆离局部原点超过 2 km 后，在同一帧保存经纬度、更新参考纬度、归零车位、移动相机及其平滑目标，并重新定位瓦片根节点。已上传的顶点数组可以复用。
3. z15 九宫格独占 GPU 网格。调度器按车速和方向预测 8 秒后的窗口，仅在 CPU 侧预取前方格子。窗口之外保留一圈 CPU 缓存。每个请求有取消信号和超时，手动切源会使旧任务失效。
4. 根据 TileJSON 的 maxzoom 决定网络层级。当前源最高 z14，九宫格中的同源子格共享父瓦片请求。Worker 将父坐标投影到各自的 z15 窗口，并在边界裁剪网格和中心线。原始 PBF 按 LRU 管理，工作线程接收可转移的副本。
5. `Pbf` 和 `VectorTile` 解码，`earcut` 对建筑屋顶、公园和水面三角化并保留内环。墙体沿原轮廓挤出并写入垂直 AO。道路按车道数或等级估宽，按层级与道路等级微调高度。每格最多四类网格，Worker 将位置、法线、颜色、索引和中心线缓冲区以 Transferable 交回主线程。
6. 移出窗口时卸载整个根节点并逐个调用 `geometry.dispose()`。所有瓦片复用同一顶点色材质。关闭引擎时释放共享材质、车辆几何和纹理、渲染器，并终止两个 Worker。
7. Mock 根据全局街区坐标生成道路和建筑，然后复用在线瓦片的同一套裁剪及合批代码。相邻瓦片从同一街区定义恢复道路，在无网络、超时和 HTTP 429 时仍可驾驶。

## 阶段 2 接口

`TileStream.onCenterlines(listener)` 订阅后立即回放已加载瓦片，返回取消订阅函数。同一瓦片换源时先收到卸载事件，再收到新来源的加载事件。

```ts
const unsubscribe = stream.onCenterlines(event => {
  if (event.type === 'load') {
    // event.tile、event.source、event.lines 可交给下一阶段的空间索引。
  } else {
    // 按 event.tile 删除该瓦片的所有片段。
  }
})
```

`RoadLine.points` 是从瓦片西北角开始的交错 x/z 米制坐标。片段保留要素 ID、道路等级、实际或推断的宽度、layer、桥隧标识、通行权限和单行方向。转换到场景坐标时，先乘 `frame.tileSize(tile.z) / frame.tileGroundSize(tile)`，再加 `frame.tilePosition(tile)`。索引可按「瓦片键 + 片段序号」管理，避免把共享要素 ID 的多个裁剪片段覆盖掉。

## 当前边界

- 车辆自由移动，允许穿越建筑或离开道路。当前 `layer` 高差服务于可视化，真实桥高和可通行拓扑留给下一阶段。
- 矢量瓦片会省略部分原始 OSM 标签。已明确受限的道路按现有标签过滤，缺失的访问标签标为 `unspecified`，缺失的道路宽度和建筑高度为估计值。不同日期的 OpenFreeMap 快照会产生不同的在线城市。
- 地图服务缺席时仍需能访问应用自己的 HTML、脚本和 Worker。下载后的构建产物可由本机 HTTP 服务器离线运行。
- 经度可跨越反经线。纬度限制为 Web Mercator 的约 ±85.05113°。实际帧率与设备、可见三角形和 GPU 有关。

地图数据与格式来源见 [OpenStreetMap](https://www.openstreetmap.org/copyright)、[OpenMapTiles](https://openmaptiles.org/) 和 [OpenFreeMap](https://openfreemap.org/)。
