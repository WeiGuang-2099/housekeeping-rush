/**
 * 复制链接（docs/DESIGN.md 技术架构的"网址"）：一个按钮，旁边一行说明。主界面的页头用它，结算页也可以用。
 *
 * 1. 复制什么由调用方给的 onCopy 决定（App 给的是 address.ts 的 copyLink：按正在玩的这一班生成链接，只带 seed 和 tier），
 *    这里只管显示结果：说明那一行平常为空；复制成功写一句，COPIED_MS（3 秒）以后清空；失败写一句，FAILED_MS（8 秒）以后
 *    清空。失败的那句留得长一些，好让人看清要从哪里复制；可它浮在时间轴上（窄屏上会盖住"现在"和时限的小旗），所以也不能
 *    一直留着。再点一次照样重新显示、重新计时。
 * 2. 说明那一行一直画出来（role="status"），平常是空的：读屏软件要先有这个节点，才会念出后来的变化。它绝对定位在按钮下方、
 *    靠右（index.css），不占布局：提示出现、消失时按钮不挪，页头的高度也不变，连点时第二下还点在原来的位置。
 * 3. 点的时候先设回平常，接着在同一个调用里调 onCopy，前面不能有 await：Safari 只认用户手势里同步发起的剪贴板写入。
 *    先设回平常，连点时计时重新开始，读屏也会再念一次。
 * 4. 逻辑在两个导出的函数里（copyWithStatus、clearNoteLater），组件只剩接线：react-dom/server 不执行事件处理函数和
 *    effect，这两个函数在 Node 里用假的 setStatus 和假的计时器测。点击这条路（按钮的 onClick 是 onCopy，CopyLink 交给它的
 *    处理函数同步调用传进来的 onCopy）由 tests/ui-app.test.tsx 把组件当函数调、查返回的元素树；effect 的接线照源码查。
 * 5. 按钮标 data-copy，不用 data-action：渲染测试按 data-action 找动作栏的五个按钮。
 */

import { useEffect, useState } from 'react';
import { useText } from '../content';
import { copyNoteText } from './format';

/** 上一次复制的结果：还没复制过（或者提示已经清空）、已复制、失败。 */
export type CopyStatus = 'idle' | 'copied' | 'failed';
/** 已复制的提示留多久（毫秒）。界面的常数，不是玩法数值，所以不放 params。 */
export const COPIED_MS = 3000;
/** 复制失败的提示留多久（毫秒），比已复制的长，好让人看清要从哪里复制。同样是界面的常数。 */
export const FAILED_MS = 8000;

export interface CopyLinkViewProps {
  readonly status: CopyStatus;
  readonly onCopy: () => void;
}

/** 不带状态的样子，渲染测试直接画每一种状态。 */
export function CopyLinkView({ status, onCopy }: CopyLinkViewProps) {
  const t = useText();
  return (
    <div className="copy-link">
      <button type="button" className="copy-link-button" data-copy="link" onClick={onCopy}>
        {t.link.copy}
      </button>
      <span className="copy-link-note" role="status">
        {copyNoteText(status, t)}
      </span>
    </div>
  );
}

export interface CopyLinkProps {
  /** 复制这一班的链接，返回是否成功（App 给的是 address.ts 的 copyLink）。 */
  readonly onCopy: () => Promise<boolean>;
}

/** 带状态：记着上一次复制的结果。主界面的页头用它，结算页也可以用。 */
export function CopyLink({ onCopy }: CopyLinkProps) {
  const [status, setStatus] = useState<CopyStatus>('idle');
  useEffect(() => clearNoteLater(status, setStatus), [status]);
  const copy = (): void => {
    void copyWithStatus(onCopy, setStatus);
  };
  return <CopyLinkView status={status} onCopy={copy} />;
}

/**
 * 点一次复制：先设回平常，再在同一个调用里调 onCopy（前面不能有 await，见文件开头第 3 条）；成功设成已复制，
 * 失败（给了 false、promise 失败，或者 onCopy 同步抛错）设成失败，不把错误抛进点击的处理函数。
 * onCopy 在 Promise 的执行函数里调用：执行函数是同步跑的，所以仍在这次点击里。返回的 promise 在设好结果以后完成，
 * 测试用它等结果。
 */
export function copyWithStatus(onCopy: () => Promise<boolean>, setStatus: (status: CopyStatus) => void): Promise<void> {
  setStatus('idle');
  return new Promise<boolean>((resolve) => resolve(onCopy())).then(
    (ok) => setStatus(ok ? 'copied' : 'failed'),
    () => setStatus('failed'),
  );
}

/**
 * 提示过一会儿清空，是 CopyLink 的 effect：已复制的 COPIED_MS 以后、失败的 FAILED_MS 以后设回平常。定一个计时器，
 * 返回取消它的函数（effect 的清理：状态变了、连点、卸载时取消）；平常没有提示，什么也不做。
 */
export function clearNoteLater(status: CopyStatus, setStatus: (status: CopyStatus) => void): (() => void) | undefined {
  const delay = noteDuration(status);
  if (delay === null) return undefined;
  const timer = setTimeout(() => setStatus('idle'), delay);
  return () => clearTimeout(timer);
}

/** 提示留多久（毫秒）：已复制 COPIED_MS，失败 FAILED_MS；平常没有提示，给 null。 */
function noteDuration(status: CopyStatus): number | null {
  switch (status) {
    case 'idle':
      return null;
    case 'copied':
      return COPIED_MS;
    case 'failed':
      return FAILED_MS;
  }
}
