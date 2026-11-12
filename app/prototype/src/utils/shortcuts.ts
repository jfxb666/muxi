/**
 * 全局快捷键解析器(Task 8 / v5 创新 1):纯函数,页面层注册,组件层只认动作。
 * 互斥次序固定:输入聚焦最先挡(P2-2,Esc 不吞)→ 模态开启只认 Esc → 阶段/生成锁。
 */
export type ShortcutAction =
  | 'stage-1'
  | 'stage-2'
  | 'stage-3'
  | 'toggle-play'
  | 'add-highlight'
  | 'add-hook'
  | 'delete-point'
  | 'undo'
  | 'close-overlay'
  | 'help';

export interface ShortcutKeyEvent {
  key: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  shiftKey?: boolean;
  altKey?: boolean;
}

export interface ShortcutEnv {
  /** 目标是 input/textarea/contentEditable(含模态内输入框) */
  inputFocused: boolean;
  /** 帮助/识别配置/设置任一浮层打开 */
  modalOpen: boolean;
  stage: 1 | 2 | 3;
  stageUnlocked: boolean;
  /** 识别中或合成运行中(P1-1 生成锁) */
  generating: boolean;
}

export function resolveShortcut(event: ShortcutKeyEvent, env: ShortcutEnv): ShortcutAction | null {
  if (env.inputFocused) return null;
  if (event.altKey) return null;
  if (env.modalOpen) {
    return event.key === 'Escape' ? 'close-overlay' : null;
  }
  if (event.key === '?') return 'help';
  if (event.key === '1' || event.key === '2' || event.key === '3') {
    if (!env.stageUnlocked || env.generating) return null;
    return ('stage-' + event.key) as ShortcutAction;
  }
  if (env.stage === 2 && !env.generating) {
    if (event.key === 'h' || event.key === 'H') return 'add-highlight';
    if (event.key === 'k' || event.key === 'K') return 'add-hook';
    if (event.key === 'Delete' || event.key === 'Backspace') return 'delete-point';
  }
  if ((event.ctrlKey || event.metaKey) && !event.shiftKey && (event.key === 'z' || event.key === 'Z')) {
    if (env.stage === 3 && !env.generating) return 'undo';
    return null;
  }
  if (event.key === ' ' && (env.stage === 2 || env.stage === 3) && !env.generating) {
    return 'toggle-play';
  }
  return null;
}
