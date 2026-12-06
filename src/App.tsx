/**
 * 应用的根组件：一个 reducer 持有班次的 World 和 State，以及正在预览的动作（src/ui/shift.ts）。主界面只拿到 screenProps
 * 给出的 View、params 和正在预览的动作，加上复制链接的回调；点房间、房号或按钮是选一个动作预览，确认才执行，
 * 取消不改动班次的状态。
 *
 * 1. 种子和难度档来自网址（docs/DESIGN.md 技术架构的"网址"）：main.tsx 在渲染之前用 openAddress 读一次地址栏
 *    （没带种子就生成一个，不规范就改正），作为 initialLink 传进来，只在第一次渲染时用。不要把 openAddress、newSeed
 *    挪进渲染或 useReducer 的初始化函数：严格模式会把它们调两次，生成两个种子，网址和世界就对不上了。
 * 2. 浏览器前进、后退：effect 里订阅 popstate（address.ts 的 watchAddress），派发 reducer 的 open：网址指向另一班就从
 *    08:30 重开那一班，同一班（只改了 # 后面）原样不动。
 * 3. 复制链接：onCopyLink 按正在玩的这一班（shiftLink）复制只带 seed 和 tier 的链接，主界面只拿到这个回调，拿不到种子。
 * 4. 渲染时只调用纯函数，所以 App 能在 Node 里用 react-dom/server 画出来（tests/ui-app.test.tsx）。
 *    "再玩这一局""换一局"放在结算页（下一项）：再玩是 start 加 shiftLink(model)；换一局是 newSeed()、pushLink，再派发 start。
 *    每日班次（阶段 3）按日期定种子和难度档。
 */

import { useCallback, useEffect, useMemo, useReducer } from 'react';
import type { Action } from './engine';
import { copyLink, watchAddress } from './ui/address';
import type { ShiftLink } from './ui/link';
import { ShiftScreen } from './ui/ShiftScreen';
import { screenProps, shiftLink, shiftReducer, startShift } from './ui/shift';

export interface AppProps {
  /** 打开页面时网址给出的这一班：main.tsx 在渲染之前用 openAddress 读一次。只在第一次渲染时用。 */
  readonly initialLink: ShiftLink;
}

export function App({ initialLink }: AppProps) {
  const [model, dispatch] = useReducer(shiftReducer, initialLink, (link: ShiftLink) => startShift(link.seed, link.tier));
  const data = useMemo(() => screenProps(model), [model]);
  const onSelect = useCallback((action: Action) => dispatch({ type: 'select', action }), []);
  const onCancel = useCallback(() => dispatch({ type: 'cancel' }), []);
  const onConfirm = useCallback(() => dispatch({ type: 'confirm' }), []);
  // 浏览器前进、后退：重开网址指向的那一班；同一班原样不动（reducer 的 open）。返回的取消监听就是 effect 的清理。
  useEffect(() => watchAddress((link) => dispatch({ type: 'open', seed: link.seed, tier: link.tier })), []);
  const onCopyLink = useCallback(() => copyLink(shiftLink(model)), [model]);
  return (
    <ShiftScreen
      view={data.view}
      params={data.params}
      selected={data.selected}
      onSelect={onSelect}
      onCancel={onCancel}
      onConfirm={onConfirm}
      onCopyLink={onCopyLink}
    />
  );
}
