/**
 * 原生对话框封装。
 * Electron 渲染进程不支持 window.confirm / window.alert（调用即抛异常），
 * 桌面模式统一走主进程原生模态框（desktop:dialog-* IPC）；
 * 浏览器 / iframe 预览没有主进程，降级回原生方法。
 */
import { desktop } from '../desktop/bridge';

export interface DialogOptions {
  message: string;
  /** 窗口标题，缺省「幕析」 */
  title?: string;
}

/** 确认框：返回是否点了「确定」 */
export async function confirmDialog(options: DialogOptions): Promise<boolean> {
  if (desktop) {
    try {
      return await desktop.showConfirm(options);
    } catch {
      // 主进程不可达时按取消处理，不阻断调用方
      return false;
    }
  }
  return window.confirm(options.message);
}

/** 提示框：await 到用户点掉「确定」再继续 */
export async function alertDialog(options: DialogOptions): Promise<void> {
  if (desktop) {
    try {
      await desktop.showAlert(options);
    } catch {
      // 忽略主进程异常，不阻断调用方
    }
    return;
  }
  window.alert(options.message);
}
