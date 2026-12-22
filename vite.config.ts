import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

// base 用相对路径，这样同一份构建既能在本地预览，也能放在 GitHub Pages 的子路径下。
export default defineConfig({
  base: './',
  plugins: [react()],
  test: {
    // 界面的测试用 .tsx 写，在 Node 里用 react-dom/server 渲染成字符串，不需要浏览器环境。
    include: ['tests/**/*.test.{ts,tsx}'],
    environment: 'node',
    // 默认的 5 秒太紧：全部测试一起跑时，要在一批种子里找局面的几条要三五秒，机器忙一点就误报超时。
    // 性质测试另写 60 秒（tests/helpers/play.ts 的 TIMEOUT）。
    testTimeout: 30_000,
  },
});
