import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { openLanding } from './ui/address';
import { LanguageProvider } from './ui/LanguageProvider';
import { browserStore } from './ui/storage';
import './index.css';

const root = document.getElementById('root');
if (!root) throw new Error('找不到 #root 节点');

// 在渲染之前读一次网址：没带种子就生成一个，不规范就改正（replaceState，不新增历史记录），另外记下网址本来带没带种子
// （没带的话首页可以选难度）。模块只执行一次，严格模式也不会让它多跑一遍，所以网址和开出来的这一班对得上。
const landing = openLanding();

// 当前语言的 context 套在 App 外面：切换语言时班次的 reducer 不重新挂载。记住的语言存在浏览器的本机存储里。
createRoot(root).render(
  <StrictMode>
    <LanguageProvider store={browserStore()}>
      <App landing={landing} />
    </LanguageProvider>
  </StrictMode>,
);
