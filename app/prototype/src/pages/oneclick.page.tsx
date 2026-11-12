/**
 * 工作台:单页三段阶段(1 导入与规则 → 2 识别与打点 → 3 成片预览与导出),0 跨页跳转。
 * 品牌条(含设置入口与 legacy 折叠入口)由本页自带;左栏素材区 material-grid(Task 3)、
 * 中栏播放器时间轴 marker-timeline(内含点详情,Task 4)、右栏参数面板 param-panel
 * (内含实时预估条与 AI 识别配置模态,Task 5)、阶段 3 勾选网格 compose-grid 与
 * 常驻导出区 export-panel(内含草稿结构预览)+ 生成条 generate-bar(Task 6)。
 */
import { useState } from 'react';
import { SettingsDrawer } from '@components/settings-drawer';
import { OneclickTopbar } from '../components/oneclick/oneclick-topbar';
import { MaterialGrid } from '../components/oneclick/material-grid';
import { MarkerTimeline } from '../components/oneclick/marker-timeline';
import { ParamPanel } from '../components/oneclick/param-panel';
import { ComposeGrid } from '../components/oneclick/compose-grid';
import { ExportPanel } from '../components/oneclick/export-panel';
import { GenerateBar } from '../components/oneclick/generate-bar';
import { useOneclickStore } from '../stores/oneclick.store';

export default function OneclickPage() {
  const stage = useOneclickStore((s) => s.stage);
  const [settingsOpen, setSettingsOpen] = useState(false);

  return (
    <div className="min-h-screen w-full bg-surface-base text-text-primary">
      <OneclickTopbar onOpenSettings={() => setSettingsOpen(true)} />
      <main className="layout-safe px-base py-base">
        {stage === 1 ? <StageImport /> : null}
        {stage === 2 ? <StageMark /> : null}
        {stage === 3 ? <StageCompose /> : null}
      </main>
      {/* 设置抽屉(工作台模式):Key/素材目录/模板管理/片尾库,内容自包含直连桌面桥 */}
      <SettingsDrawer workbench isOpen={settingsOpen} onClose={() => setSettingsOpen(false)} />
    </div>
  );
}

/** 阶段 1 · 导入与规则:左栏素材区 + 右栏工程规则参数面板(含实时预估) */
function StageImport() {
  return (
    <div className="grid items-start gap-base lg:grid-cols-[minmax(0,2.2fr)_minmax(0,1fr)]">
      {/* 左栏 · 素材区:三通道导入 + 演示选剧 + 分集网格 + 增量分析 */}
      <MaterialGrid />
      {/* 右栏 · 工程规则 */}
      <ParamPanel />
    </div>
  );
}

/** 阶段 2 · 识别与打点:中栏播放器+时间轴+点详情(Task 4)+ 右栏参数与预估(Task 5) */
function StageMark() {
  return (
    <div className="grid items-start gap-base lg:grid-cols-[minmax(0,2.2fr)_minmax(0,1fr)]">
      <MarkerTimeline />
      <ParamPanel />
    </div>
  );
}

/** 阶段 3 · 成片预览与导出:勾选网格(Task 6)+ 常驻导出区与生成条 */
function StageCompose() {
  return (
    <div className="grid items-start gap-base lg:grid-cols-[minmax(0,2.2fr)_minmax(0,1fr)]">
      <ComposeGrid />
      <div className="flex flex-col gap-base">
        <ExportPanel />
        <GenerateBar />
      </div>
    </div>
  );
}
