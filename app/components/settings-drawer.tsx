import React, { useState } from 'react';
import { Dialog } from 'radix-ui';
import { X, CheckCircle2, AlertCircle, RefreshCw, Plus, Trash2, Cpu, Wrench, Sliders } from 'lucide-react';

interface SettingsDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  materialPath: string;
  draftPath: string;
  jianyingVersion: string;
  logRetentionDays: number;
  aiTestStatus: 'idle' | 'testing' | 'success' | 'fail';
  aiTestMessage: string;
  aiModelListOpen: boolean;
  rolePickModel: string;
  roleCopyModel: string;
  roleSubtitleModel: string;
  onTestConnection: (fail?: boolean) => void;
  onFetchModels: () => void;
  onSetRoleModel: (role: 'pick' | 'copy' | 'sub', model: string) => void;
}

export function SettingsDrawer({
  isOpen,
  onClose,
  materialPath,
  draftPath,
  jianyingVersion,
  logRetentionDays,
  aiTestStatus,
  aiTestMessage,
  aiModelListOpen,
  rolePickModel,
  roleCopyModel,
  roleSubtitleModel,
  onTestConnection,
  onFetchModels,
  onSetRoleModel,
}: SettingsDrawerProps) {
  const [activeTab, setActiveTab] = useState<'base' | 'models' | 'roles'>('base');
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
          className="ui-dlg-panel u-drawer-in fixed right-0 top-0 z-50 h-full w-[480px] max-w-[94vw] bg-surface-raised border-l border-border-subtle shadow-2xl flex flex-col justify-between overflow-hidden"
        >
          {/* Header */}
          <div className="flex items-center justify-between px-base py-tight border-b border-border-subtle bg-surface-base">
            <div className="flex items-center gap-tight">
              <Dialog.Title asChild>
                <span className="font-semibold text-body-lg text-text-primary">设置</span>
              </Dialog.Title>
              <span className="text-caption text-text-muted">桌面端偏好与模型桥接</span>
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

          {/* Content body */}
          <div className="flex-1 overflow-y-auto p-base space-y-comfortable text-body">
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
          </div>

          {/* Footer */}
          <div className="p-base border-t border-border-subtle bg-surface-base flex justify-end gap-snug">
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
