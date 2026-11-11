#!/usr/bin/env node
'use strict';
// build-sample.mjs — 生成内置示例项目(tools/sample-project)。
//
// 为什么需要:首启向导要让用户「不准备素材也能先看一遍完整流程」(审计 audit-10)。
// 示例必须是真的可跑的短视频,不能是占位文件 —— 产线会 ffprobe 实测、OCR 找字幕、
// 建真实剪映草稿。这里用自带 ffmpeg 现生成 4 段 1080x1920 的纯色+计数画面和 1 段片尾,
// 体积几百 KB,随包进 app-root/tools/sample-project。
//
// 用法:node scripts/build-sample.mjs [--force]
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import os from 'node:os';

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

/** 四段素材:不同底色 + 底部色条内烧录字幕(产线 OCR 靠字幕定位台词,无字跑不通) */
const CLIPS = [
  { name: '01.mp4', color: '0x2f4858', accent: '0xf6ae2d', subs: ['你以为我会跪着求你吗', '没想到她竟然是总裁的女儿'] },
  { name: '02.mp4', color: '0x33658a', accent: '0xf26419', subs: ['真相终于揭穿他被打脸了', '别高兴得太早明天就收购'] },
  { name: '03.mp4', color: '0x86bbd8', accent: '0x2f4858', subs: ['凭什么开除我证据呢', '原来这一切都是他的阴谋'] },
  { name: '04.mp4', color: '0x758e4f', accent: '0xffffff', subs: ['等等还没完反转才刚开始', '最后拼上片尾下集更精彩'] },
];
const FONT_FILE = ['C:/Windows/Fonts/msyh.ttc', 'C:/Windows/Fonts/simhei.ttf'].find((p) => fs.existsSync(p)) || '';
// drawtext 的 text= 内联中文在 Windows 命令行会丢编码(渲染成“豆腐块”),字幕文本一律走 textfile 文件(UTF-8)。
const SUB_TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'muxi-sample-subs-'));

const run = (args, cwd) => {
  const result = spawnSync(FFMPEG, args, { encoding: 'utf-8', cwd });
  if (result.status !== 0) {
    console.error((result.stderr || '').split('\n').slice(-8).join('\n'));
    throw new Error('ffmpeg 失败:' + args.join(' '));
  }
};

/** 字幕烧录滤镜:每句占一段等宽时间窗,写在底部色条上(产线 OCR 就在这条带里找台词) */
const subtitleFilters = (subs, seconds, prefix) => {
  if (!FONT_FILE || !subs || !subs.length) return '';
  const win = seconds / subs.length;
  const fontPath = FONT_FILE.replace(':', '\\:');
  return subs.map((text, i) => {
    const from = (i * win + 0.2).toFixed(2);
    const to = ((i + 1) * win - 0.2).toFixed(2);
    const textFile = prefix + '-' + i + '.txt';
    fs.writeFileSync(path.join(SUB_TMP, textFile), text, 'utf-8');
    return 'drawtext=textfile=' + textFile +
      ':fontfile=' + fontPath +
      ':fontsize=58:fontcolor=white:borderw=4:bordercolor=black' +
      ':x=(w-text_w)/2:y=1300' +
      ":enable='between(t," + from + ',' + to + ")'";
  }).join(',');
};

const makeClip = (dir, file, { color, accent, subs }, seconds) => {
  const target = path.join(dir, file);
  // 纯色底 + 底部色条(带烧录字幕) + 低频测试音,保证有音频轨(产线按音轨做响度对齐)
  const boxFilter = `drawbox=x=0:y=1230:w=1080:h=210:color=${accent}@0.9:t=fill`;
  const subsVf = [boxFilter, subtitleFilters(subs, seconds, file.replace('.mp4', ''))].filter(Boolean).join(',');
  run([
    '-y', '-f', 'lavfi', '-i', `color=c=${color}:s=1080x1920:r=30:d=${seconds}`,
    '-f', 'lavfi', '-i', `sine=frequency=220:duration=${seconds}:sample_rate=48000`,
    // 音频做成 1s 通/0.8s 断的「说话」包络:产线找切点靠人声句(8% 分位+10dB),恒定音调会被判成纯 BGM 排不了条
  
    '-vf', subsVf,
    '-af', "volume='if(lt(mod(t,1.8),1.0),1,0)':eval=frame",
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '30', '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-b:a', '64k', '-shortest', target,
  ], SUB_TMP);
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
makeClip(ending, '1.mp4', { color: '0x1f2933', accent: '0xf6ae2d' }, 3);
fs.rmSync(SUB_TMP, { recursive: true, force: true });

fs.writeFileSync(path.join(OUT, '说明.txt'), [
  '幕析 · 示例项目',
  '',
  '这是给新用户练手用的一小段真素材(4 段正片 + 1 段片尾),可以直接跑一遍完整流程:',
  '  1. 在首启向导第 2 步,或设置 → 新手 → 素材目录,选本目录下的「素材」文件夹',
  '  2. 片尾目录选「片尾」文件夹',
  '  3. 回开始页点一键出片',
  '',
  '示例素材是脚本生成的纯色画面并烧了示例字幕,只为验证流程能跑通;画面不会好看,这很正常。',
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
