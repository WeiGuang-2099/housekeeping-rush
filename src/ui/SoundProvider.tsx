/**
 * 声音开没开、怎么出声的 context，套在 src/main.tsx 里、App 的外面：主界面和结算页都要用，开关在两边的页头各有一个
 * （SoundSwitch），是同一个状态。出声的胶水和记住选择都在 sound.ts。
 *
 * 1. 没有 Provider 时（渲染测试、服务端渲染）是不出声的，开关点了也没用。
 * 2. 打开的那一下马上敲一声，玩家听得见开了，也趁这次点击让浏览器放行。
 * 3. play 一直是同一个函数，开没开它自己看：回放、揭晓放到一半拨开关，不用从头放。
 */

import { createContext, use, useCallback, useMemo, useRef, useState, type ReactNode } from 'react';
import { useText } from '../content';
import { createSpeaker, loadSound, saveSound, type SoundName } from './sound';
import type { KeyValueStore } from './storage';

/** 声音开没开、改它、出一声（没开就不出）。 */
export interface SoundState {
  readonly on: boolean;
  readonly setOn: (on: boolean) => void;
  /** 出一声；一直是同一个函数（文件开头第 3 条）。 */
  readonly play: (name: SoundName) => void;
}

const SILENT: SoundState = { on: false, setOn: () => undefined, play: () => undefined };

const SoundContext = createContext<SoundState>(SILENT);

export function useSound(): SoundState {
  return use(SoundContext);
}

export interface SoundProviderProps {
  readonly children: ReactNode;
  /** 记住选择的存储，默认 null（不记）；main.tsx 传 browserStore()。 */
  readonly store?: KeyValueStore | null;
}

export function SoundProvider({ children, store = null }: SoundProviderProps) {
  const [on, setCurrent] = useState(() => loadSound(store));
  const current = useRef(on);
  const speaker = useRef<((name: SoundName) => void) | null>(null);
  const play = useCallback((name: SoundName) => {
    if (!current.current) return;
    speaker.current ??= createSpeaker();
    speaker.current(name);
  }, []);
  const value = useMemo(
    (): SoundState => ({
      on,
      setOn: (next) => {
        current.current = next;
        setCurrent(next);
        saveSound(store, next);
        play('knock');
      },
      play,
    }),
    [on, store, play],
  );
  return <SoundContext value={value}>{children}</SoundContext>;
}

/** 页头里的开关：按下去是开着。 */
export function SoundSwitch() {
  const t = useText();
  const { on, setOn } = useSound();
  return (
    <button type="button" className="sound-switch" aria-pressed={on} onClick={() => setOn(!on)}>
      {on ? t.sound.on : t.sound.off}
    </button>
  );
}
