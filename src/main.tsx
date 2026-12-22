import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { openLanding } from './ui/address';
import { LanguageProvider } from './ui/LanguageProvider';
import { SoundProvider } from './ui/SoundProvider';
import { browserStore } from './ui/storage';
import './index.css';

const root = document.getElementById('root');
if (!root) throw new Error('找不到 #root 节点');

// 在渲染之前读一次网址：没带种子就生成一个，不规范就改正（replaceState，不新增历史记录），另外记下网址本来带没带种子
// （没带的话首页可以选难度）。模块只执行一次，严格模式也不会让它多跑一遍，所以网址和开出来的这一班对得上。
const landing = openLanding();

// 浏览器的本机存储：记住的语言、声音开没开和每一班的成绩都存在这里，拿不到时是 null（照样能玩，只是下次不记得）。
const store = browserStore();

// 当前语言和声音的 context 套在 App 外面：切换时班次的 reducer 不重新挂载。
createRoot(root).render(
  <StrictMode>
    <LanguageProvider store={store}>
      <SoundProvider store={store}>
        <App landing={landing} store={store} />
      </SoundProvider>
    </LanguageProvider>
  </StrictMode>,
);
