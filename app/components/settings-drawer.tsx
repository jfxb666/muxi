import React, { useState } from 'react';
import { Dialog } from 'radix-ui';
import {
  X,
  CheckCircle2,
  AlertCircle,
  RefreshCw,
  Plus,
  Trash2,
  Cpu,
  Wrench,
  Sliders,
  KeyRound,
  FolderOpen,
  Film,
  Library,
  Palette,
  Settings2,
} from 'lucide-react';
import { useSettingsStore, type ThemeName } from '../prototype/src/stores/settings.store';
import { desktop, type DesktopTemplateFile, type UpdateState } from '../prototype/src/desktop/bridge';
import { confirmDialog } from '../prototype/src/core/native-dialog';
import { EndingLibraryPanel } from '../prototype/src/components/oneclick/ending-library-panel';
import { ParamPanel } from '../prototype/src/components/oneclick/param-panel';

interface SettingsDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  /** 以下 props 仅 legacy 三 tab 使用;工作台模式可不传,解构默认值保持 legacy 渲染不变 */
  materialPath?: string;
  draftPath?: string;
  jianyingVersion?: string;
  logRetentionDays?: number;
  aiTestStatus?: 'idle' | 'testing' | 'success' | 'fail';
  aiTestMessage?: string;
  aiModelListOpen?: boolean;
  rolePickModel?: string;
  roleCopyModel?: string;
  roleSubtitleModel?: string;
  onTestConnection?: (fail?: boolean) => void;
  onFetchModels?: () => void;
  onSetRoleModel?: (role: 'pick' | 'copy' | 'sub', model: string) => void;
  /** 工作台模式:标签页换成 Key/素材目录/模板管理/片尾库,内容自包含直连桌面桥;默认 false 保持原行为 */
  workbench?: boolean;
}

