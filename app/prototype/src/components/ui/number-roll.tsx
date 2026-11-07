/**
 * NumberRoll —— 数字变化时逐位淡入
 * 只让变化的数位播放，总时长 300ms，位序错开 24ms；减少动效时由全局降级为 120ms 淡入。
 */
import { useEffect, useRef, useState } from 'react';

interface NumberRollProps {
  value: number | string;
  className?: string;
}

export function NumberRoll({ value, className = '' }: NumberRollProps) {
  const text = String(value);
  const prev = useRef(text);
  const [changed, setChanged] = useState<Record<number, number>>({});

  useEffect(() => {
    if (prev.current === text) return;
    const before = prev.current;
    const next: Record<number, number> = {};
    for (let i = 0; i < text.length; i += 1) {
      if (text[i] !== before[i]) next[i] = Date.now();
    }
    setChanged(next);
    prev.current = text;
  }, [text]);

  return (
    <span className={`ui-roll ${className}`} aria-label={text}>
      {text.split('').map((char, index) => (
        <span
          key={`${index}-${changed[index] ?? 'static'}`}
          className={changed[index] ? 'ui-roll-digit' : undefined}
          style={changed[index] ? ({ '--roll-delay': `${index * 24}ms` } as React.CSSProperties) : undefined}
        >
          {char}
        </span>
      ))}
    </span>
  );
}
