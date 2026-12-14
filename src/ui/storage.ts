/**
 * 本机存储（docs/DESIGN.md 技术选型的"存储"）：记选的语言（language.ts）和本机成绩（records.ts），阶段 3 的进度也用它。
 * 读写都包在 try/catch 里：拿不到存储、读不出、写不进（存满了、禁用了存储、某些隐私模式）时游戏照样能玩，只是下次打开不记得。
 * 纯函数加一个读全局的 browserStore，存储由调用方传进来，测试传一个假的。
 */

/** 用到的两个方法，是浏览器 Storage 的子集。 */
export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/**
 * 浏览器的 localStorage，拿不到时为 null。拿不到的情形有三种：Node 里没有这个全局（本机和 CI 都是 Node 24）；
 * 更新的 Node 可能放一个没有方法的占位；一访问就抛错（禁用了存储、某些隐私模式）。
 */
export function browserStore(): KeyValueStore | null {
  try {
    const value: unknown = globalThis.localStorage;
    return isStore(value) ? value : null;
  } catch {
    return null;
  }
}

/** value 有 getItem 和 setItem 两个方法。 */
function isStore(value: unknown): value is KeyValueStore {
  return (
    typeof value === 'object' &&
    value !== null &&
    'getItem' in value &&
    typeof value.getItem === 'function' &&
    'setItem' in value &&
    typeof value.setItem === 'function'
  );
}

/** 读 key。没有这个键、没有存储、读的时候抛错，都给 null。只要个值、不管读没读出来的用它（language.ts）。 */
export function readItem(store: KeyValueStore | null, key: string): string | null {
  return tryReadItem(store, key) ?? null;
}

/**
 * 读 key，分得清没有和读不出：没有这个键给 null；没有存储、读的时候抛错给 undefined。读完还要写回去的用它
 * （records.ts：读不出就不写，免得把读不出的那些冲掉）。
 */
export function tryReadItem(store: KeyValueStore | null, key: string): string | null | undefined {
  if (store === null) return undefined;
  try {
    return store.getItem(key);
  } catch {
    return undefined;
  }
}

/** 写 key。写进去了给 true；没有存储、或者写的时候抛错（存满了），都给 false。 */
export function writeItem(store: KeyValueStore | null, key: string, value: string): boolean {
  if (store === null) return false;
  try {
    store.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}
