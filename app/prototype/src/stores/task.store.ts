/**
 * 任务中心（PRD F10）：所有长任务在同一份列表里可见、可取消、可重试。
 * 数据来自主进程 desktop:progress 事件；历史上限 20 条并持久化到 localStorage。
 * 不伪造进度：事件没来就显示「排队中」。
 */
import { create } from 'zustand';

export type TaskKind = 'analysis' | 'pipeline';
export type TaskStatus = 'running' | 'done' | 'failed' | 'cancelled';

export interface TaskItem {
  id: string;
  kind: TaskKind;
  label: string;
  phase: string;
  percent: number;
  current: number;
  total: number;
  status: TaskStatus;
  updatedAt: number;
  message?: string;
}

interface TaskState {
  tasks: TaskItem[];
  start: (kind: TaskKind, label: string) => string;
  applyProgress: (payload: { task?: string; phase?: string; percent?: number; current?: number; total?: number; pipelineTask?: string }) => void;
  finish: (kind: TaskKind, status: TaskStatus, message?: string) => void;
  /** 按任务 id 精确完成(批量工厂 W5.3: 同类多任务并行时不能只结束第一条) */
  finishById: (id: string, status: TaskStatus, message?: string) => void;
  cancel: (id: string) => void;
  remove: (id: string) => void;
  clearFinished: () => void;
}

const STORAGE_KEY = 'muxi.tasks.v1';
const MAX_TASKS = 20;
let seq = 0;

const readPersisted = (): TaskItem[] => {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is TaskItem => Boolean(item && typeof item.id === 'string'))
      .slice(0, MAX_TASKS)
      .map((item) =>
        // 上次退出时仍在运行的任务没有真实完成，标记为失败而不是假装完成
        item.status === 'running'
          ? { ...item, status: 'failed' as TaskStatus, message: '上次退出时中断', updatedAt: Date.now() }
          : item,
      );
  } catch {
    return [];
  }
};

const persist = (tasks: TaskItem[]) => {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(tasks.slice(0, MAX_TASKS)));
  } catch {
    // 本地存储不可用时不阻塞主流程
  }
};

const commit = (tasks: TaskItem[]) => {
  persist(tasks);
  return { tasks };
};

export const useTaskStore = create<TaskState>((set) => ({
  tasks: readPersisted(),
  start: (kind, label) => {
    seq += 1;
    const id = `${kind}-${Date.now()}-${seq}`;
    const task: TaskItem = {
      id,
      kind,
      label,
      phase: 'queued',
      percent: 0,
      current: 0,
      total: 0,
      status: 'running',
      updatedAt: Date.now(),
    };
    set((state) => commit([task, ...state.tasks].slice(0, MAX_TASKS)));
    return id;
  },
  applyProgress: (payload) =>
    set((state) => {
      // 'ai-analyze'(AI 分析)与 'analysis'(字幕/OCR 预处理)都归 analysis 类;
      // 只有产线事件 task='pipeline' 归 pipeline,避免分析进度挂到合成任务上
      const kind: TaskKind = payload.task === 'pipeline' ? 'pipeline' : 'analysis';
      const target = state.tasks.find((task) => task.kind === kind && task.status === 'running');
      if (!target) return state;
      const percent = Math.max(0, Math.min(100, Number(payload.percent) || 0));
      return commit(state.tasks.map((task) =>
        task.id === target.id
          ? {
              ...task,
              phase: payload.pipelineTask || payload.phase || task.phase,
              percent,
              current: Number(payload.current) || task.current,
              total: Number(payload.total) || task.total,
              updatedAt: Date.now(),
            }
          : task,
      ));
    }),
  finish: (kind, status, message) =>
    set((state) => commit(state.tasks.map((task) =>
      task.kind === kind && task.status === 'running'
        ? { ...task, status, message, percent: status === 'done' ? 100 : task.percent, updatedAt: Date.now() }
        : task,
    ))),
  finishById: (id, status, message) =>
    set((state) => commit(state.tasks.map((task) =>
      task.id === id && task.status === 'running'
        ? { ...task, status, message, percent: status === 'done' ? 100 : task.percent, updatedAt: Date.now() }
        : task,
    ))),
  cancel: (id) =>
    set((state) => commit(state.tasks.map((task) =>
      task.id === id ? { ...task, status: 'cancelled', updatedAt: Date.now() } : task,
    ))),
  remove: (id) =>
    set((state) => commit(state.tasks.filter((task) => task.id !== id))),
  clearFinished: () =>
    set((state) => commit(state.tasks.filter((task) => task.status === 'running'))),
}));
