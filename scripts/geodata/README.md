# 开放城市测绘数据

## 涩谷区

[日本国土交通省 Project PLATEAU](https://www.mlit.go.jp/plateau/open-data/) 提供的 2025 年涩谷区 3D 都市模型，依据 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) 使用。PLATEAU 数据目录的条目为 `13113_bldg_lod2_no_texture` 和 `13113_tran_lod3`。脚本内保留了数据集版本对应的官方地址。

- `shibuya.py` 按建筑 ID 还原 Draco 网格，转换 ECEF 坐标到起点相对米制平面，从主要屋面高度截取若干水平剖面。去除面积很小的碎片，保留内院，在 0.1 米格网上简化轮廓。`shibuya.bin` 包含中心点距出生坐标 365 米以内的 643 栋建筑，共 1,276 个高度剖面。数值量化精度不等于测绘精度。
- `crossing.py` 提取涩谷站前路口及相接路段的 LoD3 车道、人行道边界，合并、裁剪并生成路缘。`crossing.bin` 存放其平面轮廓。路面材质、斑马线、广告、玻璃、邻近细部和交通信号均为本项目重建。
- `src/workers/shibuya.ts` 只在匹配的真实瓦片启用剖面，按占地替换重叠的 OSM 建筑。109 展示模型拥有优先权。`scramble.ts` 对齐真实路口。模拟路网不会混入这一组建筑或道路。数据由 Worker 导入，无需向玩家提供额外的下载服务。

复现时在仓库根目录运行以下命令。Python 环境及下载缓存可放在仓库外。普通开发、打包和游玩无需安装这些工具。

```sh
python -m pip install DracoPy==2.2.0 numpy==2.3.5 shapely==2.2.0 pyproj==3.8.0
python scripts/geodata/shibuya.py ../plateau-cache
python scripts/geodata/crossing.py ../plateau-cache
```

公开数据不保证永久地址稳定。已提交的二进制数据可独立用于构建。`scripts/notices.mjs` 把来源和许可证写入静态站点与单文件版。
