import { defineConfig } from 'vite';

// 默认相对路径 './'，可直接部署到任意子路径（如 /cloudbound/）；
// 也可用 `npm run build:sub` 生成绝对 base=/cloudbound/ 的产物，或设置 CLOUDBOUND_BASE 环境变量。
export default defineConfig(({ command }) => ({
  base: command === 'build' ? process.env.CLOUDBOUND_BASE ?? './' : '/',
  build: {
    target: 'es2020',
    // three.js 单独成块并利于缓存；其压缩后体积本身 ~600kB，因此调高告警阈值
    chunkSizeWarningLimit: 800,
    rollupOptions: {
      output: {
        manualChunks: {
          three: ['three'],
        },
      },
    },
  },
}));
