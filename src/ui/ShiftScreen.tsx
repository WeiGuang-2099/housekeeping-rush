/**
 * 班次主界面（docs/DESIGN.md 的"界面、美术与声音"）：上面是时间轴，中间是平面图，旁边是布草车和任务单，
 * 底部是动作栏（预览和五个按钮）；手机竖屏时布草车和任务单折到平面图下方（index.css）。
 * 布草车在任务单上面，不照线框图放在下面：任务单有 15 行，开过门的还多一行描述，越做越长，放在下面的布草车会落到
 * 贴底的动作栏后面，要往下滚才看得到（2026-12-13 试玩反馈）。放在上面，它的位置不随任务单变长而下移。
 *
 * 班次进行中只读 View：属性只有 observe 的结果、公开的参数和正在预览的动作（ScreenData，由 shift.ts 的 screenProps 给出），
 * 拿不到 World 和 State。预览由 preview.ts 按 View 和 params 算一次，交给各个部件：时间轴画虚影，平面图描出目标和路线，
 * 任务单描出那一行，布草车高亮要用的份数，动作栏写出代价。点房间、房号或按钮是选一个动作预览，
 * 确认才执行（onConfirm），取消不改动班次的状态。幽灵进度是阶段 2 的事。
 *
 * 页头在难度档后面画复制链接（CopyLink.tsx）。属性里没有种子，复制链接只是一个回调（onCopyLink），主界面不知道
 * 复制的是什么（docs/DESIGN.md 技术架构的"网址"）；不给回调就不画按钮，页头里只有游戏名和难度档。
 * 页头下面常驻一句目标和计分（语言包的 goal，贵宾超时、催房超时、没做完三类罚时的分钟数从 params.penalties 读）：
 * 整班都在，不被动作栏的字替掉，
 * 手机上也在第一屏。它下面是能展开的"怎么玩"（Guide.tsx，和首页的一样），平常收着，点开不改动班次的状态。
 * 班次结束以后从结算页回来看结束时的主界面，动作栏里有"看结算"（ActionBar.tsx），点了调 onSettlement；属性里只有
 * 这个回调，没有结算数据。不给就不画。
 *
 * 开新的一班（View 的日志是空的）时，焦点放在页头的游戏名上（h1 的 tabIndex 为 -1）：结算页的"再玩这一局""换一局"、
 * 浏览器前进后退换到另一班以后，按下去的按钮已经卸载，焦点不掉到 body 上，读屏软件从页头读起。打开页面时也一样。
 * 只在"是不是刚开的一班"变了时放一次，做了第一个动作以后不再动焦点。
 *
 * 动效（docs/DESIGN.md 美术方向的"动效"，关口以后的第 4 批）：确认了一个动作，日志正好多了一条（motion.ts 的 stepAfter，
 * 和上一次画的时候看到的最后一条比），就在 layout effect 里放这一步的动画（motion.ts 排时间，animate.ts 放），在画到屏幕上
 * 以前开始，第一帧就是这一步开始的样子，不先闪一下结束的样子。打开页面、回到班次、选预览、取消、换到另一班都不放。
 * effect 的清理把上一步的动画放到结束：下一步确认了、换了一班、离开主界面时不留到下一步。动画只动画面，班次的状态和
 * 能点什么都在确认那一刻就是新的。
 */

import { useEffect, useLayoutEffect, useRef } from 'react';
import { useText } from '../content';
import type { Action, LogEntry } from '../engine';
import { ActionBar } from './ActionBar';
import { playMotion } from './animate';
import { Cart } from './Cart';
import { CopyLink } from './CopyLink';
import { FloorPlan } from './FloorPlan';
import { Guide } from './Guide';
import { motionTracks, stepAfter } from './motion';
import { previewAction } from './preview';
import type { ScreenData } from './shift';
import { TaskSheet } from './TaskSheet';
import { Timeline } from './Timeline';

export interface ShiftScreenProps extends ScreenData {
  /** 选一个动作预览（换一个也是它）。 */
  readonly onSelect: (action: Action) => void;
  /** 取消预览。 */
  readonly onCancel: () => void;
  /** 确认正在预览的动作，执行它。 */
  readonly onConfirm: () => void;
  /** 复制这一班的链接，返回是否成功。只是一个回调，主界面不知道种子；不给就不画复制按钮。 */
  readonly onCopyLink?: () => Promise<boolean>;
  /** 班次结束以后去结算页，交给动作栏的"看结算"；不给就不画那个按钮。 */
  readonly onSettlement?: () => void;
}

export function ShiftScreen({
  view,
  params,
  selected,
  onSelect,
  onCancel,
  onConfirm,
  onCopyLink,
  onSettlement,
}: ShiftScreenProps) {
  const t = useText();
  const preview = selected === null ? null : previewAction(view, params, selected);
  const fresh = view.log.length === 0;
  const headingRef = useRef<HTMLHeadingElement>(null);
  // 开新的一班时焦点放在游戏名上（见文件开头）。
  useEffect(() => {
    if (fresh) headingRef.current?.focus();
  }, [fresh]);
  // 确认了一个动作就放这一步的动效；清理时把它放到结束（见文件开头）。
  const rootRef = useRef<HTMLElement>(null);
  const seenRef = useRef<LogEntry | null>(view.log[view.log.length - 1] ?? null);
  useLayoutEffect(() => {
    const seen = seenRef.current;
    seenRef.current = view.log[view.log.length - 1] ?? null;
    const root = rootRef.current;
    if (root === null || stepAfter(view, seen) === null) return undefined;
    return playMotion(root, motionTracks(view, params));
  }, [view, params]);
  return (
    <main className="shift" ref={rootRef}>
      <header className="shift-header">
        <h1 tabIndex={-1} ref={headingRef}>
          {t.title}
        </h1>
        <span className="shift-tier">{t.tier[params.tier]}</span>
        {onCopyLink !== undefined && <CopyLink onCopy={onCopyLink} />}
      </header>
      <p className="shift-goal">{t.goal(params.penalties.vipLate, params.penalties.rushLate, params.penalties.unfinished)}</p>
      <details className="shift-guide">
        <summary>{t.guide.title}</summary>
        <Guide params={params} />
      </details>
      <Timeline view={view} params={params} preview={preview} />
      <div className="shift-body">
        <FloorPlan view={view} params={params} preview={preview} onSelect={onSelect} />
        <aside className="shift-side">
          <Cart view={view} params={params} preview={preview} />
          <TaskSheet view={view} params={params} preview={preview} onSelect={onSelect} />
        </aside>
      </div>
      <ActionBar
        view={view}
        params={params}
        preview={preview}
        onSelect={onSelect}
        onCancel={onCancel}
        onConfirm={onConfirm}
        onSettlement={onSettlement}
      />
    </main>
  );
}