export function SettingsDrawer({
  isOpen,
  onClose,
  materialPath = '',
  draftPath = '',
  jianyingVersion = '',
  logRetentionDays = 0,
  aiTestStatus = 'idle',
  aiTestMessage = '',
  aiModelListOpen = false,
  rolePickModel = '',
  roleCopyModel = '',
  roleSubtitleModel = '',
  onTestConnection = () => {},
  onFetchModels = () => {},
  onSetRoleModel = () => {},
  workbench = false,
}: SettingsDrawerProps) {
  const [activeTab, setActiveTab] = useState<'appearance' | 'params' | 'key' | 'dir' | 'template' | 'ending' | 'update' | 'base' | 'models' | 'roles'>(workbench ? 'appearance' : 'base');
  const [localNotice, setLocalNotice] = useState('');
  const [modelConfigs, setModelConfigs] = useState<
    { id: string; name: string; tag: string; state: 'ok' | 'idle'; statusText: string }[]
  >([
    { id: 'gpt-4o', name: 'GPT-4o', tag: 'OpenAI 兼容', state: 'idle', statusText: '未接：AI 模型功能未实现（产线为纯本地）' },
    { id: 'qwen-vl', name: 'Qwen-VL', tag: 'Ollama', state: 'idle', statusText: '未接：AI 模型功能未实现（产线为纯本地）' },
  ]);

  const handleBrowse = (label: string, current: string) =>
    setLocalNotice(`未接：此处目录选择未实现（请在「设置」页选择）——${label} 当前为 ${current}`);

  return (
    <Dialog.Root
      open={isOpen}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="u-overlay-in fixed inset-0 z-50 bg-surface-base/60 backdrop-blur-sm" />
        {/* Content 即抽屉本体：焦点圈定、Esc、遮罩点击关闭全部由 Radix 承担 */}
        <Dialog.Content
          aria-describedby={undefined}
          className="ui-dlg-panel u-modal-in fixed left-1/2 top-1/2 z-50 h-[min(88vh,760px)] w-[min(94vw,880px)] -translate-x-1/2 -translate-y-1/2 rounded-xl border border-border-subtle bg-surface-raised shadow-[var(--shadow-overlay)] flex flex-col overflow-hidden"
        >
          {/* Header */}
          <div className="shrink-0 flex items-center justify-between px-base py-tight border-b border-border-subtle bg-surface-base">
            <div className="flex items-center gap-tight">
              <Dialog.Title asChild>
                <span className="font-semibold text-body-lg text-text-primary">设置</span>
              </Dialog.Title>
              <span className="text-caption text-text-muted">桌面端偏好与模型桥接</span>
              <button
                type="button"
                onClick={() =>
                  void (async () => {
                    const result = await desktop?.diagnosticsExport?.();
                    setLocalNotice(result?.ok ? `诊断包已导出：${result.path}` : `导出失败：${result?.error || '桌面端不可用'}`);
                  })()
                }
                className="ml-snug rounded-sm border border-border-subtle px-snug py-micro text-micro text-text-muted transition-colors hover:border-brand-primary hover:text-brand-primary"
              >
                导出诊断包
              </button>
            </div>
            <Dialog.Close
              asChild
              className="w-7 h-7 rounded-sm flex items-center justify-center text-text-muted hover:text-text-primary hover:bg-surface-elevated transition-colors"
            >
              <button type="button" title="关闭设置" aria-label="关闭设置">
                <X className="w-4 h-4" />
              </button>
            </Dialog.Close>
          </div>

          {/* Sub-navigation tabs */}
          {workbench ? (
            <div className="flex border-b border-border-subtle bg-surface-base/50 px-base pt-micro gap-base">
              <button
                type="button"
                onClick={() => setActiveTab('appearance')}
                className={`pb-snug text-caption font-medium border-b-2 transition-colors flex items-center gap-micro ${
                  activeTab === 'appearance'
                    ? 'border-brand-primary text-brand-primary font-semibold'
                    : 'border-transparent text-text-muted hover:text-text-secondary'
                }`}
              >
                <Palette className="w-3.5 h-3.5" />
                0. 外观
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('params')}
                className={`pb-snug text-caption font-medium border-b-2 transition-colors flex items-center gap-micro ${
                  activeTab === 'params'
                    ? 'border-brand-primary text-brand-primary font-semibold'
                    : 'border-transparent text-text-muted hover:text-text-secondary'
                }`}
              >
                <Settings2 className="w-3.5 h-3.5" />
                1. 参数中心
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('key')}
                className={`pb-snug text-caption font-medium border-b-2 transition-colors flex items-center gap-micro ${
                  activeTab === 'key'
                    ? 'border-brand-primary text-brand-primary font-semibold'
                    : 'border-transparent text-text-muted hover:text-text-secondary'
                }`}
              >
                <KeyRound className="w-3.5 h-3.5" />
                1. AI 供应商
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('dir')}
                className={`pb-snug text-caption font-medium border-b-2 transition-colors flex items-center gap-micro ${
                  activeTab === 'dir'
                    ? 'border-brand-primary text-brand-primary font-semibold'
                    : 'border-transparent text-text-muted hover:text-text-secondary'
                }`}
              >
                <FolderOpen className="w-3.5 h-3.5" />
                2. 素材目录
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('template')}
                className={`pb-snug text-caption font-medium border-b-2 transition-colors flex items-center gap-micro ${
                  activeTab === 'template'
                    ? 'border-brand-primary text-brand-primary font-semibold'
                    : 'border-transparent text-text-muted hover:text-text-secondary'
                }`}
              >
                <Film className="w-3.5 h-3.5" />
                3. 模板管理
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('ending')}
                className={`pb-snug text-caption font-medium border-b-2 transition-colors flex items-center gap-micro ${
                  activeTab === 'ending'
                    ? 'border-brand-primary text-brand-primary font-semibold'
                    : 'border-transparent text-text-muted hover:text-text-secondary'
                }`}
              >
                <Library className="w-3.5 h-3.5" />
                4. 片尾库
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('update')}
                className={`pb-snug text-caption font-medium border-b-2 transition-colors flex items-center gap-micro ${
                  activeTab === 'update'
                    ? 'border-brand-primary text-brand-primary font-semibold'
                    : 'border-transparent text-text-muted hover:text-text-secondary'
                }`}
              >
                <RefreshCw className="w-3.5 h-3.5" />
                5. 软件更新
              </button>
            </div>
          ) : (
            <div className="flex border-b border-border-subtle bg-surface-base/50 px-base pt-micro gap-base">
            <button
              type="button"
              onClick={() => setActiveTab('base')}
              className={`pb-snug text-caption font-medium border-b-2 transition-colors flex items-center gap-micro ${
                activeTab === 'base'
                  ? 'border-brand-primary text-brand-primary font-semibold'
                  : 'border-transparent text-text-muted hover:text-text-secondary'
              }`}
            >
              <Wrench className="w-3.5 h-3.5" />
              1. 基础环境
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('models')}
              className={`pb-snug text-caption font-medium border-b-2 transition-colors flex items-center gap-micro ${
                activeTab === 'models'
                  ? 'border-brand-primary text-brand-primary font-semibold'
                  : 'border-transparent text-text-muted hover:text-text-secondary'
              }`}
            >
              <Cpu className="w-3.5 h-3.5" />
              2. AI 模型配置
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('roles')}
              className={`pb-snug text-caption font-medium border-b-2 transition-colors flex items-center gap-micro ${
                activeTab === 'roles'
                  ? 'border-brand-primary text-brand-primary font-semibold'
                  : 'border-transparent text-text-muted hover:text-text-secondary'
              }`}
            >
              <Sliders className="w-3.5 h-3.5" />
              3. 角色绑定
            </button>
            </div>
          )}

          {/* Content body */}
          <div className="flex-1 min-h-0 overflow-y-auto p-base space-y-comfortable text-body">
            {workbench && activeTab === 'appearance' && <AppearancePanel />}
            {workbench && activeTab === 'params' && <ParamPanel />}
            {workbench && activeTab === 'key' && <WorkbenchKeyPanel />}
            {workbench && activeTab === 'dir' && <WorkbenchDirPanel />}
            {workbench && activeTab === 'template' && <WorkbenchTemplatePanel />}
            {workbench && activeTab === 'ending' && <EndingLibraryPanel />}
            {workbench && activeTab === 'update' && <WorkbenchUpdatePanel />}
            {!workbench && (
            <>
            {/* Partition 1: Base */}
            {activeTab === 'base' && (
              <div className="space-y-base">
                <div>
                  <label className="block text-caption text-text-secondary mb-micro">素材根目录</label>
                  <div className="flex gap-tight">
                    <input
                      type="text"
                      readOnly
                      value={materialPath}
                      className="flex-1 bg-surface-base border border-border-subtle rounded-sm px-snug py-micro text-caption font-mono text-text-primary focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => handleBrowse('素材根目录', materialPath)}
                      className="px-snug py-micro bg-surface-elevated hover:bg-border-subtle text-text-primary rounded-sm text-caption border border-border-subtle transition-colors active:scale-[0.98]"
                    >
                      浏览...
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-caption text-text-secondary mb-micro">草稿根目录</label>
                  <div className="flex gap-tight">
                    <input
                      type="text"
                      readOnly
                      value={draftPath}
                      className="flex-1 bg-surface-base border border-border-subtle rounded-sm px-snug py-micro text-caption font-mono text-text-primary focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => handleBrowse('草稿根目录', draftPath)}
                      className="px-snug py-micro bg-surface-elevated hover:bg-border-subtle text-text-primary rounded-sm text-caption border border-border-subtle transition-colors active:scale-[0.98]"
                    >
                      浏览...
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-base">
                  <div>
                    <label className="block text-caption text-text-secondary mb-micro">剪映版本适配</label>
                    <select
                      defaultValue="pro"
                      className="w-full bg-surface-base border border-border-subtle rounded-sm px-snug py-micro text-caption text-text-primary focus:outline-none"
                    >
                      <option value="pro">专业版 (国内版 6.2+)</option>
                      <option value="capcut">CapCut 国际版 (4.0+)</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-caption text-text-secondary mb-micro">日志保留天数</label>
                    <input
                      type="number"
                      defaultValue={logRetentionDays}
                      className="w-full bg-surface-base border border-border-subtle rounded-sm px-snug py-micro text-caption text-text-primary focus:outline-none"
                    />
                  </div>
                </div>

                <div className="p-snug bg-surface-base rounded-md border border-border-subtle text-caption text-text-muted">
                  提示：本地素材文件夹将以只读流读取，切片与转码副本统一存放于独立子目录，确保原片不受改动。
                </div>

                {localNotice && (
                  <div className="p-snug rounded-md border border-status-success/30 bg-status-success/10 text-caption text-status-success flex items-center gap-tight animate-in fade-in duration-150">
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                    <span className="font-mono leading-relaxed break-all">{localNotice}</span>
                  </div>
                )}
              </div>
            )}

            {/* Partition 2: AI Models */}
            {activeTab === 'models' && (
              <div className="space-y-base">
                {modelConfigs.length === 0 && (
                  <div className="p-snug bg-surface-base border border-dashed border-border-strong rounded-md text-caption text-text-muted text-center">
                    暂无模型配置，请点击下方按钮新增
                  </div>
                )}

                {modelConfigs.map((cfg, i) => (
                  <div
                    key={cfg.id}
                    className="p-snug bg-surface-base border border-border-subtle rounded-md flex items-center justify-between"
                  >
                    <div>
                      <div className="flex items-center gap-tight">
                        <span className="font-semibold text-caption text-text-primary">{cfg.name}</span>
                        <span className="text-micro px-micro py-micro bg-surface-elevated rounded text-text-secondary font-mono">
                          {cfg.tag}
                        </span>
                        {i === 0 && (
                          <span className="text-micro px-micro py-micro bg-brand-primary/20 text-brand-primary font-semibold rounded">
                            默认
                          </span>
                        )}
                      </div>
                      <div className="text-micro text-text-muted mt-micro flex items-center gap-tight">
                        <span
                          className={`w-2 h-2 rounded-full inline-block ${
                            cfg.state === 'ok' ? 'bg-status-success' : 'bg-border-strong'
                          }`}
                        ></span>
                        <span>{cfg.statusText}</span>
                      </div>
                    </div>
                    <div className="flex items-center gap-micro">
                      <button
                        type="button"
                        onClick={() => setLocalNotice('未接：AI 模型功能未实现（产线为纯本地，无参数面板）')}
                        className="text-caption text-text-secondary hover:text-text-primary px-micro transition-colors"
                      >
                        编辑
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setModelConfigs((prev) => prev.filter((c) => c.id !== cfg.id));
                          setLocalNotice(`已移除模型配置「${cfg.name}」`);
                        }}
                        className="text-caption text-status-error/80 hover:text-status-error px-micro transition-colors"
                      >
                        删除
                      </button>
                    </div>
                  </div>
                ))}

                {/* Action buttons */}
                <div className="flex gap-tight">
                  <button
                    type="button"
                    onClick={() => {
                      const seq = modelConfigs.length + 1;
                      setModelConfigs((prev) => [
                        ...prev,
                        {
                          id: `custom-${seq}`,
                          name: `自定义模型 ${seq}`,
                          tag: '自建端点',
                          state: 'idle',
                          statusText: '未接：AI 模型功能未实现（产线为纯本地）',
                        },
                      ]);
                      setLocalNotice(`已新增模型配置槽位「自定义模型 ${seq}」（仅本地界面态，不落盘）`);
                    }}
                    className="flex-1 py-tight border border-dashed border-border-strong rounded-sm text-caption text-text-secondary hover:text-brand-primary hover:border-brand-primary flex items-center justify-center gap-micro transition-colors"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    新增模型配置
                  </button>
                </div>

                <div className="border-t border-border-subtle pt-snug flex items-center justify-between gap-tight">
                  <button
                    type="button"
                    onClick={onFetchModels}
                    className="flex-1 py-micro bg-surface-elevated hover:bg-border-subtle text-text-primary rounded text-caption border border-border-subtle flex items-center justify-center gap-micro"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    获取模型列表
                  </button>
                  <button
                    type="button"
                    onClick={() => onTestConnection()}
                    className="flex-1 py-micro bg-brand-primary hover:brightness-110 text-text-inverse rounded text-caption font-semibold flex items-center justify-center gap-micro"
                  >
                    测试连接
                  </button>
                </div>

                {aiModelListOpen && (
                  <div className="p-snug bg-surface-base rounded-md border border-brand-accent/40 text-caption">
                    <span className="text-text-secondary block mb-micro font-medium">在线模型列表：</span>
                    <div className="space-y-micro text-micro text-text-muted">
                      <div>未接：AI 模型功能未实现（产线为纯本地，无可拉取的在线模型）</div>
                    </div>
                  </div>
                )}

                {localNotice && (
                  <div className="p-snug rounded-md border border-status-success/30 bg-status-success/10 text-caption text-status-success flex items-center gap-tight animate-in fade-in duration-150">
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                    <span className="font-mono leading-relaxed break-all">{localNotice}</span>
                  </div>
                )}

                {/* Result Area */}
                {aiTestStatus !== 'idle' && (
                  <div
                    className={`p-snug rounded-md border text-caption ${
                      aiTestStatus === 'testing'
                        ? 'bg-surface-base border-border-subtle text-text-secondary'
                        : aiTestStatus === 'success'
                        ? 'bg-status-success/10 border-status-success/30 text-status-success'
                        : 'bg-status-error/10 border-status-error/30 text-status-error'
                    }`}
                  >
                    <div className="flex items-center gap-micro font-medium">
                      {aiTestStatus === 'testing' && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
                      {aiTestStatus === 'success' && <CheckCircle2 className="w-3.5 h-3.5" />}
                      {aiTestStatus === 'fail' && <AlertCircle className="w-3.5 h-3.5" />}
                      <span>{aiTestStatus === 'testing' ? '测试中' : aiTestStatus === 'success' ? '连通成功' : '未接'}</span>
                    </div>
                    <div className="mt-micro text-micro font-mono leading-relaxed">{aiTestMessage}</div>
                  </div>
                )}
              </div>
            )}

            {/* Partition 3: Role Bindings */}
            {activeTab === 'roles' && (
              <div className="space-y-base">
                <div>
                  <label className="block text-caption text-text-secondary mb-micro">精彩片段挑选</label>
                  <select
                    value={rolePickModel}
                    onChange={(e) => onSetRoleModel('pick', e.target.value)}
                    className="w-full bg-surface-base border border-border-subtle rounded-sm px-snug py-micro text-caption text-text-primary focus:outline-none"
                  >
                    <option value="model-1">GPT-4o (OpenAI 兼容 · 推荐)</option>
                    <option value="model-2">Qwen-VL (Ollama · 本地视听大模型)</option>
                    <option value="none">不启用（使用本地规则）</option>
                  </select>
                  <p className="text-micro text-text-muted mt-micro">负责台词情绪爆发点定位、留悬念钩子识别。</p>
                </div>

                <div>
                  <label className="block text-caption text-text-secondary mb-micro">文案生成与提炼</label>
                  <select
                    value={roleCopyModel}
                    onChange={(e) => onSetRoleModel('copy', e.target.value)}
                    className="w-full bg-surface-base border border-border-subtle rounded-sm px-snug py-micro text-caption text-text-primary focus:outline-none"
                  >
                    <option value="model-2">Qwen-VL (Ollama · 本地)</option>
                    <option value="model-1">GPT-4o (OpenAI 兼容)</option>
                    <option value="none">不启用（使用本地规则）</option>
                  </select>
                  <p className="text-micro text-text-muted mt-micro">负责生成封面吸睛标题与每条时间线推荐理由。</p>
                </div>

                <div>
                  <label className="block text-caption text-text-secondary mb-micro">字幕纠错与对齐</label>
                  <select
                    value={roleSubtitleModel}
                    onChange={(e) => onSetRoleModel('sub', e.target.value)}
                    className="w-full bg-surface-base border border-border-subtle rounded-sm px-snug py-micro text-caption text-text-primary focus:outline-none"
                  >
                    <option value="none">不启用（使用本地声画对齐规则）</option>
                    <option value="model-1">GPT-4o</option>
                    <option value="model-2">Qwen-VL</option>
                  </select>
                  <p className="text-micro text-text-muted mt-micro">短剧方言或杂音较多时，推荐启用以防漏字。</p>
                </div>
              </div>
            )}
            </>
            )}
          </div>

          {/* Footer */}
          <div className="shrink-0 p-base border-t border-border-subtle bg-surface-base flex justify-end gap-snug">
            <Dialog.Close asChild>
              <button
                type="button"
                className="px-base py-tight bg-surface-elevated hover:bg-border-subtle text-text-primary rounded-sm text-caption font-medium border border-border-subtle"
              >
                保存并关闭
              </button>
            </Dialog.Close>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/**
 * 工作台设置 · 外观面板：主题切换（经典琥珀 / 深海蓝鲸）。
 * 主题即时生效：documentElement[data-theme] + settings store 落盘（preload 启动时已按持久化值恢复）。
 */
