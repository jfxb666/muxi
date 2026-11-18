import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { AppShell, WorkbenchTabs } from '../src/components/lumen/app-shell.tsx';
import { CloudStrip } from '../src/components/lumen/cloud-strip.tsx';
import { OutputBar } from '../src/components/lumen/output-bar.tsx';
import { Button, EmptyState, Field, Input, Overlay } from '../src/components/lumen/ui.tsx';

interface ThemeFile {
  meta: { themes: string[]; defaultTheme: string };
  shared: {
    fontFamily: Record<string, string[]>;
    spacing: Record<string, string>;
    borderRadius: Record<string, string>;
    boxShadow: Record<string, string>;
  };
  lumen: { colors: Record<string, unknown> };
  [key: string]: unknown;
}

const theme = JSON.parse(
  readFileSync(new URL('../src/data/theme.json', import.meta.url), 'utf8'),
) as ThemeFile;

test('Lumen is the only theme and uses the approved paper, ink, and seal scales', () => {
  assert.deepEqual(theme.meta, { themes: ['lumen'], defaultTheme: 'lumen' });
  assert.equal('control-room' in theme, false);
  assert.equal('classic-amber' in theme, false);
  assert.equal('deep-ocean' in theme, false);
  assert.deepEqual(theme.lumen.colors.paper, {
    DEFAULT: '#FFFDFA',
    soft: '#F7F3EE',
    muted: '#ECE5DE',
    border: '#D8CFC6',
  });
  assert.deepEqual(theme.lumen.colors.ink, {
    DEFAULT: '#1B1410',
    secondary: '#40362F',
    muted: '#73665D',
    faint: '#93867C',
  });
  assert.deepEqual(theme.lumen.colors.seal, {
    soft: '#FFE4E1',
    hover: '#FFC9C2',
    DEFAULT: '#D74745',
    active: '#C72D31',
    dark: '#A71922',
  });
});

test('Lumen includes readable semantic and monitor colors without gradient tokens', () => {
  assert.deepEqual(theme.lumen.colors, {
    paper: theme.lumen.colors.paper,
    ink: theme.lumen.colors.ink,
    seal: theme.lumen.colors.seal,
    success: '#006F3D',
    warning: '#A16100',
    danger: '#AF0027',
    info: '#0053A5',
    'success-soft': '#E4F3EA',
    'warning-soft': '#FBEFD8',
    'danger-soft': '#FBE4E9',
    'info-soft': '#E5EEF9',
    monitor: {
      DEFAULT: '#1B1511',
      raised: '#2A221C',
      text: '#F4EDE4',
    },
    'brand-primary': '#D74745',
    'brand-accent': '#D74745',
    'brand-primary-hover': '#C72D31',
    'surface-base': '#FFFDFA',
    'surface-raised': '#F7F3EE',
    'surface-elevated': '#ECE5DE',
    'surface-glass': '#F7F3EE',
    'text-primary': '#1B1410',
    'text-secondary': '#40362F',
    'text-muted': '#73665D',
    'text-inverse': '#FFFDFA',
    'border-subtle': '#ECE5DE',
    'border-strong': '#D8CFC6',
    'border-control': '#D8CFC6',
    'progress-track': '#ECE5DE',
    'status-success': '#006F3D',
    'status-warning': '#A16100',
    'status-error': '#AF0027',
    'error-solid': '#AF0027',
    'focus-ring': '#D74745',
    'type-hook': '#A71922',
  });
  assert.equal(JSON.stringify(theme).toLowerCase().includes('gradient'), false);
});

test('Lumen uses the approved title, UI, and data font stacks', () => {
  assert.deepEqual(theme.shared.fontFamily.title, [
    'Songti SC', 'STSong', 'Noto Serif SC', 'Source Han Serif SC', 'SimSun', 'Georgia', 'serif',
  ]);
  assert.deepEqual(theme.shared.fontFamily.sans, [
    'PingFang SC', 'Microsoft YaHei UI', 'Segoe UI', 'system-ui', 'sans-serif',
  ]);
  assert.deepEqual(theme.shared.fontFamily.mono, [
    'JetBrains Mono', 'SF Mono', 'Cascadia Code', 'Consolas', 'monospace',
  ]);
  assert.equal(theme.shared.spacing.base, '16px');
  assert.equal(theme.shared.borderRadius.sm, '6px');
  assert.equal(theme.shared.borderRadius.md, '10px');
  assert.equal(theme.shared.borderRadius.lg, '14px');
  assert.deepEqual(Object.keys(theme.shared.boxShadow), ['sm', 'md', 'lg']);
});

