/**
 * 声音（docs/DESIGN.md 的"界面、美术与声音"）：全是现算的几声，没有音频文件。定成败的那扇门敲三下、掀开、每到一档一下，
 * 回放里做完一间一下，赶上了打卡、没赶上车开走。默认不出声，点了开关才有，选了什么记在本机存储里。
 *
 * 1. 浏览器对象由参数传进来（SoundHost，默认是 window）。默认值在调用时才求，所以在 Node 里导入这个文件不出错；测试传一个
 *    假的。src/ui 和 App.tsx 里碰浏览器全局对象的只有几个胶水文件（tests/ui-boundary.test.ts 的第 7 条），这里是声音的
 *    那一个。渲染时不调用。
 * 2. 浏览器只许在用户点过页面以后出声：第一次要出声时才建 AudioContext，每次出声前先 resume 一下。上次开着、这次刚打开页面
 *    的，走到要出声的地方时玩家早就点过了。
 * 3. 拿不到 AudioContext、建不出来、放不出来，都当没声音，不报错：声音只是陪衬。
 * 4. 沙沙声用的噪声是固定的算式排出来的，不是随机数。
 */

import type { DoorSound } from './door';
import { readItem, writeItem, type KeyValueStore } from './storage';

/** 几种声音：定成败的那扇门的四种，盖章赶上了、没赶上，回放里做完一间。 */
export type SoundName = DoorSound | 'punch' | 'away' | 'room';

/** 用到的那一小部分 window。 */
export interface SoundHost {
  readonly AudioContext?: new () => AudioContext;
}

/** 本机存储里记着开没开的键，值是 'on' 或者 'off'。 */
export const SOUND_KEY = 'housekeeping-rush.sound';

/** 上次选的：没记过、读不出、写得不对，都是不出声。 */
export function loadSound(store: KeyValueStore | null): boolean {
  return readItem(store, SOUND_KEY) === 'on';
}

/** 记住这次选的；没存进去也照样这次有效。 */
export function saveSound(store: KeyValueStore | null, on: boolean): void {
  writeItem(store, SOUND_KEY, on ? 'on' : 'off');
}

/** 出一声的函数。AudioContext 第一次要用时才建，后面都用同一个（文件开头第 2、3 条）。 */
export function createSpeaker(host: SoundHost = window): (name: SoundName) => void {
  let context: AudioContext | null = null;
  return (name) => {
    try {
      const { AudioContext } = host;
      if (AudioContext === undefined) return;
      context ??= new AudioContext();
      // 被拒绝（还没点过页面）也不管，下一声再试。
      void context.resume().catch(() => undefined);
      SOUNDS[name](context);
    } catch {
      // 放不出来就没有这一声。
    }
  };
}

const SOUNDS: Readonly<Record<SoundName, (context: AudioContext) => void>> = {
  knock: (context) => {
    thud(context, 0, { from: 210, to: 120, seconds: 0.09, gain: 0.5 });
    hiss(context, 0, { type: 'lowpass', from: 1500, seconds: 0.035, gain: 0.35 });
  },
  open: (context) => hiss(context, 0, { type: 'bandpass', from: 500, to: 1500, seconds: 0.24, gain: 0.16 }),
  tick: (context) => hiss(context, 0, { type: 'highpass', from: 2600, seconds: 0.02, gain: 0.2 }),
  land: (context) => thud(context, 0, { from: 320, to: 240, seconds: 0.12, gain: 0.22, wave: 'triangle' }),
  punch: (context) => {
    hiss(context, 0, { type: 'bandpass', from: 2100, seconds: 0.03, gain: 0.7 });
    thud(context, 0, { from: 150, to: 60, seconds: 0.13, gain: 0.7 });
    hiss(context, 0.1, { type: 'bandpass', from: 3000, seconds: 0.02, gain: 0.3 });
  },
  away: (context) => {
    hiss(context, 0, { type: 'lowpass', from: 420, to: 120, seconds: 0.9, gain: 0.5 });
    thud(context, 0, { from: 95, to: 48, seconds: 0.8, gain: 0.35 });
  },
  room: (context) => thud(context, 0, { from: 660, to: 640, seconds: 0.07, gain: 0.05, wave: 'triangle' }),
};

/** 一声闷响：音高从 from 滑到 to 赫兹，seconds 秒里弱下去。when 是几秒以后。 */
function thud(
  context: AudioContext,
  when: number,
  sound: { readonly from: number; readonly to: number; readonly seconds: number; readonly gain: number; readonly wave?: OscillatorType },
): void {
  const start = context.currentTime + when;
  const end = start + sound.seconds;
  const oscillator = context.createOscillator();
  const gain = context.createGain();
  oscillator.type = sound.wave ?? 'sine';
  oscillator.frequency.setValueAtTime(sound.from, start);
  oscillator.frequency.exponentialRampToValueAtTime(sound.to, end);
  gain.gain.setValueAtTime(sound.gain, start);
  gain.gain.exponentialRampToValueAtTime(QUIET, end);
  oscillator.connect(gain).connect(context.destination);
  oscillator.start(start);
  oscillator.stop(end + 0.02);
}

/** 一声沙沙：噪声过一道滤波，频率从 from 滑到 to 赫兹（不给就不滑），seconds 秒里弱下去。 */
function hiss(
  context: AudioContext,
  when: number,
  sound: {
    readonly type: BiquadFilterType;
    readonly from: number;
    readonly to?: number;
    readonly seconds: number;
    readonly gain: number;
  },
): void {
  const start = context.currentTime + when;
  const length = Math.ceil(context.sampleRate * sound.seconds);
  const buffer = context.createBuffer(1, length, context.sampleRate);
  const samples = buffer.getChannelData(0);
  let seed = 1234567;
  for (let index = 0; index < length; index += 1) {
    seed = (seed * 16807) % 2147483647;
    samples[index] = (seed / 1073741823 - 1) * (1 - index / length) ** 2;
  }
  const source = context.createBufferSource();
  const filter = context.createBiquadFilter();
  const gain = context.createGain();
  source.buffer = buffer;
  filter.type = sound.type;
  filter.frequency.setValueAtTime(sound.from, start);
  if (sound.to !== undefined) filter.frequency.linearRampToValueAtTime(sound.to, start + sound.seconds);
  gain.gain.value = sound.gain;
  source.connect(filter).connect(gain).connect(context.destination);
  source.start(start);
}

/** 弱到听不见（指数滑动不能滑到 0）。 */
const QUIET = 0.0008;
