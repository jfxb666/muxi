import React, { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';

/**
 * 监听用户是否开启“减弱动态效果”设置
 * @returns {boolean} 是否减弱动效
 */
export function usePrefersReducedMotion(): boolean {
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(false);

  useEffect(() => {
    const mediaQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    setPrefersReducedMotion(mediaQuery.matches);

    const handler = (event: MediaQueryListEvent) => {
      setPrefersReducedMotion(event.matches);
    };

    mediaQuery.addEventListener('change', handler);
    return () => mediaQuery.removeEventListener('change', handler);
  }, []);

  return prefersReducedMotion;
}

interface AnimatedNumberProps {
  value: number;
  duration?: number;
  decimals?: number;
  className?: string;
}

/**
 * 数值滚动动画组件
 * 使用 requestAnimationFrame 进行插值动画，支持减弱动效模式
 */
export function AnimatedNumber({
  value,
  duration = 300,
  decimals = 0,
  className = '',
}: AnimatedNumberProps) {
  const [displayValue, setDisplayValue] = useState(value);
  const previousValueRef = useRef(value);
  const rafIdRef = useRef<number | null>(null);
  const prefersReduced = usePrefersReducedMotion();

  useEffect(() => {
    if (prefersReduced) {
      setDisplayValue(value);
      previousValueRef.current = value;
      return;
    }

    const startValue = previousValueRef.current;
    const endValue = value;
    const startTime = performance.now();

    const animate = (currentTime: number) => {
      const elapsed = currentTime - startTime;
      const progress = Math.min(elapsed / duration, 1);

      // easeOutCubic 缓动函数
      const easeProgress = 1 - Math.pow(1 - progress, 3);
      const current = startValue + (endValue - startValue) * easeProgress;

      setDisplayValue(current);

      if (progress < 1) {
        rafIdRef.current = requestAnimationFrame(animate);
      } else {
        previousValueRef.current = endValue;
      }
    };

    rafIdRef.current = requestAnimationFrame(animate);

    return () => {
      if (rafIdRef.current) cancelAnimationFrame(rafIdRef.current);
    };
  }, [value, duration, prefersReduced]);

  const formattedValue = displayValue.toFixed(decimals);
  const integerPart = formattedValue.split('.')[0];
  const minWidthCh = Math.max(1, integerPart.length);

  return (
    <span
      className={`u-num inline-block text-right ${className}`}
      style={{ minWidth: `${minWidthCh}ch` }}
    >
      {formattedValue}
    </span>
  );
}

interface RingProgressProps {
  percent: number;
  size?: number;
  strokeWidth?: number;
  className?: string;
}

/**
 * 圆环进度条组件
 * 使用 SVG 实现，带有丝滑的描边动画
 */
export function RingProgress({
  percent,
  size = 24,
  strokeWidth = 2,
  className = '',
}: RingProgressProps) {
  const clampedPercent = Math.min(Math.max(percent, 0), 100);
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference * (1 - clampedPercent / 100);

  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${size} ${size}`}
      className={className}
    >
      {/* 轨道圆 */}
      <circle
        cx={size / 2}
        cy={size / 2}
        r={radius}
        fill="none"
        stroke="hsl(var(--color-border-strong))"
        strokeWidth={strokeWidth}
      />
      {/* 进度圆 */}
      <circle
        cx={size / 2}
        cy={size / 2}
        r={radius}
        fill="none"
        stroke="hsl(var(--color-brand-primary))"
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeDasharray={circumference}
        strokeDashoffset={offset}
        style={{
          transform: 'rotate(-90deg)',
          transformOrigin: '50% 50%',
          transition: 'stroke-dashoffset var(--dur-roll, 300ms) var(--ease-out-soft, cubic-bezier(0.16, 1, 0.3, 1))',
        }}
      />
    </svg>
  );
}

interface ToastProps {
  message: string;
  onDismiss: () => void;
  duration?: number;
}

/**
 * 全局轻提示组件
 * 悬浮在底部中央，自动消失
 */
export function Toast({ message, onDismiss, duration = 3000 }: ToastProps) {
  useEffect(() => {
    if (!message) return;

    const timer = setTimeout(() => {
      onDismiss();
    }, duration);

    return () => clearTimeout(timer);
  }, [message, duration, onDismiss]);

  if (!message) return null;

  return (
    <div
      className="fixed bottom-6 left-1/2 z-50 u-toast-in"
      style={{ transform: 'translateX(-50%)' }}
    >
      <div className="flex items-center gap-snug bg-surface-elevated text-text-primary border border-border-subtle rounded-lg px-base py-tight shadow-xl text-caption">
        <span className="whitespace-nowrap">{message}</span>
        <button
          onClick={onDismiss}
          className="p-1 -mr-1 rounded-md transition-colors hover:bg-surface-raised"
          aria-label="关闭"
        >
          <X className="w-4 h-4 text-text-muted hover:text-text-primary" />
        </button>
      </div>
    </div>
  );
}
