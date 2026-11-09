/** 导入页预览的空态文案与探测尺寸提取(纯函数,不触碰 desktop / DOM) */

export interface MediaHintInput {
  /** 分集绝对路径;空串表示主进程没给路径 */
  path: string;
  /** desktop:media-url 返回的真实拒绝原因,或请求异常原因 */
  reason: string | null;
  isDesktop: boolean;
  /** 片源已就绪时不显示空态 */
  ready?: boolean;
}

/**
 * 缺什么写「未接:什么」。禁止写死「该集无真实文件路径」——路径其实一直存在,
 * 只是渲染层没接上;也禁止把白名单 reason 吞成泛化的「浏览器直开无片源」。
 */
export const describeMediaHint = ({
  path,
  reason,
  isDesktop,
  ready = false,
}: MediaHintInput): string => {
  if (ready) return '';
  if (!isDesktop) return '未接:浏览器无桌面桥,需在桌面应用内预览';
  if (!path) return '未接:该集缺少路径';
  if (reason) return `未接:片源未就绪(${reason})`;
  return '未接:片源尚未载入';
};

/** 只取 ffprobe 的数值宽高;任一无效则整组留 null,绝不从 '1882×1080' 之类字符串反推 */
export const pickProbeDims = (
  probe: { ok?: boolean; width?: number; height?: number } | null | undefined,
): { width: number | null; height: number | null } => {
  if (!probe || probe.ok !== true) return { width: null, height: null };
  const valid = (value: unknown): value is number =>
    typeof value === 'number' && Number.isFinite(value) && value > 0;
  if (!valid(probe.width) || !valid(probe.height)) return { width: null, height: null };
  return { width: probe.width, height: probe.height };
};