const THEME_META: { name: ThemeName; title: string; desc: string; swatches: [string, string][] }[] = [
  {
    name: 'classic-amber',
    title: '经典琥珀',
    desc: '默认 · 暖夜底琥珀主色',
    swatches: [
      ['--color-surface-base', '底色'],
      ['--color-brand-primary', '主色'],
      ['--color-type-hook', '钩子'],
      ['--color-status-success', '成功'],
    ],
  },
  {
    name: 'deep-ocean',
    title: '深海蓝鲸',
    desc: 'DeepSeek 蓝 · 深渊蓝夜底',
    swatches: [
      ['--color-surface-base', '底色'],
      ['--color-brand-primary', '主色'],
      ['--color-type-hook', '钩子'],
      ['--color-status-success', '成功'],
    ],
  },
];

function AppearancePanel() {
  const theme = useSettingsStore((s) => s.theme);
  const setTheme = useSettingsStore((s) => s.setTheme);

  const pickTheme = (next: ThemeName) => {
    setTheme(next);
    document.documentElement.setAttribute('data-theme', next);
  };

  return (
    <div className="space-y-base" data-testid="appearance-panel">
      <div>
        <label className="block text-caption text-text-secondary mb-micro">主题</label>
        <div className="grid grid-cols-2 gap-base">
          {THEME_META.map((item) => {
            const active = theme === item.name;
            return (
              <button
                key={item.name}
                type="button"
                data-testid={`theme-card-${item.name}`}
                aria-pressed={active}
                onClick={() => pickTheme(item.name)}
                className={`flex flex-col gap-micro rounded-md border p-snug text-left transition-colors ${
                  active
                    ? 'border-brand-primary bg-brand-primary/10'
                    : 'border-border-subtle bg-surface-base hover:border-border-strong'
                }`}
              >
                <span className="flex items-center justify-between gap-tight">
                  <span className={`text-caption font-semibold ${active ? 'text-brand-primary' : 'text-text-primary'}`}>
                    {item.title}
                  </span>
                  {active && <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-brand-primary" />}
                </span>
                <span className="text-micro text-text-muted">{item.desc}</span>
                <span className="flex gap-micro pt-micro" aria-hidden="true">
                  {item.swatches.map(([varName, label]) => (
                    <span
                      key={varName}
                      title={label}
                      className="h-5 w-5 rounded-full border border-white/10 shadow-[inset_0_1px_0_hsl(0_0%_100%/0.2)]"
                      style={{ backgroundColor: `hsl(var(${varName}))` }}
                    />
                  ))}
                </span>
              </button>
            );
          })}
        </div>
        <p className="text-micro text-text-muted mt-micro">切换立即生效并记住；下次启动直接进入所选主题。</p>
      </div>
      <ConcurrencyCard />
    </div>
  );
}

/**
 * 批量并发卡：本机规格 + 自动建议值 + 手动 1-4。
 * 自动/手动只影响主进程队列的同时运行条数；数据来自 desktop:system-specs 实测，不伪造。
 */
function ConcurrencyCard() {
  const [specs, setSpecs] = useState<{ cpuCores: number; totalMemGB: number; suggested: number } | null>(null);
  const [mode, setMode] = useState<'auto' | 'manual'>('auto');
  const [manual, setManual] = useState(1);
  const [notice, setNotice] = useState('');

  React.useEffect(() => {
    if (!desktop) return;
    void desktop.systemSpecs?.().then((value) => {
      if (!value) return;
      setSpecs({ cpuCores: value.cpuCores, totalMemGB: value.totalMemGB, suggested: value.suggested });
    });
    void desktop.getConfig?.().then((config) => {
      const queue = config?.queue as { concurrencyMode?: 'auto' | 'manual'; manualConcurrency?: number } | undefined;
      if (queue?.concurrencyMode === 'manual' || queue?.concurrencyMode === 'auto') {
        setMode(queue.concurrencyMode);
        if (typeof queue.manualConcurrency === 'number') setManual(queue.manualConcurrency);
      }
    });
  }, []);

  const persist = (nextMode: 'auto' | 'manual', nextManual: number) => {
    setMode(nextMode);
    setManual(nextManual);
    setNotice('');
    void desktop?.setConfig?.({
      queue: { concurrencyMode: nextMode, manualConcurrency: nextManual },
    })?.then(() => setNotice('已保存。')).catch(() => setNotice('没保存上，请重试。'));
  };

  const effective = mode === 'auto' ? specs?.suggested ?? 1 : manual;

  return (
    <div className="rounded-md border border-border-subtle bg-surface-base p-snug flex flex-col gap-micro" data-testid="concurrency-card">
      <span className="text-caption font-semibold text-text-primary">批量并发</span>
      <p className="text-micro text-text-muted leading-relaxed">
        {specs
          ? `本机 ${specs.cpuCores} 核 / ${specs.totalMemGB} GB 内存，自动建议同时跑 ${specs.suggested} 条（核数÷2 与 内存÷6GB 取小，封顶 4）。`
          : '正在读取本机规格…（浏览器预览不可用，桌面端显示实测值）'}
      </p>
      <div className="ui-segment self-start">
        <button type="button" aria-pressed={mode === 'auto'} onClick={() => persist('auto', manual)}>
          自动最优
        </button>
        <button type="button" aria-pressed={mode === 'manual'} onClick={() => persist('manual', manual)}>
          手动
        </button>
      </div>
      {mode === 'manual' ? (
        <label className="flex items-center gap-tight text-caption text-text-secondary">
          同时运行条数
          <input
            type="number"
            min={1}
            max={4}
            value={manual}
            onChange={(event) => {
              const next = Math.max(1, Math.min(4, Number(event.target.value) || 1));
              setManual(next);
            }}
            onBlur={() => persist('manual', manual)}
            className="w-16 rounded-sm border border-border-subtle bg-surface-raised px-snug py-micro text-caption text-text-primary focus:outline-none"
          />
          <span className="text-micro text-text-muted">1–4 条</span>
        </label>
      ) : (
        <p className="text-micro text-text-secondary">当前按自动模式同时跑 {effective} 条。</p>
      )}
      {notice && <p className="text-micro text-text-secondary">{notice}</p>}
    </div>
  );
}

/** 工作台设置 · 软件更新面板（PRD 12.3）：检查/下载/安装 + 自动检查开关 + GitHub Token（private 仓库需要） */
function WorkbenchUpdatePanel() {
  const [state, setState] = useState<UpdateState | null>(null);
  const [autoCheck, setAutoCheck] = useState(true);
  const [tokenMasked, setTokenMasked] = useState('');
  const [tokenDraft, setTokenDraft] = useState('');
  const [tokenNotice, setTokenNotice] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState<'check' | 'download' | 'install' | ''>('');

  React.useEffect(() => {
    if (!desktop) return;
    void desktop.updateState().then(setState);
    void desktop.updateConfigGet().then((config) => setAutoCheck(config.autoCheck));
    void desktop.getGithubTokenMasked().then((token) => setTokenMasked(token.masked));
    return desktop.onUpdateStatus((s) => setState(s));
  }, []);

  const runCheck = async () => {
    if (!desktop) return;
    setBusy('check');
    setNotice('');
    const result = await desktop.updateCheck();
    setState(result.state);
    setBusy('');
  };

  const runDownload = async () => {
    if (!desktop) return;
    setBusy('download');
    setNotice('');
    const result = await desktop.updateDownload();
    if (result.state) setState(result.state);
    if (!result.ok) setNotice(result.reason || '下载未完成');
    setBusy('');
  };

  const runInstall = async () => {
    if (!desktop) return;
    setBusy('install');
    setNotice('');
    const result = await desktop.updateInstall();
    if (!result.ok) {
      setNotice(result.reason || '安装未启动');
      setBusy('');
    }
    // ok 时主进程拉起安装器并退出，无需恢复状态
  };

  const saveToken = async () => {
    if (!desktop) return;
    const trimmed = tokenDraft.trim();
    if (!trimmed) {
      setTokenNotice('Token 是空的，没法保存。');
      return;
    }
    const saved = await desktop.setGithubToken(trimmed);
    if (saved.ok) {
      const masked = await desktop.getGithubTokenMasked();
      setTokenMasked(masked.masked);
      setTokenDraft('');
      setTokenNotice('Token 已保存（只留在这台电脑上）。');
    } else {
      setTokenNotice(saved.error || 'Token 没保存上，请重试。');
    }
  };

  const toggleAutoCheck = async () => {
    if (!desktop) return;
    const saved = await desktop.updateConfigSet({ autoCheck: !autoCheck });
    setAutoCheck(saved.autoCheck);
  };

  if (!desktop) {
    return <p className="text-caption text-text-muted">未接桌面壳：自动更新需在桌面端（Electron）里使用。</p>;
  }

  const downloading = state?.state === 'downloading' || busy === 'download';
  const ghostBtn =
    'rounded-sm border border-border-subtle bg-surface-raised px-snug py-micro text-caption font-medium text-text-primary hover:border-brand-primary hover:text-brand-primary transition-colors disabled:opacity-50';

  return (
    <div className="space-y-base">
      <div>
        <label className="block text-caption text-text-secondary mb-micro">当前版本</label>
        <div className="flex items-center gap-tight">
          <span className="rounded-sm border border-border-subtle bg-surface-base px-snug py-micro text-caption font-mono text-text-primary">
            v{state?.currentVersion || '…'}
          </span>
          {state?.state === 'latest' && <span className="text-micro text-text-muted">已是最新</span>}
          {state?.state === 'available' && (
            <span className="text-micro font-medium text-brand-primary">可更新到 v{state.latestVersion}</span>
          )}
        </div>
        {state?.state === 'available' && (
          <p className="text-micro text-text-secondary mt-micro">
            发现新版本 v{state.latestVersion}。
            {state.releaseUrl && (
              <>
                {' '}详情见
                <a href={state.releaseUrl} target="_blank" rel="noreferrer" className="mx-micro text-brand-primary underline">release 页</a>。
              </>
            )}
          </p>
        )}
        {state?.state === 'error' && <p className="text-micro text-text-secondary mt-micro">检查失败：{state.message}</p>}
        <div className="flex gap-tight mt-micro">
          <button type="button" disabled={busy !== ''} onClick={() => void runCheck()} className={ghostBtn}>
            {busy === 'check' ? '检查中…' : '检查更新'}
          </button>
          {state?.state === 'available' && (
            <button type="button" disabled={busy !== ''} onClick={() => void runDownload()} className={ghostBtn}>
              {busy === 'download' ? '下载中…' : '下载新版本'}
            </button>
          )}
          {state?.state === 'downloaded' && (
            <button
              type="button"
              disabled={busy !== ''}
              onClick={() => void runInstall()}
              className="rounded-sm bg-brand-primary px-snug py-micro text-caption font-semibold text-text-inverse hover:opacity-90 transition-opacity disabled:opacity-50"
            >
              {busy === 'install' ? '启动安装…' : '安装并重启'}
            </button>
          )}
        </div>
        {downloading && (
          <div className="mt-micro">
            <div className="h-1.5 w-full overflow-hidden rounded-full border border-border-subtle bg-surface-base">
              <div className="h-full bg-brand-primary transition-all" style={{ width: `${state?.percent ?? 0}%` }} />
            </div>
            <p className="text-micro text-text-muted mt-micro">下载中 {state?.percent ?? 0}%</p>
          </div>
        )}
        {state?.state === 'downloaded' && (
          <p className="text-micro text-text-secondary mt-micro">安装包已就绪：{state.downloadedFile}</p>
        )}
        {notice && <p className="text-micro text-text-secondary mt-micro">{notice}</p>}
      </div>

      {/* W6.5 版本公告：release notes 摘要（标题 + 最多 8 行 + hasMore → release 页） */}
      {state?.releaseNotes && (
        <div className="rounded-md border border-border-subtle bg-surface-base p-snug" data-testid="release-notes">
          <div className="flex items-baseline justify-between gap-tight">
            <span className="text-caption font-semibold text-text-primary">版本公告</span>
            {state.releaseNotes.title && (
              <span className="text-micro font-mono text-text-muted">{state.releaseNotes.title}</span>
            )}
          </div>
          <ul className="mt-micro space-y-micro">
            {state.releaseNotes.bullets
              .filter((line) => line.trim() !== '')
              .map((line, index) => {
                const key = `${index}-${line}`;
                if (/^#{2,3}\s/.test(line)) {
                  return (
                    <li key={key} className="pt-micro text-caption font-semibold text-text-secondary">
                      {line.replace(/^#+\s*/, '')}
                    </li>
                  );
                }
                if (/^-\s/.test(line)) {
                  return (
                    <li key={key} className="flex gap-micro text-caption text-text-secondary">
                      <span aria-hidden="true" className="text-brand-primary">•</span>
                      <span>{line.replace(/^-\s*/, '')}</span>
                    </li>
                  );
                }
                return (
                  <li key={key} className="text-caption text-text-secondary">{line}</li>
                );
              })}
          </ul>
          {state.releaseNotes.hasMore && state.releaseUrl && (
            <a
              href={state.releaseUrl}
              target="_blank"
              rel="noreferrer"
              className="mt-micro inline-block text-caption text-brand-primary underline"
            >
              查看完整公告（共 {state.releaseNotes.totalLines} 行）→
            </a>
          )}
        </div>
      )}

      <div>
        <label className="flex cursor-pointer select-none items-center gap-micro">
          <input type="checkbox" checked={autoCheck} onChange={() => void toggleAutoCheck()} className="accent-brand-primary" />
          <span className="text-caption text-text-secondary">启动时自动检查更新（静默，不打扰）</span>
        </label>
      </div>

      <div>
        <label className="block text-caption text-text-secondary mb-micro">GitHub Token（检查/下载更新用）</label>
        <input
          type="text"
          readOnly
          value={tokenMasked || '（未设置）'}
          className="w-full bg-surface-base border border-border-subtle rounded-sm px-snug py-micro text-caption text-text-primary focus:outline-none"
        />
        <p className="text-micro text-text-muted mt-micro">仓库是私有的：检查与下载更新需要 Token；只存主进程独立加密文件，不进 config/日志。</p>
        <div className="flex gap-tight mt-micro">
          <input
            type="password"
            value={tokenDraft}
            onChange={(e) => setTokenDraft(e.target.value)}
            placeholder="粘贴新的 GitHub Token"
            className="flex-1 bg-surface-base border border-border-subtle rounded-sm px-snug py-micro text-caption text-text-primary focus:outline-none"
          />
          <button type="button" onClick={() => void saveToken()} className={ghostBtn}>
            保存
          </button>
        </div>
        {tokenNotice && <p className="text-micro text-text-secondary mt-micro">{tokenNotice}</p>}
      </div>
    </div>
  );
}

/**
 * 工作台设置 · AI 供应商面板（Cherry Studio 式自定义供应商）。
 * 清单真相源在主进程 config.project.llmProviders；Key 走主进程独立加密文件，回读只有掩码。
 * 激活供应商的 baseUrl/model 由主进程同步进 llmBaseUrl/llmModel，产线契约不变。
 */
interface ProviderDraft {
  id: string;
  name: string;
  baseUrl: string;
  model: string;
  createdAt?: string;
  keyMasked?: string;
  /** 本次要保存的明文 Key（仅内存，保存后清空） */
  keyDraft: string;
}

const emptyDraft = (): ProviderDraft => ({ id: '', name: '', baseUrl: '', model: '', keyDraft: '' });

function WorkbenchKeyPanel() {
  const [providers, setProviders] = useState<ProviderDraft[]>([]);
  const [activeId, setActiveId] = useState('');
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  /** 正在编辑的供应商 id；null=列表态 */
  const [editingId, setEditingId] = useState<string | null>(null);
  const [showKey, setShowKey] = useState(false);
  const [testing, setTesting] = useState('');
  const [testMsg, setTestMsg] = useState<{ ok: boolean; text: string } | null>(null);
  /** 编辑器本地可拉到的模型列表（获取模型按钮结果） */
  const [fetchedModels, setFetchedModels] = useState<string[]>([]);
  const [fetching, setFetching] = useState(false);

  const reload = React.useCallback(async () => {
    if (!desktop?.llmProvidersGet) {
      setLoading(false);
      setError('未接桌面壳：供应商设置需在桌面端（Electron）里使用');
      return;
    }
    setLoading(true);
    try {
      const result = await desktop.llmProvidersGet();
      setProviders(result.providers.map((p) => ({ ...p, keyDraft: '' })));
      setActiveId(result.activeProviderId);
      setError('');
    } catch (e) {
      setError('读取供应商清单失败：' + String((e as Error)?.message ?? e));
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void reload();
  }, [reload]);

  const editing = providers.find((p) => p.id === editingId) || null;

  const startCreate = () => {
    const fresh = emptyDraft();
    setProviders((prev) => [...prev, fresh]);
    setEditingId(fresh.id);
    setShowKey(false);
    setFetchedModels([]);
    setTestMsg(null);
    setNotice('');
    setError('');
  };

  const startEdit = (id: string) => {
    setEditingId(id);
    setShowKey(false);
    setFetchedModels([]);
    setTestMsg(null);
    setNotice('');
    setError('');
  };

  const patchEditing = (patch: Partial<ProviderDraft>) => {
    setProviders((prev) => prev.map((p) => (p.id === editingId ? { ...p, ...patch } : p)));
  };

  const removeProvider = async (id: string) => {
    const target = providers.find((p) => p.id === id);
    if (!target) return;
    if (!(await confirmDialog({ message: `确定删除供应商「${target.name}」吗？其保存的 Key 也会一并清除。` }))) return;
    const next = providers.filter((p) => p.id !== id);
    const nextActive = activeId === id ? (next[0]?.id || '') : activeId;
    await persist(next, nextActive, '已删除供应商');
  };

  const setActive = async (id: string) => {
    if (id === activeId && editingId !== id) return;
    // 正在编辑的供应商先保存再启用：否则草稿(新名称/地址/Key)不落盘，产线拿到的还是旧清单
    if (editingId !== null) {
      const editing = providers.find((p) => p.id === editingId);
      if (editing && (!editing.name.trim() || !editing.baseUrl.trim())) {
        setError('请先补全正在编辑的供应商（名称和接口地址）再启用。');
        return;
      }
      const ok = await persist(providers, id, '已保存并切换启用的供应商');
      if (ok) setEditingId(null);
      return;
    }
    await persist(providers, id, '已切换启用的供应商');
  };

  /** 保存清单（编辑中的条目带 keyDraft 作为 _key 交给主进程写密文） */
  const persist = async (list: ProviderDraft[], nextActiveId: string, okText: string) => {
    if (!desktop?.llmProvidersSet) {
      setError('未接桌面壳：保存需在桌面端（Electron）里使用');
      return false;
    }
    try {
      const result = await desktop.llmProvidersSet({
        providers: list.map((p) => ({
          id: p.id || `prov-${Math.random().toString(16).slice(2, 10)}`,
          name: p.name.trim(),
          baseUrl: p.baseUrl.trim(),
          model: p.model.trim(),
          createdAt: p.createdAt,
          ...(p.keyDraft.trim() ? { _key: p.keyDraft.trim() } : {}),
        })),
        activeProviderId: nextActiveId,
      });
      if (!result.ok) {
        setError(result.error || '没保存上，请重试。');
        return false;
      }
      setProviders(result.providers.map((p) => ({ ...p, keyDraft: '' })));
      setActiveId(result.activeProviderId);
      setError('');
      setNotice(okText);
      return true;
    } catch (e) {
      setError('保存失败：' + String((e as Error)?.message ?? e));
      return false;
    }
  };

  const saveEditing = async () => {
    const target = providers.find((p) => p.id === editingId);
    if (!target) return;
    if (!target.name.trim()) { setError('请先填写供应商名称。'); return; }
    if (!target.baseUrl.trim()) { setError('请先填写接口地址（Base URL）。'); return; }
    const ok = await persist(providers, activeId || target.id, '已保存供应商设置。产线会使用启用中的供应商。');
    if (ok) setEditingId(null);
  };

  /** 连通性测试：主进程只把该供应商自己的 Key 发给该供应商登记的 baseUrl（编辑中用当前填写的草稿地址） */
  const runTest = async (id: string) => {
    if (!desktop?.llmProviderTest) {
      setTestMsg({ ok: false, text: '未接桌面壳：连接测试需在桌面端（Electron）里使用' });
      return;
    }
    const draft = providers.find((p) => p.id === id);
    setTesting(id);
    setTestMsg(null);
    try {
      const result = await desktop.llmProviderTest({
        providerId: id,
        draft: draft ? { baseUrl: draft.baseUrl.trim(), model: draft.model.trim() } : undefined,
      });
      setTestMsg({
        ok: result.ok,
        text: result.ok ? `${result.message}` : `没连上：${result.message}`,
      });
    } catch (e) {
      setTestMsg({ ok: false, text: '测试失败：' + String((e as Error)?.message ?? e) });
    } finally {
      setTesting('');
    }
  };

  /** 获取模型：拉该供应商 /models 列表，填进模型输入框供选择。保存前也能拉：用当前填写的地址。 */
  const fetchModels = async (id: string) => {
    if (!desktop?.llmProviderTest) return;
    const draft = providers.find((p) => p.id === id);
    setFetching(true);
    setTestMsg(null);
    try {
      const result = await desktop.llmProviderTest({
        providerId: id,
        draft: draft ? { baseUrl: draft.baseUrl.trim(), model: draft.model.trim() } : undefined,
      });
      if (result.ok && result.models.length) {
        setFetchedModels(result.models);
        setTestMsg({ ok: true, text: `拉到 ${result.models.length} 个模型，点击下方候选即可填入。` });
      } else {
        setTestMsg({ ok: false, text: `没拉到模型：${result.message}` });
      }
    } catch (e) {
      setTestMsg({ ok: false, text: '拉取失败：' + String((e as Error)?.message ?? e) });
    } finally {
      setFetching(false);
    }
  };

  if (loading) {
    return <p className="text-caption text-text-muted">正在读取供应商设置…</p>;
  }

  const secBtn =
    'ui-btn ui-btn--secondary text-caption disabled:opacity-50';

  return (
    <div className="space-y-base" data-testid="provider-panel">
      {!desktop?.llmProvidersGet && (
        <p className="text-caption text-text-muted">未接桌面壳：供应商设置需在桌面端（Electron）里使用，以下是预览态。</p>
      )}

      {/* 供应商清单 */}
      <div>
        <div className="flex items-center justify-between mb-micro">
          <label className="text-caption text-text-secondary">供应商（点「启用」切换，产线使用启用中的那一家）</label>
          <button
            type="button"
            onClick={startCreate}
            className="rounded-sm border border-dashed border-border-strong px-snug py-micro text-micro text-text-secondary hover:border-brand-primary hover:text-brand-primary transition-colors flex items-center gap-micro"
          >
            <Plus className="w-3 h-3" />
            新增供应商
          </button>
        </div>
        {providers.length === 0 && (
          <div className="p-snug bg-surface-base border border-dashed border-border-strong rounded-md text-caption text-text-muted text-center">
            还没有供应商，点「新增供应商」添加一家（名称 + 接口地址 + Key）。
          </div>
        )}
        <ul className="space-y-micro">
          {providers.map((p) => {
            const active = p.id === activeId;
            const isEditing = p.id === editingId;
            return (
              <li
                key={p.id}
                className={`rounded-md border p-snug transition-colors ${
                  active ? 'border-brand-primary bg-brand-primary/5' : 'border-border-subtle bg-surface-base'
                }`}
              >
                <div className="flex items-center justify-between gap-tight">
                  <button
                    type="button"
                    onClick={() => void setActive(p.id)}
                    title={active ? '当前启用中' : '点击启用这家供应商'}
                    className="flex min-w-0 items-center gap-tight text-left"
                  >
                    <span
                      aria-hidden="true"
                      className={`w-2 h-2 shrink-0 rounded-full ${active ? 'bg-status-success' : 'bg-border-strong'}`}
                    />
                    <span className={`text-caption font-semibold truncate ${active ? 'text-brand-primary' : 'text-text-primary'}`}>
                      {p.name || '（未命名）'}
                    </span>
                    {active && (
                      <span className="text-micro px-micro py-micro rounded bg-brand-primary/15 text-brand-primary font-semibold shrink-0">
                        启用中
                      </span>
                    )}
                  </button>
                  <div className="flex shrink-0 items-center gap-tight">
                    {active ? (
                      <span className="text-micro px-micro py-micro rounded border border-status-success/40 text-status-success font-semibold">已启用</span>
                    ) : (
                      <button
                        type="button"
                        data-testid={`provider-enable-${p.id}`}
                        onClick={() => void setActive(p.id)}
                        className="rounded-sm border border-brand-primary/60 px-snug py-micro text-micro font-semibold text-brand-primary hover:bg-brand-primary/10 transition-colors"
                      >
                        启用
                      </button>
                    )}
                    {!isEditing && (
                      <button type="button" onClick={() => startEdit(p.id)} className="text-caption text-text-secondary hover:text-brand-primary px-micro transition-colors">
                        编辑
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void removeProvider(p.id)}
                      className="text-caption text-status-error/80 hover:text-status-error px-micro transition-colors"
                    >
                      删除
                    </button>
                  </div>
                </div>
                <div className="mt-micro text-micro text-text-muted font-mono truncate">
                  {p.baseUrl || '（未填接口地址）'}
                  {p.model ? ` · ${p.model}` : ''}
                  {p.keyMasked ? ` · Key ${p.keyMasked}` : ' · 未设 Key'}
                </div>

                {isEditing && (
                  <div className="mt-snug space-y-snug border-t border-border-subtle pt-snug">
                    <div>
                      <label className="block text-caption text-text-secondary mb-micro">名称</label>
                      <input
                        type="text"
                        value={p.name}
                        onChange={(e) => patchEditing({ name: e.target.value })}
                        placeholder="例如 My Relay"
                        className="ui-field"
                      />
                    </div>
                    <div>
                      <label className="block text-caption text-text-secondary mb-micro">接口地址（Base URL）</label>
                      <input
                        type="text"
                        value={p.baseUrl}
                        onChange={(e) => patchEditing({ baseUrl: e.target.value })}
                        placeholder="https://api.openai.com/v1"
                        className="ui-field font-mono"
                      />
                      <p className="text-micro text-text-muted mt-micro">OpenAI 兼容端点；本地 Ollama 填 http://127.0.0.1:11434/v1</p>
                    </div>
                    <div>
                      <label className="block text-caption text-text-secondary mb-micro">API Key</label>
                      <div className="flex gap-tight">
                        <input
                          type={showKey ? 'text' : 'password'}
                          value={p.keyDraft}
                          onChange={(e) => patchEditing({ keyDraft: e.target.value })}
                          placeholder={p.keyMasked ? `已保存 ${p.keyMasked}，留空则不修改` : '粘贴 API Key'}
                          autoComplete="off"
                          className="ui-field font-mono flex-1"
                        />
                        <button
                          type="button"
                          onClick={() => setShowKey((v) => !v)}
                          className={secBtn}
                        >
                          {showKey ? '隐藏' : '显示'}
                        </button>
                      </div>
                      <p className="text-micro text-text-muted mt-micro">Key 只存主进程加密文件，不进配置/日志；只发给这家供应商的地址。</p>
                    </div>
                    <div>
                      <div className="flex items-center justify-between mb-micro">
                        <label className="text-caption text-text-secondary">模型</label>
                        <button
                          type="button"
                          disabled={fetching || !p.baseUrl.trim()}
                          onClick={() => void fetchModels(p.id)}
                          title={p.createdAt ? '用当前填写的地址拉取模型列表（无需先保存）' : '新增的供应商先填名称和地址，再获取模型'}
                          className={secBtn}
                        >
                          {fetching ? '获取中…' : '获取模型'}
                        </button>
                      </div>
                      <input
                        type="text"
                        value={p.model}
                        onChange={(e) => patchEditing({ model: e.target.value })}
                        placeholder="模型 ID，例如 gpt-4o / glm-5.3-flash"
                        className="ui-field font-mono"
                      />
                      {fetchedModels.length > 0 && (
                        <div className="mt-micro flex flex-wrap gap-micro max-h-32 overflow-y-auto">
                          {fetchedModels.map((m) => (
                            <button
                              key={m}
                              type="button"
                              onClick={() => patchEditing({ model: m })}
                              className={`rounded-sm border px-micro py-micro text-micro font-mono transition-colors ${
                                p.model === m
                                  ? 'border-brand-primary bg-brand-primary/10 text-brand-primary'
                                  : 'border-border-subtle bg-surface-raised text-text-secondary hover:border-brand-primary hover:text-brand-primary'
                              }`}
                            >
                              {m}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                    <div className="flex items-center gap-tight">
                      <button
                        type="button"
                        disabled={testing === p.id}
                        onClick={() => void runTest(p.id)}
                        className={secBtn}
                      >
                        {testing === p.id ? '测试中…' : '测试连接'}
                      </button>
                      <button
                        type="button"
                        onClick={() => void saveEditing()}
                        className="ui-btn ui-btn--primary text-caption"
                      >
                        保存
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          // 新增未保存就退出：把这条草稿从清单里拿掉
                          if (!p.createdAt && !p.name.trim() && !p.baseUrl.trim()) {
                            setProviders((prev) => prev.filter((x) => x.id !== p.id));
                          }
                          setEditingId(null);
                        }}
                        className="ui-btn ui-btn--secondary text-caption"
                      >
                        取消
                      </button>
                    </div>
                    {testMsg && (
                      <div
                        className={`p-snug rounded-md border text-caption ${
                          testMsg.ok
                            ? 'bg-status-success/10 border-status-success/30 text-status-success'
                            : 'bg-status-error/10 border-status-error/30 text-status-error'
                        }`}
                      >
                        <div className="flex items-center gap-micro font-medium">
                          {testMsg.ok ? <CheckCircle2 className="w-3.5 h-3.5 shrink-0" /> : <AlertCircle className="w-3.5 h-3.5 shrink-0" />}
                          <span>{testMsg.ok ? '连通正常' : '连接失败'}</span>
                        </div>
                        <div className="mt-micro text-micro leading-relaxed">{testMsg.text}</div>
                      </div>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </div>

      {notice && (
        <div className="p-snug rounded-md border border-status-success/30 bg-status-success/10 text-caption text-status-success flex items-center gap-tight">
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
          <span>{notice}</span>
        </div>
      )}
      {error && (
        <div className="p-snug rounded-md border border-status-error/30 bg-status-error/10 text-caption text-status-error flex items-center gap-tight">
          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <p className="text-micro text-text-muted">
        说明：产线只使用「启用中」的供应商；保存后其接口地址与模型会同步到参数中心，AI 分析、组合预估立即按新供应商走。
      </p>
    </div>
  );
}

function WorkbenchDirPanel() {
  const [dir, setDir] = useState('');
  const [notice, setNotice] = useState('');
  const [checking, setChecking] = useState(false);

  const browse = async () => {
    if (!desktop) {
      setNotice('未接桌面壳：目录选择需在桌面端（Electron）里使用');
      return;
    }
    const picked = await desktop.pickDirectory({ title: '选择素材目录' });
    if (!picked.canceled && picked.path) setDir(picked.path);
  };

  const verify = async () => {
    const target = dir.trim();
    if (!target) {
      setNotice('请先填写或选择素材目录。');
      return;
    }
    if (!desktop) {
      setNotice('未接桌面壳：目录校验需在桌面端（Electron）里使用');
      return;
    }
    setChecking(true);
    setNotice('');
    const result = await desktop.checkDirectory(target, { writable: true });
    setChecking(false);
    setNotice(
      result.ok
        ? '这个文件夹可以写入，素材会放在这里。'
        : '目录不可访问，请确认路径' + (result.error ? `：${result.error}` : '。' )
    );
  };

  return (
    <div className="space-y-base">
      <div>
        <label className="block text-caption text-text-secondary mb-micro">素材目录</label>
        <div className="flex gap-tight">
          <input
            type="text"
            value={dir}
            onChange={(e) => setDir(e.target.value)}
            placeholder="选择或粘贴素材目录路径"
            className="flex-1 bg-surface-base border border-border-subtle rounded-sm px-snug py-micro text-caption text-text-primary focus:outline-none"
          />
          <button
            type="button"
            onClick={() => void browse()}
            className="shrink-0 rounded-sm border border-border-subtle bg-surface-raised px-snug py-micro text-caption font-medium text-text-primary hover:border-brand-primary hover:text-brand-primary transition-colors"
          >
            浏览
          </button>
          <button
            type="button"
            disabled={checking}
            onClick={() => void verify()}
            className="shrink-0 rounded-sm border border-border-subtle bg-surface-raised px-snug py-micro text-caption font-medium text-text-primary hover:border-brand-primary hover:text-brand-primary transition-colors disabled:opacity-50"
          >
            校验
          </button>
        </div>
        {notice && <p className="text-micro text-text-secondary mt-micro">{notice}</p>}
      </div>
    </div>
  );
}

/** 模板缩略图:media:// 白名单直连;没图或加载失败回退文件名图标,不占位不报错 */
function TemplateThumb({ thumbPath, name }: { thumbPath?: string; name: string }) {
  const [url, setUrl] = useState('');
  React.useEffect(() => {
    let alive = true;
    setUrl('');
    if (!thumbPath || !desktop?.mediaUrl) return;
    desktop.mediaUrl(thumbPath)
      .then((res) => { if (alive && res.ok && res.url) setUrl(res.url); })
      .catch(() => {});
    return () => { alive = false; };
  }, [thumbPath]);
  if (url) {
    return (
      <img
        src={url}
        alt={name}
        onError={() => setUrl('')}
        className="h-9 w-16 shrink-0 rounded-sm border border-border-subtle object-cover"
      />
    );
  }
  return <Film size={14} aria-hidden="true" className="shrink-0 text-text-muted" />;
}

function WorkbenchTemplatePanel() {
  const [templates, setTemplates] = useState<DesktopTemplateFile[]>([]);
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(false);
  const [importing, setImporting] = useState<'' | 'head' | 'tail'>('');
  // 多模板池(U5d)：顺序即配比，同一模板可重复出现表达占比
  const [headPicks, setHeadPicks] = useState<string[]>([]);
  const [tailPicks, setTailPicks] = useState<string[]>([]);

  const refresh = React.useCallback(async () => {
    if (!desktop) return;
    setLoading(true);
    const list = await desktop.templateList();
    setLoading(false);
    if (!list.ok) {
      setNotice('模板清单读取失败：' + (list.error || '未知错误'));
      setTemplates([]);
      return;
    }
    setTemplates([...list.head, ...list.tail]);
    const headPaths = new Set(list.head.map((item) => item.path));
    const tailPaths = new Set(list.tail.map((item) => item.path));
    const cfg = await desktop.getProjectConfig();
    // 数组键读不到(主进程 schema 未放行)时回退单值字段，与既有单模板行为一致
    const poolOf = (key: string, single: unknown, alive: Set<string>) => {
      const raw = Array.isArray(cfg.config[key]) ? (cfg.config[key] as unknown[]) : [];
      const pool = raw.filter((item): item is string => typeof item === 'string' && alive.has(item));
      if (pool.length > 0) return pool;
      return typeof single === 'string' && alive.has(single) ? [single] : [];
    };
    setHeadPicks(poolOf('headTemplates', cfg.config.headTemplate, headPaths));
    setTailPicks(poolOf('tailTemplates', cfg.config.tailTemplate, tailPaths));
  }, []);

  React.useEffect(() => {
    void refresh();
  }, [refresh]);

  const importTemplate = async (kind: 'head' | 'tail') => {
    if (!desktop) {
      setNotice('未接桌面壳：模板导入需在桌面端（Electron）里使用');
      return;
    }
    setImporting(kind);
    setNotice('');
    const result = await desktop.templateImport(kind);
    setImporting('');
    if (result.canceled) return;
    if (result.ok) {
      setNotice(result.converted ? `已导入并转换「${result.name}」。` : `已导入「${result.name}」。`);
    } else {
      setNotice('模板导入失败：' + (result.error || '未知错误'));
    }
  };

  const deleteTemplate = async (file: DesktopTemplateFile) => {
    const listed = templates.some((item) => item.path === file.path);
    if (!listed) {
      setNotice('只能删除模板清单里的文件。');
      return;
    }
    if (!(await confirmDialog({ message: `确定删除模板「${file.name}」吗？删除后不可恢复。` }))) return;
    if (!desktop) {
      setNotice('未接桌面壳：模板删除需在桌面端（Electron）里使用');
      return;
    }
    const result = await desktop.templateDelete(file.path);
    if (result.ok) {
      setNotice(`已删除「${file.name}」，后续项目将不再引用。`);
      await refresh();
    } else {
      setNotice('模板删除失败：' + (result.error || '未知错误'));
    }
  };

  const persistPools = async (head: string[], tail: string[]) => {
    setHeadPicks(head);
    setTailPicks(tail);
    if (!desktop) return;
    // 数组键与单值键同时写：数组走配比轮换，单值取 pool[0] 保持草稿预览 chip 一致
    await desktop.setProjectConfig({
      headTemplates: head,
      tailTemplates: tail,
      headTemplate: head[0] ?? '',
      tailTemplate: tail[0] ?? '',
    });
  };
  const appendPick = (kind: 'head' | 'tail', templatePath: string) => {
    if (kind === 'head') void persistPools([...headPicks, templatePath], tailPicks);
    else void persistPools(headPicks, [...tailPicks, templatePath]);
  };
  const removePickAt = (kind: 'head' | 'tail', index: number) => {
    if (kind === 'head') void persistPools(headPicks.filter((_, i) => i !== index), tailPicks);
    else void persistPools(headPicks, tailPicks.filter((_, i) => i !== index));
  };
  const pickName = (templatePath: string) =>
    templates.find((item) => item.path === templatePath)?.name
    ?? templatePath.split(/[\\/]/).pop()
    ?? templatePath;

  return (
    <div className="space-y-base">
      <div className="flex gap-tight">
        <button
          type="button"
          disabled={importing !== ''}
          onClick={() => void importTemplate('head')}
          className="rounded-sm border border-border-subtle bg-surface-raised px-snug py-micro text-caption font-medium text-text-primary hover:border-brand-primary hover:text-brand-primary transition-colors disabled:opacity-50"
        >
          导入片头模板
        </button>
        <button
          type="button"
          disabled={importing !== ''}
          onClick={() => void importTemplate('tail')}
          className="rounded-sm border border-border-subtle bg-surface-raised px-snug py-micro text-caption font-medium text-text-primary hover:border-brand-primary hover:text-brand-primary transition-colors disabled:opacity-50"
        >
          导入片尾模板
        </button>
      </div>
      {notice && <p className="text-micro text-text-secondary mt-micro">{notice}</p>}
      {(['head', 'tail'] as const).map((kind) => {
        const picks = kind === 'head' ? headPicks : tailPicks;
        const label = kind === 'head' ? '片头' : '片尾';
        return (
          <div key={kind}>
            <label className="block text-caption text-text-secondary mb-micro">{label}模板配比（顺序即出片轮换）</label>
            {picks.length === 0 ? (
              <p className="text-micro text-text-muted">未配置，在下方清单点「+ {label}」追加。</p>
            ) : (
              <div className="flex flex-wrap gap-tight">
                {picks.map((templatePath, index) => (
                  <button
                    key={`${templatePath}#${index}`}
                    type="button"
                    title="点击移除该次出现"
                    onClick={() => removePickAt(kind, index)}
                    className="rounded-sm border border-border-subtle bg-surface-raised px-snug py-micro text-micro text-text-primary hover:border-brand-primary hover:text-brand-primary transition-colors"
                  >
                    {index + 1}. {pickName(templatePath)}
                  </button>
                ))}
              </div>
            )}
          </div>
        );
      })}
      <div>
        <label className="block text-caption text-text-secondary mb-micro">模板清单</label>
        {templates.length === 0 ? (
          <p className="text-micro text-text-muted">还没有模板，先导入一个。</p>
        ) : (
          <ul className="space-y-micro">
            {templates.map((file) => (
              <li key={file.path} className="flex items-center justify-between gap-tight rounded-sm border border-border-subtle bg-surface-base px-snug py-micro">
                <div className="flex min-w-0 items-center gap-tight">
                  <TemplateThumb thumbPath={file.thumbPath} name={file.name} />
                  <span className="text-caption text-text-primary truncate">{file.name}</span>
                </div>
                <div className="flex shrink-0 items-center gap-tight">
                  <button
                    type="button"
                    onClick={() => appendPick('head', file.path)}
                    className="rounded-sm border border-border-subtle bg-surface-raised px-snug py-micro text-micro text-text-secondary hover:border-brand-primary hover:text-brand-primary transition-colors"
                  >
                    + 片头
                  </button>
                  <button
                    type="button"
                    onClick={() => appendPick('tail', file.path)}
                    className="rounded-sm border border-border-subtle bg-surface-raised px-snug py-micro text-micro text-text-secondary hover:border-brand-primary hover:text-brand-primary transition-colors"
                  >
                    + 片尾
                  </button>
                  <button
                    type="button"
                    onClick={() => void deleteTemplate(file)}
                    className="text-caption text-text-muted hover:text-text-primary"
                  >
                    删除
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
        {loading && <p className="text-micro text-text-muted mt-micro">正在读取模板清单…</p>}
      </div>
    </div>
  );
}
