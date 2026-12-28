# 云上航线 Cloudbound Kids

面向儿童的低多边形开放世界飞行网页游戏：WASD + 鼠标，第一/第三人称平滑切换，零挫败（不扣血、不黑屏、不倒计时）。

技术栈：Vite 6 + TypeScript (strict) + Three.js r170，原生 DOM HUD，Web Audio 程序化音效（无外部资源文件）。

## 命令

```bash
npm install
npm run dev        # 开发服务器（默认 http://localhost:5173）
npm run build      # tsc 类型检查 + 生产构建，base='./'，可放任意子路径
npm run build:sub  # 生成绝对 base=/cloudbound/ 的产物
npm run preview
```

也可以用 `CLOUDBOUND_BASE=/xxx/ npm run build` 自定义部署前缀。

## 操作

| 输入 | 作用 |
| --- | --- |
| W / ↑ | 加速（松开后滑翔缓慢减速） |
| S / ↓ | 减速 / 轻刹车悬停（不会倒飞） |
| A D / ← → | 左右平移 + 转向辅助（视觉侧倾） |
| Space | 垂直上升 |
| Shift / C | 垂直下降 |
| V 或右上角按钮 | 第一 / 第三人称切换（0.3s 平滑） |
| R | 一键回正并短暂停稳 |
| E | 吸取附近星星 + 泡泡彩带 |
| 鼠标 | 默认「拖动看」（按住左/右键拖动）；右上角切换为「锁定看」（Pointer Lock，ESC 释放） |

## 目录

```
src/
  main.ts               入口（含 HMR 清理）
  style.css             HUD 样式
  game/types.ts         配置 CONFIG、控制状态、视角枚举、涂装、数学小工具
  game/noise.ts         种子 Simplex 噪声 + getTerrainHeight() 单一真源 + 地标坐标 SITES
  game/chunks.ts        7x7 区块对象池 + 跟随水面
  game/landmarks.ts     植被/云层/星星/圆环（InstancedMesh）+ 浮空岛/彩虹门/灯塔/风车谷/云朵鲸鱼
  game/particles.ts     固定容量粒子池（尾迹、彩带、溅水）
  game/aircraft.ts      低多边形飞机、尾迹、地面高度光斑
  game/controller.ts    输入（双鼠标模式）+ 街机伪六轴飞行 + 防穿地 + 柔和碰撞
  game/cameraRig.ts     相机插值、FOV 速度感、风挡 HUD 锚点
  game/audio.ts         Web Audio 风声与反馈音
  game/engine.ts        主循环、FPS 统计、资源清理
  ui/HudOverlay.ts      原生 DOM HUD
```

## 关键约束落点

- 防穿地：`FlightController.enforceGround()`（controller.ts），每帧与碰撞后各执行一次，`y >= max(terrainY, waterY) + 2.8`；地面沿法线柔和弹开，水面溅水托底；近地自动抬头。
- 防晕：飞行模型只有 yaw/pitch 两个真实姿态，bank 仅视觉且限制 ±26°；pitch 钳制 ±72°；相机 `up` 恒为世界 Y，第一人称不带滚转。
- 视角切换：`CameraRig.update()` 0.3s 线性推进 + smoothstep；`GameEngine.toggleView()` 调用 `clearAngularMomentum()` 并丢弃残留鼠标位移。
- 性能：区块/植被/星星/圆环/云/粒子均为预分配池，帧循环内无 `new THREE.*`。

## 需要浏览器实测调参的手感项

1. 鼠标灵敏度 `CONFIG.defaultSensitivity`（HUD 涂装抽屉内可实时调）与 yaw/pitch 阻尼（controller.ts 中 `damp(..., 9 / 7, dt)`）。
2. FOV 速度感幅度 `CONFIG.fovSpeedBoost` 与第一/第三人称 FOV（62 / 74）。
3. 雾效 `CONFIG.fogDensity`（0.0038）与区块尺寸/半径的匹配：太淡会看见 7x7 边缘，太浓会挡住远处地标。

## 本地数据

仅在 `localStorage['cloudbound-kids-settings-v1']` 保存涂装、声音、鼠标模式、灵敏度；不上传任何数据。
