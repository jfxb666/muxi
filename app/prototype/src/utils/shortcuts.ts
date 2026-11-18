/**
 * 全局快捷键解析器(Task 8 / v5 创新 1):纯函数,页面层注册,组件层只认动作。
 * 互斥次序固定:输入聚焦只放行 Esc 关闭(其余吞掉,P2-2)→ 模态开启只认 Esc 与 ? → 阶段/生成锁。
 */
export type ShortcutAction =
  | 'stage-1'
  | 'stage-2'
  | 'stage-3'
  | 'stage-4'
  | 'stage-5'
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
  stage: 1 | 2 | 3 | 4 | 5;
  stageUnlocked: boolean;
  /** 识别中或合成运行中(P1-1 生成锁) */
  generating: boolean;
}

export function resolveShortcut(event: ShortcutKeyEvent, env: ShortcutEnv): ShortcutAction | null {
  if (env.inputFocused) {
    // M3:输入框聚焦只放行 Esc 关闭弹层(与帮助文案一致),其余快捷键仍被输入框吞掉
    if (event.key === 'Escape' && !event.altKey && env.modalOpen) return 'close-overlay';
    return null;
  }
  if (event.altKey) return null;
  if (env.modalOpen) {
    if (event.key === 'Escape') return 'close-overlay';
    // M4:? 的语义是打开/关闭本帮助,开→关的 toggle 由页面层完成
    if (event.key === '?') return 'help';
    return null;
  }
  if (event.key === '?') return 'help';
  if (event.key === '1' || event.key === '2' || event.key === '3' || event.key === '4' || event.key === '5') {
    if (!env.stageUnlocked || env.generating) return null;
    return ('stage-' + event.key) as ShortcutAction;
  }
  // v5:打点快捷键属于步骤 3(高光预览)
  if (env.stage === 3 && !env.generating) {
    if (event.key === 'h' || event.key === 'H') return 'add-highlight';
    if (event.key === 'k' || event.key === 'K') return 'add-hook';
    if (event.key === 'Delete' || event.key === 'Backspace') return 'delete-point';
  }
  if ((event.ctrlKey || event.metaKey) && !event.shiftKey && (event.key === 'z' || event.key === 'Z')) {
    // v5:③撤销打点改动,④/⑤撤销组合操作(页面层按 stage 分流 undoPointEdit/undoCompose)
    if ((env.stage === 3 || env.stage === 4 || env.stage === 5) && !env.generating) return 'undo';
    return null;
  }
  if (event.key === ' ' && (env.stage === 3 || env.stage === 4) && !env.generating) {
    return 'toggle-play';
  }
  return null;
}
