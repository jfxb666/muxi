#!/usr/bin/env node
'use strict';
// build-sample.mjs — 生成内置示例项目(tools/sample-project)。
//
// 为什么需要:首启向导要让用户「不准备素材也能先看一遍完整流程」(审计 audit-10)。
// 示例必须是真的可跑的短视频,不能是占位文件 —— 产线会 ffprobe 实测、OCR 找字幕、
// 建真实剪映草稿。这里用自带 ffmpeg 现生成 4 段 720x1280 的纯色+计数画面和 1 段片尾,
// 体积几百 KB,随包进 app-root/tools/sample-project。
//
// 用法:node scripts/build-sample.mjs [--force]
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const APP_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REPO_DIR = path.resolve(APP_DIR, '..');
const OUT = path.join(REPO_DIR, 'tools', 'sample-project');
const FFMPEG = path.join(REPO_DIR, 'tools', 'ffmpeg', 'bin', 'ffmpeg.exe');

const MARKER = path.join(OUT, '.ready');
const force = process.argv.includes('--force');

if (!fs.existsSync(FFMPEG)) {
  console.error('[sample] 找不到自带 ffmpeg:' + FFMPEG);
  process.exit(1);
}
if (fs.existsSync(MARKER) && !force) {
  console.log('[sample] 已存在,跳过(重建加 --force):' + OUT);
  process.exit(0);
}

/** 四段素材:不同底色 + 大号序号(无字体依赖,用 drawbox 拼出计数条) */
const CLIPS = [
  { name: '01.mp4', color: '0x2f4858', accent: '0xf6ae2d', label: 'ep01' },
  { name: '02.mp4', color: '0x33658a', accent: '0xf26419', label: 'ep02' },
  { name: '03.mp4', color: '0x86bbd8', accent: '0x2f4858', label: 'ep03' },
  { name: '04.mp4', color: '0x758e4f', accent: '0xffffff', label: 'ep04' },
];

const run = (args) => {
  const result = spawnSync(FFMPEG, args, { encoding: 'utf-8' });
  if (result.status !== 0) {
    console.error((result.stderr || '').split('\n').slice(-8).join('\n'));
    throw new Error('ffmpeg 失败:' + args.join(' '));
  }
};

const makeClip = (dir, file, { color, accent }, seconds) => {
  const target = path.join(dir, file);
  // 纯色底 + 底部色条 + 低频测试音,保证有音频轨(产线按音轨做响度对齐)
  run([
    '-y', '-f', 'lavfi', '-i', `color=c=${color}:s=720x1280:r=30:d=${seconds}`,
    '-f', 'lavfi', '-i', `sine=frequency=220:duration=${seconds}:sample_rate=48000`,
    '-vf', `drawbox=x=0:y=1100:w=720:h=180:color=${accent}@0.9:t=fill`,
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '30', '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-b:a', '64k', '-shortest', target,
  ]);
  return target;
};

fs.rmSync(OUT, { recursive: true, force: true });
const material = path.join(OUT, '素材');
const ending = path.join(OUT, '片尾');
fs.mkdirSync(material, { recursive: true });
fs.mkdirSync(ending, { recursive: true });

console.log('[sample] 生成 4 段示例素材…');
CLIPS.forEach((clip) => makeClip(material, clip.name, clip, 5));
console.log('[sample] 生成片尾…');
makeClip(ending, 'ending.mp4', { color: '0x1f2933', accent: '0xf6ae2d' }, 3);

fs.writeFileSync(path.join(OUT, '说明.txt'), [
  '幕析 · 示例项目',
  '',
  '这是给新用户练手用的一小段真素材(4 段正片 + 1 段片尾),可以直接跑一遍完整流程:',
  '  1. 在首启向导第 2 步,或设置 → 新手 → 素材目录,选本目录下的「素材」文件夹',
  '  2. 片尾目录选「片尾」文件夹',
  '  3. 回开始页点一键出片',
  '',
  '示例素材是脚本生成的纯色画面,只为验证流程能跑通;画面不会好看,这很正常。',
  '换成自己的素材时,把上面两个目录改掉即可。',
  '',
  '重新生成:node app/scripts/build-sample.mjs --force',
].join('\r\n'), 'utf-8');

fs.writeFileSync(MARKER, new Date().toISOString(), 'utf-8');
const size = fs.readdirSync(material).concat(fs.readdirSync(ending))
  .reduce((sum, name) => {
    const dir = fs.existsSync(path.join(material, name)) ? material : ending;
    return sum + fs.statSync(path.join(dir, name)).size;
  }, 0);
console.log(`[sample] 完成:${OUT}(${Math.round(size / 1024)}KB)`);
