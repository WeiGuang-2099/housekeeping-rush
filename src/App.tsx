/**
 * 应用的根组件：一个 reducer 持有班次的 World 和 State、正在预览的动作和现在显示的那一屏（src/ui/shift.ts）。
 * 班次进行中画主界面，它只拿到 screenProps 给出的 View、params 和正在预览的动作，加上几个回调；点房间、房号或按钮是
 * 选一个动作预览，确认才执行，取消不改动班次的状态。确认收工还车以后画结算页，它只拿到 settlementProps 给出的结算数据
 * 和 params，加上几个回调。
 *
 * 1. 种子和难度档来自网址（docs/DESIGN.md 技术架构的"网址"）：main.tsx 在渲染之前用 openAddress 读一次地址栏
 *    （没带种子就生成一个，不规范就改正），作为 initialLink 传进来，只在第一次渲染时用。不要把 openAddress、newSeed
 *    挪进渲染或 useReducer 的初始化函数：严格模式会把它们调两次，生成两个种子，网址和世界就对不上了。
 * 2. 浏览器前进、后退：effect 里订阅 popstate（address.ts 的 watchAddress），派发 reducer 的 open：网址指向另一班就从
 *    08:30 重开那一班，同一班（只改了 # 后面）原样不动。
 * 3. App 只持有 reducer 和 popstate 的订阅，画哪一屏、各个回调派发什么在 AppView：它拿 reducer 的 model 和 dispatch，
 *    自己不持有状态，测试直接把结束的 model 和记下消息的 dispatch 交给它，查交给结算页的回调派发了什么
 *    （tests/ui-app.test.tsx；服务端渲染里 dispatch 什么也不做）。
 * 4. 复制链接：onCopyLink 按正在玩的这一班（shiftLink）复制只带 seed 和 tier 的链接，主界面和结算页只拿到这个回调，
 *    拿不到种子。
 * 5. 结算页（docs/TASKS.md 结算页那一项）：
 *    - 结算数据只在班次结束以后算（硬约束 10）：进行中是 null，不跑新手；结束以后 world 和 state 不再变，切屏只改 page，
 *      useMemo 不重算。page 为结算页却没有结算数据时直接抛错：reducer 保证结算页只在班次结束以后出现
 *      （shift.ts 开头第 2 条），走到这里说明出了错，马上暴露。
 *    - 回到班次、看结算：派发 show，在结束时的主界面和结算页之间切换。
 *    - 再玩这一局：同一个种子和难度档（shiftLink），网址不变，派发 start。
 *    - 换一局：newSeed 生成新种子，难度档不变；先 pushLink 新增一条历史记录（address.ts 开头第 2 条），再派发 start：
 *      pushState 抛错时班次不换，网址和班次不会对不上。随机数在事件处理函数里，reducer 仍是纯函数。
 *    - 切屏和开新的一班以后回到页面顶上（scroll.ts）。
 * 6. 渲染时只调用纯函数，所以 App 能在 Node 里用 react-dom/server 画出来（tests/ui-app.test.tsx）。
 *    每日班次（阶段 3）按日期定种子和难度档。
 */

import { useCallback, useEffect, useMemo, useReducer } from 'react';
import type { Action } from './engine';
import { copyLink, newSeed, pushLink, watchAddress } from './ui/address';
import type { ShiftLink } from './ui/link';
import { scrollToTop } from './ui/scroll';
import { SettlementScreen } from './ui/SettlementScreen';
import { ShiftScreen } from './ui/ShiftScreen';
import {
  screenProps,
  settlementProps,
  shiftLink,
  shiftReducer,
  startShift,
  type ShiftMessage,
  type ShiftModel,
} from './ui/shift';

export interface AppProps {
  /** 打开页面时网址给出的这一班：main.tsx 在渲染之前用 openAddress 读一次。只在第一次渲染时用。 */
  readonly initialLink: ShiftLink;
}

export function App({ initialLink }: AppProps) {
  const [model, dispatch] = useReducer(shiftReducer, initialLink, (link: ShiftLink) => startShift(link.seed, link.tier));
  // 浏览器前进、后退：重开网址指向的那一班；同一班原样不动（reducer 的 open）。返回的取消监听就是 effect 的清理。
  useEffect(() => watchAddress((link) => dispatch({ type: 'open', seed: link.seed, tier: link.tier })), []);
  return <AppView model={model} dispatch={dispatch} />;
}

export interface AppViewProps {
  /** reducer 现在的状态。 */
  readonly model: ShiftModel;
  /** 把消息交给 reducer。 */
  readonly dispatch: (message: ShiftMessage) => void;
}

/** 按 model 画主界面或结算页，回调把消息交给 dispatch（文件开头第 3、5 条）。 */
export function AppView({ model, dispatch }: AppViewProps) {
  const data = useMemo(() => screenProps(model), [model]);
  // 结算只在班次结束以后算；切屏只改 page，world 和 state 不变，不重算（文件开头第 5 条）。
  const result = useMemo(() => (model.state.ended === null ? null : settlementProps(model)), [model.world, model.state]);
  const onSelect = useCallback((action: Action) => dispatch({ type: 'select', action }), [dispatch]);
  const onCancel = useCallback(() => dispatch({ type: 'cancel' }), [dispatch]);
  const onConfirm = useCallback(() => dispatch({ type: 'confirm' }), [dispatch]);
  const onCopyLink = useCallback(() => copyLink(shiftLink(model)), [model]);
  const onSettlement = useCallback(() => dispatch({ type: 'show', page: 'settlement' }), [dispatch]);
  const onBack = useCallback(() => dispatch({ type: 'show', page: 'shift' }), [dispatch]);
  const onReplay = useCallback(() => dispatch({ type: 'start', ...shiftLink(model) }), [model, dispatch]);
  const onNewShift = useCallback(() => {
    const next: ShiftLink = { seed: newSeed(), tier: shiftLink(model).tier };
    pushLink(next);
    dispatch({ type: 'start', ...next });
  }, [model, dispatch]);
  // 切屏和开新的一班以后回到页面顶上。
  useEffect(() => scrollToTop(), [model.page, model.world]);

  if (model.page === 'settlement') {
    if (result === null) throw new Error('应用：班次还没结束，不该显示结算页');
    return (
      <SettlementScreen
        settlement={result.settlement}
        params={result.params}
        onBack={onBack}
        onReplay={onReplay}
        onNewShift={onNewShift}
        onCopyLink={onCopyLink}
      />
    );
  }
  return (
    <ShiftScreen
      view={data.view}
      params={data.params}
      selected={data.selected}
      onSelect={onSelect}
      onCancel={onCancel}
      onConfirm={onConfirm}
      onCopyLink={onCopyLink}
      onSettlement={onSettlement}
    />
  );
}
