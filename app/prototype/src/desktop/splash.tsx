/**
 * 启动欢迎页（Splash）：应用打开后先展示品牌与加载动画，同时预取环境体检，
 * 最短停留约 1.8 秒后交回 DesktopShell 进入开始页。
 *
 * 只做展示，不承载导航：环境异常也不在这里拦（开始页/设置页有完整体检入口）。
 */
import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { desktop, type DesktopEnvCheckReport } from './bridge';

/** 最短展示时长：品牌露出 + 环境预取的缓冲，过长会显得拖沓 */
const MIN_SHOW_MS = 1800;
/** 环境一句话文案的兜底等待：超过就显示"仍在后台进行"，不等体检跑完 */
const ENV_NOTE_TIMEOUT_MS = 20000;

/** 切片图标（与 components/brand-mark.tsx 同形，放大版） */
function SplashLogo() {
  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.82, y: 10 }}
      animate={{ opacity: 1, scale: 1, y: 0 }}
      transition={{ duration: 0.5, ease: 'easeOut' }}
      className="w-20 h-20 rounded-2xl bg-brand-primary text-text-inverse flex items-center justify-center shadow-lg"
    >
      <svg
        viewBox="0 0 24 24"
        width="44"
        height="44"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        {/* 一段素材被两道切点切成三节，中间节带播放标记 */}
        <rect x="3" y="6.5" width="18" height="11" rx="1.6" />
        <line x1="8.5" y1="6.5" x2="8.5" y2="17.5" />
        <line x1="15.5" y1="6.5" x2="15.5" y2="17.5" />
        <path d="M11 9.6 L13.6 12 L11 14.4 Z" fill="currentColor" stroke="none" />
      </svg>
    </motion.div>
  );
}

export function SplashScreen({ onDone }: { onDone: () => void }) {
  /** 环境体检一句话结论；拿不到就保持空，不阻塞进场 */
  const [envNote, setEnvNote] = useState('正在检查运行环境…');

  useEffect(() => {
    let alive = true;
    let done = false;
    const finish = () => {
      if (!alive || done) return;
      done = true;
      onDone();
    };

    // 环境体检与最短展示并行：体检完成更新一句话，计时到点就进场。
    // 体检自身有 15-40s 的探测超时；这里再加一层 20s 兜底，防止极端情况下文案一直停在"正在检查"。
    if (desktop?.envCheck) {
      const timeout = new Promise<null>((resolve) => window.setTimeout(() => resolve(null), ENV_NOTE_TIMEOUT_MS));
      Promise.race([desktop.envCheck(), timeout])
        .then((report: DesktopEnvCheckReport | null) => {
          if (!alive) return;
          if (!report) {
            setEnvNote('体检仍在后台进行，可先继续');
            return;
          }
          const blocking = report.blocking?.length ?? report.checks.filter((c) => c.status === 'fail').length;
          setEnvNote(blocking > 0 ? `环境就绪，${blocking} 项建议修复` : '环境就绪，可以出片');
        })
        .catch(() => {
          if (alive) setEnvNote('环境检查跳过（不影响使用）');
        });
    } else {
      setEnvNote('浏览器预览模式');
    }

    const timer = window.setTimeout(finish, MIN_SHOW_MS);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [onDone]);

  return (
    <motion.div
      key="splash"
      className="min-h-screen w-full bg-surface-base text-text-primary flex flex-col items-center justify-center gap-comfortable font-sans select-none"
      initial={{ opacity: 1 }}
      exit={{ opacity: 0, transition: { duration: 0.35, ease: 'easeOut' } }}
    >
      <SplashLogo />

      <motion.div
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.18, duration: 0.45, ease: 'easeOut' }}
        className="flex flex-col items-center gap-tight"
      >
        <div className="flex items-baseline gap-snug">
          <span className="text-title font-semibold tracking-[0.3em] text-text-primary">幕析</span>
          <span className="text-caption text-text-muted tracking-[0.24em]">MUXI · CUT STUDIO</span>
        </div>
        <p className="text-caption text-text-secondary">短剧切片工作台 · 本地离线运行</p>
      </motion.div>

      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ delay: 0.35, duration: 0.4 }}
        className="flex flex-col items-center gap-snug mt-comfortable"
      >
        {/* 细进度条：indeterminate 来回扫，不假装有真实百分比 */}
        <div className="w-56 h-[3px] rounded-full bg-surface-elevated overflow-hidden" aria-hidden="true">
          <motion.div
            className="h-full w-1/3 rounded-full bg-brand-primary"
            animate={{ x: ['-100%', '300%'] }}
            transition={{ repeat: Infinity, duration: 1.1, ease: 'easeInOut' }}
          />
        </div>
        <p className="text-micro text-text-muted" role="status">
          {envNote}
        </p>
      </motion.div>
    </motion.div>
  );
}
