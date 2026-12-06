import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { LanguageProvider } from './ui/LanguageProvider';
import { browserStore } from './ui/storage';
import './index.css';

const root = document.getElementById('root');
if (!root) throw new Error('找不到 #root 节点');

// 当前语言的 context 套在 App 外面：切换语言时班次的 reducer 不重新挂载。记住的语言存在浏览器的本机存储里。
createRoot(root).render(
  <StrictMode>
    <LanguageProvider store={browserStore()}>
      <App />
    </LanguageProvider>
  </StrictMode>,
);
