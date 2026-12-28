# cloudbound-kids AI 入口

儿童向开放世界飞行网页游戏《云上航线》。详细说明见 `README.md`。

## 规则

- 地形高度只能来自 `src/game/noise.ts` 的 `getTerrainHeight()`；新增地标请在 `SITES` / `ZONES` 中登记并塑形地形。
- 帧循环内禁止 `new THREE.*`（几何体、材质、向量）；用模块级/成员级临时对象复用。
- 不加入扣血、失败、倒计时；碰撞只做柔和弹开 + 音效 + 粒子。
- 飞行模型禁止引入真实滚转自由度；pitch 必须保持在 `CONFIG.pitchLimit` 内。
- 手感参数集中在 `src/game/types.ts` 的 `CONFIG`。

## 验证

- `npm run build`（含 `tsc --noEmit`）必须零错误零告警。
- 浏览器检查：开始界面 → W 起飞 → 拖动转向 → V 切换视角 → Shift 降到地面/水面不穿透 → 控制台无报错，FPS 接近 60。
