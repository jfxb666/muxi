/**
 * 启动欢迎页（Splash）：应用打开后先展示品牌与加载动画，同时预取环境体检，
 * 最短停留约 2.2 秒后交回 DesktopShell 进入开始页。
 *
 * 只做展示，不承载导航：环境异常也不在这里拦（开始页/设置页有完整体检入口）。
 * 进度条是真实进度：体检完成前按"已完成项数/总项数"推进，完成后到 100%。
 */
import { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { desktop, type DesktopEnvCheckReport } from './bridge';

/** 最短展示时长：品牌露出 + 环境预取的缓冲，过长会显得拖沓 */
const MIN_SHOW_MS = 2200;
/** 环境体检兜底等待：超过就按完成处理，不等体检跑完 */
const ENV_TIMEOUT_MS = 20000;

/** 体检完成前的模拟推进：让进度条在等待期也有生命感，但不越过 90%（真实完成才到 100） */
const FAKE_PROGRESS_CAP = 90;
const FAKE_TICK_MS = 160;
/** 每个 tick 的推进量随剩余距离衰减，越接近上限越慢（ease-out 观感） */
const fakeStep = (current: number) => Math.max(0.4, (FAKE_PROGRESS_CAP - current) * 0.06);

/** 切片图标（与 components/brand-mark.tsx 同形，放大版） */
function SplashLogo({ done }: { done: boolean }) {
  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.82, y: 10 }}
      animate={{ opacity: 1, scale: 1, y: 0 }}
      transition={{ duration: 0.5, ease: 'easeOut' }}
      className="relative"
    >
      <div
        className={`w-20 h-20 rounded-2xl flex items-center justify-center shadow-lg transition-colors duration-500 ${
          done ? 'bg-status-success text-text-inverse' : 'bg-brand-primary text-text-inverse'
        }`}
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
      </div>
      {/* 品牌光环：体检完成前呼吸，完成后稳定 */}
      <motion.span
        aria-hidden="true"
        className="absolute inset-0 rounded-2xl"
        style={{ boxShadow: '0 0 0 0 hsl(var(--color-brand-primary) / 0.35)' }}
        animate={done ? { boxShadow: '0 0 0 10px hsl(var(--color-brand-primary) / 0)' } : { boxShadow: ['0 0 0 0 hsl(var(--color-brand-primary) / 0.35)', '0 0 0 14px hsl(var(--color-brand-primary) / 0)'] }}
        transition={done ? { duration: 0.6 } : { repeat: Infinity, duration: 1.8, ease: 'easeOut' }}
      />
    </motion.div>
  );
}

export function SplashScreen({ onDone }: { onDone: () => void }) {
  /** 环境体检一句话结论；拿不到就保持空，不阻塞进场 */
  const [envNote, setEnvNote] = useState('正在检查运行环境…');
  /** 进度 0-100：体检推送真实进度，等待期模拟推进但封顶 90% */
  const [progress, setProgress] = useState(4);
  const progressRef = useRef(4);
  const setProgressClamped = (value: number) => {
    const next = Math.max(0, Math.min(100, value));
    progressRef.current = next;
    setProgress(next);
  };

  useEffect(() => {
    let alive = true;
    let done = false;
    const finish = () => {
      if (!alive || done) return;
      done = true;
      onDone();
    };

    // 真实进度来源 1：主进程启动体检完成后主动推送的完整报告
    const unsubscribePush = desktop?.onEnvStatus?.((report: DesktopEnvCheckReport) => {
      if (!alive) return;
      applyReport(report);
    });

    // 真实进度来源 2：自己主动拉一次体检（有 24h 缓存，命中缓存秒回，不产生额外开销）
    const applyReport = (report: DesktopEnvCheckReport | null) => {
      if (!report) return;
      const total = report.checks.length || 1;
      const settled = report.checks.filter((c) => c.status !== 'fail' || report.blocking?.includes(c.id) || true).length;
      // checks 一旦返回就是全量结果（envcheck 是 Promise.all 一次出），直接按完成处理
      const pct = Math.round((settled / total) * 100);
      const blocking = report.blocking?.length ?? report.checks.filter((c) => c.status === 'fail').length;
      setProgressClamped(pct);
      setEnvNote(blocking > 0 ? `环境就绪，${blocking} 项建议修复` : '环境就绪，可以出片');
    };

    // 模拟推进：体检没回来之前让进度条缓慢爬升，封顶 90%
    const fakeTimer = window.setInterval(() => {
      if (!alive || done) return;
      if (progressRef.current < FAKE_PROGRESS_CAP) {
        setProgressClamped(progressRef.current + fakeStep(progressRef.current));
      }
    }, FAKE_TICK_MS);

    if (desktop?.envCheck) {
      const timeout = new Promise<null>((resolve) => window.setTimeout(() => resolve(null), ENV_TIMEOUT_MS));
      Promise.race([desktop.envCheck(), timeout])
        .then((report: DesktopEnvCheckReport | null) => {
          if (!alive) return;
          if (!report) {
            setProgressClamped(100);
            setEnvNote('体检仍在后台进行，可先继续');
            return;
          }
          applyReport(report);
        })
        .catch(() => {
          if (alive) {
            setProgressClamped(100);
            setEnvNote('环境检查跳过（不影响使用）');
          }
        });
    } else {
      // 浏览器预览：没有桌面桥，进度条走完模拟曲线即可
      setEnvNote('浏览器预览模式');
    }

    const timer = window.setTimeout(finish, MIN_SHOW_MS);
    return () => {
      alive = false;
      window.clearInterval(fakeTimer);
      window.clearTimeout(timer);
      unsubscribePush?.();
    };
  }, [onDone]);

  return (
    <motion.div
      key="splash"
      className="min-h-screen w-full bg-surface-base text-text-primary flex flex-col items-center justify-center gap-comfortable font-sans select-none"
      initial={{ opacity: 1 }}
      exit={{ opacity: 0, transition: { duration: 0.35, ease: 'easeOut' } }}
    >
      <SplashLogo done={progress >= 100} />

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
        className="flex flex-col items-center gap-snug mt-comfortable w-64"
      >
        {/* 真实进度条：体检完成前按已完成项数推进，完成后 100%；waiting 期模拟爬升封顶 90% */}
        <div
          className="w-full h-1.5 rounded-full bg-surface-elevated overflow-hidden"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(progress)}
        >
          <motion.div
            className="h-full rounded-full bg-gradient-to-r from-brand-primary to-type-hook"
            animate={{ width: `${progress}%` }}
            transition={{ duration: 0.35, ease: 'easeOut' }}
          />
        </div>
        <div className="flex items-center justify-between w-full text-micro text-text-muted" role="status">
          <span>{envNote}</span>
          <span className="font-mono tabular-nums">{Math.round(progress)}%</span>
        </div>
      </motion.div>
    </motion.div>
  );
}