test('Lumen form, empty, and overlay primitives render accessible markup', () => {
  const form = renderToStaticMarkup(
    h(Field, { label: '工程名称', htmlFor: 'project-name', hint: '用于本地工程识别' },
      h(Input, { id: 'project-name', name: 'projectName' }),
    ),
  );
  assert.match(form, /<label[^>]*for="project-name"[^>]*>工程名称<\/label>/);
  assert.match(form, /<input[^>]*id="project-name"/);
  assert.match(form, /用于本地工程识别/);

  const button = renderToStaticMarkup(h(Button, { type: 'button' }, '保存'));
  assert.match(button, /type="button"/);
  assert.match(button, /min-h-11/);
  assert.match(button, />保存</);

  const empty = renderToStaticMarkup(h(EmptyState, { title: '暂无候选', description: '请先分析素材' }));
  assert.match(empty, /暂无候选/);
  assert.match(empty, /请先分析素材/);

  assert.equal(renderToStaticMarkup(h(Overlay, { open: false, label: '工程设置' }, '内容')), '');
  const overlay = renderToStaticMarkup(h(Overlay, { open: true, label: '工程设置' }, '内容'));
  assert.match(overlay, /role="dialog"/);
  assert.match(overlay, /aria-modal="true"/);
  assert.match(overlay, /aria-label="工程设置"/);
});

test('WorkbenchTabs exposes all three tabs without sequential locks', () => {
  const html = renderToStaticMarkup(h(WorkbenchTabs, { activeTab: 'compose', onChange: () => {} }));
  assert.equal((html.match(/role="tab"/g) ?? []).length, 3);
  assert.match(html, /候选素材/);
  assert.match(html, /组合编排/);
  assert.match(html, /交付导出/);
  assert.equal((html.match(/aria-selected="true"/g) ?? []).length, 1);
  assert.doesNotMatch(html, /disabled/);
});

test('OutputBar communicates thresholds and owns the delivery CTA', () => {
  const needMore = renderToStaticMarkup(h(OutputBar, {
    summary: { count: 1, durationSec: 10, averageScore: 80, status: 'need-more', remaining: 7 },
    onDeliver: () => {},
  }));
  assert.match(needMore, /再选 7 条/);
  assert.match(needMore, /去交付/);
  assert.match(needMore, /disabled=""/);

  const ready = renderToStaticMarkup(h(OutputBar, {
    summary: { count: 8, durationSec: 80, averageScore: 80, status: 'ready', remaining: 0 },
    onDeliver: () => {},
  }));
  assert.match(ready, /已达标/);
  assert.match(ready, /80\.0/);
  assert.doesNotMatch(ready, /disabled=""/);
});

test('AppShell scopes selection furniture and main scrolling to the selection section', () => {
  const outputBar = h(OutputBar, {
    summary: { count: 8, durationSec: 80, averageScore: 80, status: 'ready', remaining: 0 },
    onDeliver: () => {},
  });
  const selection = renderToStaticMarkup(h(AppShell, {
    activeSection: 'selection',
    projectName: '真实工程',
    cloudStrip: h(CloudStrip, { status: 'ready', label: '云端已连接' }),
    workbenchTabs: h(WorkbenchTabs, { activeTab: 'candidates', onChange: () => {} }),
    outputBar,
  }, h('p', null, '工作台内容')));

  assert.match(selection, /class="lumen-topbar/);
  assert.match(selection, /class="lumen-cloud-strip/);
  assert.match(selection, /class="lumen-workbench-tabs/);
  assert.match(selection, /class="lumen-main/);
  assert.match(selection, /真实工程/);
  assert.match(selection, /云端已连接/);
  assert.match(selection, /aria-current="page"/);
  assert.equal((selection.match(/去交付/g) ?? []).length, 1);

  const library = renderToStaticMarkup(h(AppShell, {
    activeSection: 'library',
    cloudStrip: h(CloudStrip, { status: 'ready', label: '云端已连接' }),
    workbenchTabs: h(WorkbenchTabs, { activeTab: 'candidates', onChange: () => {} }),
    outputBar,
  }, h('p', null, '素材库内容')));
  assert.doesNotMatch(library, /lumen-cloud-strip/);
  assert.doesNotMatch(library, /lumen-workbench-tabs/);
  assert.doesNotMatch(library, /去交付/);
  assert.match(library, /素材库内容/);
});
