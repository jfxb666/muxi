'use strict';

/**
 * desktop:probe-directory 成功后,把主进程 listEpisodes 返回的真实目录回写 materialRoot。
 *
 * 为什么必须有这一步:media:// 的四个白名单根(materialRoot / endingRoot /
 * lastWorkDir / draftOutput)默认全为空,而 list-episodes 之外的 probe-directory
 * 原先不回写 → 渲染层拿到 media:// URL 前就被 isAllowedMediaPath 以 empty-roots 拒绝,
 * 导入页永远播不了片源。
 *
 * 安全口径(勿放宽):只认主进程自己列出的 listed.dir,绝不接收渲染层传入的路径;
 * 返回的是给 ConfigStore.patch 用的最小 patch,不修改传入 config。
 */
const applyProbeRoot = (config, listed) => {
  if (!config || typeof config !== 'object' || Array.isArray(config)) return null;
  if (!listed || typeof listed !== 'object' || Array.isArray(listed) || listed.ok !== true) {
    return null;
  }
  const dir = typeof listed.dir === 'string' ? listed.dir.trim() : '';
  if (!dir) return null;
  return { paths: { materialRoot: dir } };
};

/**
 * 两代渲染入参规范化:legacy 直接传目录字符串;设置抽屉重绑探测传 { path, adopt? }。
 * adopt 只控制探测成功后是否回写 materialRoot(见各 handler):缺省/true = 现状,
 * false = 只探测列举、不动白名单。其余入参原样透传,行为与改造前完全一致。
 */
const resolveProbeTarget = (payload) => (
  payload && typeof payload === 'object' && !Array.isArray(payload)
    ? { dir: payload.path, adopt: payload.adopt }
    : { dir: payload, adopt: undefined }
);

module.exports = { applyProbeRoot, resolveProbeTarget };
