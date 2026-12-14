/**
 * 复制链接（docs/DESIGN.md 技术架构的"网址"）和复制挑战（"本机成绩"）：一两个按钮，下面一行提示。主界面的页头只有复制链接；
 * 结算页给了 onCopyChallenge，在复制链接前面多一个复制挑战，两个按钮共用那一行提示。
 *
 * 1. 复制什么由调用方给的回调决定（App 给的是 address.ts 的 copyLink、copyChallenge：按正在玩的这一班生成链接，只带 seed
 *    和 tier；挑战再由 App 拼上一段话），这里只管显示结果：提示那一行平常为空；复制成功写一句，COPIED_MS（3 秒）以后
 *    清空；失败写一句，FAILED_MS（8 秒）以后清空。失败的那句留得长一些，好让人看清要从哪里复制；可它浮在时间轴上（窄屏上
 *    会盖住"现在"和时限的小旗），所以也不能一直留着。再点一次照样重新显示、重新计时。提示按上一次点的是哪个按钮取字
 *    （CopyNote 的 kind）。
 * 2. 提示那一行一直画出来（role="status"），平常是空的：读屏软件要先有这个节点，才会念出后来的变化。它绝对定位在按钮下方、
 *    靠右（index.css），不占布局：提示出现、消失时按钮不挪，页头的高度也不变，连点时第二下还点在原来的位置。
 * 3. 点的时候先设回平常，接着在同一个调用里调回调，前面不能有 await：Safari 只认用户手势里同步发起的剪贴板写入。
 *    先设回平常，连点时计时重新开始，读屏也会再念一次。两个按钮先后点、前一次的结果后回来时，只认最后一次点的
 *    （copyLatest 给每次点击编号），提示不会写成前一个按钮的。
 * 4. 逻辑在导出的函数里（copyLatest、copyWithStatus、clearNoteLater），组件只剩接线：react-dom/server 不执行事件处理函数和
 *    effect，这几个函数在 Node 里用假的 setNote 和假的计时器测。点击这条路（按钮的 onClick 调 onCopy(kind)，CopyLink 交给它的
 *    处理函数同步调用对应的回调）由 tests/ui-app.test.tsx 把组件当函数调、查返回的元素树；effect 的接线照源码查。
 * 5. 按钮标 data-copy（link 或 challenge），不用 data-action：渲染测试按 data-action 找动作栏的五个按钮。
 */

import { useEffect, useRef, useState } from 'react';
import { useText } from '../content';
import { copyLabel, copyNoteText } from './format';

/** 上一次复制的结果：还没复制过（或者提示已经清空）、已复制、失败。 */
export type CopyStatus = 'idle' | 'copied' | 'failed';
/** 复制什么：这一班的链接，或者结算页的挑战（一段话加链接）。决定按钮上的字和提示。 */
export type CopyKind = 'link' | 'challenge';

/** 那一行提示：上一次点的是哪个按钮、结果如何。 */
export interface CopyNote {
  readonly kind: CopyKind;
  readonly status: CopyStatus;
}

/** 平常：还没复制过，没有提示。 */
export const IDLE_NOTE: CopyNote = { kind: 'link', status: 'idle' };
/** 已复制的提示留多久（毫秒）。界面的常数，不是玩法数值，所以不放 params。 */
export const COPIED_MS = 3000;
/** 复制失败的提示留多久（毫秒），比已复制的长，好让人看清要从哪里复制。同样是界面的常数。 */
export const FAILED_MS = 8000;
/** 主界面：只有复制链接。 */
const LINK_ONLY: readonly CopyKind[] = ['link'];
/** 结算页：先复制挑战，再复制链接。 */
const WITH_CHALLENGE: readonly CopyKind[] = ['challenge', 'link'];

export interface CopyLinkViewProps {
  /** 画哪几个按钮，按这个顺序。 */
  readonly kinds: readonly CopyKind[];
  /** 那一行提示。 */
  readonly note: CopyNote;
  /** 点了 kind 那个按钮。 */
  readonly onCopy: (kind: CopyKind) => void;
}

/** 不带状态的样子，渲染测试直接画每一种状态。 */
export function CopyLinkView({ kinds, note, onCopy }: CopyLinkViewProps) {
  const t = useText();
  return (
    <div className="copy-link">
      {kinds.map((kind) => (
        <button key={kind} type="button" className="copy-link-button" data-copy={kind} onClick={() => onCopy(kind)}>
          {copyLabel(kind, t)}
        </button>
      ))}
      <span className="copy-link-note" role="status">
        {copyNoteText(note, t)}
      </span>
    </div>
  );
}

export interface CopyLinkProps {
  /** 复制这一班的链接，返回是否成功（App 给的是 address.ts 的 copyLink）。 */
  readonly onCopy: () => Promise<boolean>;
  /** 复制挑战（结算页），返回是否成功：给了就在复制链接前面多一个按钮，两个按钮共用那一行提示。 */
  readonly onCopyChallenge?: () => Promise<boolean>;
}

/** 带状态：记着那一行提示和点了几次。主界面的页头和结算页都用它。 */
export function CopyLink({ onCopy, onCopyChallenge }: CopyLinkProps) {
  const [note, setNote] = useState<CopyNote>(IDLE_NOTE);
  const clicks = useRef(0);
  useEffect(() => clearNoteLater(note, setNote), [note]);
  const copy = (kind: CopyKind): void => {
    const target = kind === 'link' ? onCopy : onCopyChallenge;
    if (target !== undefined) void copyLatest(kind, target, clicks, setNote);
  };
  return <CopyLinkView kinds={onCopyChallenge === undefined ? LINK_ONLY : WITH_CHALLENGE} note={note} onCopy={copy} />;
}

/** 点了第几次（CopyLink 用 useRef 持有）。 */
export interface ClickCount {
  current: number;
}

/**
 * 点一次 kind 那个按钮：给这次点击编号（clicks 加一），再交给 copyWithStatus；结果回来时，只有这次还是最后一次点击才
 * 写进提示（文件开头第 3 条）。返回的 promise 在处理完结果以后完成，测试用它等结果。
 */
export function copyLatest(
  kind: CopyKind,
  onCopy: () => Promise<boolean>,
  clicks: ClickCount,
  setNote: (note: CopyNote) => void,
): Promise<void> {
  clicks.current += 1;
  const click = clicks.current;
  return copyWithStatus(onCopy, (status) => {
    if (clicks.current === click) setNote({ kind, status });
  });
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
 * 提示过一会儿清空，是 CopyLink 的 effect：已复制的 COPIED_MS 以后、失败的 FAILED_MS 以后设回平常（按钮不变）。定一个
 * 计时器，返回取消它的函数（effect 的清理：提示变了、连点、卸载时取消）；平常没有提示，什么也不做。
 */
export function clearNoteLater(note: CopyNote, setNote: (note: CopyNote) => void): (() => void) | undefined {
  const delay = noteDuration(note.status);
  if (delay === null) return undefined;
  const timer = setTimeout(() => setNote({ kind: note.kind, status: 'idle' }), delay);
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
