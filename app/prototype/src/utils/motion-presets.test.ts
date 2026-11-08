/**
 * W1 动效预设规格测试:锁住任务书里的数字,防止后续无意识改掉。
 * 运行:pnpm --filter prototype test
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { TargetAndTransition } from 'framer-motion';
import {
  pageVariants,
  pageVariantsReduced,
  listStagger,
  progressSpring,
  progressTweenReduced,
  popOverlay,
  popOverlayReduced,
} from '../components/ui/motion.ts';

/** Variants 的值是 TargetAndTransition | TargetResolver 联合,测试只喂对象字面量 */
const asTarget = (variant: unknown): TargetAndTransition => variant as TargetAndTransition;

test('pageVariants: opacity 0→1 + y 4→0,出场 120ms / 入场 200ms easeOut', () => {
  assert.deepEqual(pageVariants.hidden, { opacity: 0, y: 4, transition: { duration: 0.12, ease: 'easeIn' } });
  assert.deepEqual(pageVariants.visible, { opacity: 1, y: 0, transition: { duration: 0.2, ease: 'easeOut' } });
});

test('pageVariantsReduced: 只剩 opacity(≤150ms)', () => {
  const hidden = asTarget(pageVariantsReduced.hidden);
  const visible = asTarget(pageVariantsReduced.visible);
  assert.deepEqual(Object.keys(hidden), ['opacity', 'transition']);
  assert.deepEqual(Object.keys(visible), ['opacity', 'transition']);
  assert.equal(visible.transition?.duration, 0.15);
});

test('listStagger: staggerChildren 0.03', () => {
  const visible = asTarget(listStagger.visible);
  assert.equal(visible.transition?.staggerChildren, 0.03);
});

test('progressSpring: spring stiffness 120 / damping 20;降级 150ms 线性', () => {
  assert.equal(progressSpring.type, 'spring');
  assert.equal(progressSpring.stiffness, 120);
  assert.equal(progressSpring.damping, 20);
  assert.equal(progressTweenReduced.duration, 0.15);
  assert.equal(progressTweenReduced.ease, 'linear');
});

test('popOverlay: scale 0.96→1 + opacity,160ms easeOut;降级只留 opacity', () => {
  assert.deepEqual(popOverlay.hidden, { opacity: 0, scale: 0.96, transition: { duration: 0.12, ease: 'easeIn' } });
  assert.deepEqual(popOverlay.visible, { opacity: 1, scale: 1, transition: { duration: 0.16, ease: 'easeOut' } });
  assert.deepEqual(Object.keys(asTarget(popOverlayReduced.hidden)), ['opacity', 'transition']);
  assert.deepEqual(Object.keys(asTarget(popOverlayReduced.visible)), ['opacity', 'transition']);
});
