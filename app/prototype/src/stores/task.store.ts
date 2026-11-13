/**
 * 任务中心（PRD F10）：所有长任务在同一份列表里可见、可取消。
 * 数据来自主进程 desktop:progress 事件；不伪造进度，事件没来就显示「排队中」。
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
  cancel: (id: string) => void;
  clearFinished: () => void;
}

let seq = 0;

export const useTaskStore = create<TaskState>((set) => ({
  tasks: [],
  start: (kind, label) => {
    seq += 1;
    const id = `${kind}-${Date.now()}-${seq}`;
    set((state) => ({
      tasks: [
        { id, kind, label, phase: 'queued', percent: 0, current: 0, total: 0, status: 'running' as TaskStatus, updatedAt: Date.now() },
        ...state.tasks,
      ].slice(0, 20),
    }));
    return id;
  },
  applyProgress: (payload) =>
    set((state) => {
      const kind: TaskKind = payload.task === 'analysis' ? 'analysis' : 'pipeline';
      const target = state.tasks.find((task) => task.kind === kind && task.status === 'running');
      if (!target) return state;
      const percent = Math.max(0, Math.min(100, Number(payload.percent) || 0));
      return {
        tasks: state.tasks.map((task) =>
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
        ),
      };
    }),
  finish: (kind, status, message) =>
    set((state) => ({
      tasks: state.tasks.map((task) =>
        task.kind === kind && task.status === 'running'
          ? { ...task, status, message, percent: status === 'done' ? 100 : task.percent, updatedAt: Date.now() }
          : task,
      ),
    })),
  cancel: (id) =>
    set((state) => ({
      tasks: state.tasks.map((task) => (task.id === id ? { ...task, status: 'cancelled', updatedAt: Date.now() } : task)),
    })),
  clearFinished: () =>
    set((state) => ({ tasks: state.tasks.filter((task) => task.status === 'running') })),
}));
