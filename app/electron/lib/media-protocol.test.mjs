import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const require = createRequire(import.meta.url);
// 纯 node 模块:不允许 import electron(main.cjs 负责接线,protocol.handle 不在本文件测)
const mediaProtocol = require('./media-protocol.cjs');

const {
  normalizeMediaPath,
  isAllowedMediaPath,
  buildMediaUrl,
  decodeMediaUrl,
  guessContentTypeFromPath,
  _internals,
} = mediaProtocol;

const isWin = process.platform === 'win32';
const tmpDrive = isWin ? path.parse(os.tmpdir()).root.slice(0, 2).toLowerCase() : 'c:';
/** 与本机盘符必然不同的盘,用来测「换盘拒绝」 */
const otherDrive = tmpDrive === 'q:' ? 'r:' : 'q:';
const lowerDrive = tmpDrive.toLowerCase();

/** 盘符折叠(与 normalizeMediaPath 的输出约定一致),用于和 fs.realpathSync 的原生大小写对齐 */
const foldDrive = (p) => String(p).replace(/^([A-Za-z]:)/, (m) => m.toLowerCase());

/** 把绝对路径各段 encodeURIComponent 后用反斜杠拼回(模拟渲染层传来的「URL 编码过的中文路径」) */
const encodeSegments = (p) => p.split(/[\\/]/).map((seg) => encodeURIComponent(seg)).join('\\');

// ---- 共享 tmp 夹具:realpath / root 本身 / 前缀欺骗都要真实盘上结构 ----
let tmpBase = '';
beforeEach(() => {
  tmpBase = fs.mkdtempSync(path.join(os.tmpdir(), 'muxi-media-'));
});
afterEach(() => {
  fs.rmSync(tmpBase, { recursive: true, force: true });
});

describe('normalizeMediaPath', () => {
  it('URI 编码的中文路径被解码', { skip: !isWin }, () => {
    const input = `${lowerDrive}\\%E7%B4%A0%E6%9D%90\\%E7%AC%AC01%E9%9B%86.mp4`;
    assert.equal(normalizeMediaPath(input), `${lowerDrive}\\素材\\第01集.mp4`);
  });

  it('path.resolve 折叠 `..` 段(lexical)', { skip: !isWin }, () => {
    const input = `${lowerDrive}\\material\\..\\system32\\x.mp4`;
    assert.equal(normalizeMediaPath(input), `${lowerDrive}\\system32\\x.mp4`);
  });

  it('盘符统一小写(Windows 不区分大小写),路径其余部分保持原样', { skip: !isWin }, () => {
    const input = `${tmpDrive.toUpperCase()}\\Material\\Ep01.mp4`;
    assert.equal(normalizeMediaPath(input), `${lowerDrive}\\Material\\Ep01.mp4`);
  });

  it('路径不存在时保留 lexical 解析结果(尽力 realpath,不抛)', { skip: !isWin }, () => {
    const input = `${lowerDrive}\\no-such-dir-xyz-123\\a b.mp4`;
    assert.equal(normalizeMediaPath(input), `${lowerDrive}\\no-such-dir-xyz-123\\a b.mp4`);
  });

  it('空串 / 纯空白 / 非字符串 → 空串', () => {
    assert.equal(normalizeMediaPath(''), '');
    assert.equal(normalizeMediaPath('   '), '');
    assert.equal(normalizeMediaPath(null), '');
    assert.equal(normalizeMediaPath(42), '');
  });

  it('真实路径存在时走 realpath:普通目录下文件按磁盘真实路径返回', () => {
    const dir = path.join(tmpBase, 'plain');
    fs.mkdirSync(dir);
    const file = path.join(dir, 'ep.mp4');
    fs.writeFileSync(file, 'x');
    assert.equal(
      normalizeMediaPath(file),
      foldDrive(fs.realpathSync(file)),
    );
  });

  it('存在 junction/symlink 时解析到真实目标(而非链接路径)', () => {
    const realDir = path.join(tmpBase, 'real');
    const linkDir = path.join(tmpBase, 'link');
    fs.mkdirSync(realDir);
    fs.writeFileSync(path.join(realDir, 'ep.mp4'), 'x');
    fs.symlinkSync(realDir, linkDir, isWin ? 'junction' : 'dir');

    const viaLink = path.join(linkDir, 'ep.mp4');
    const result = normalizeMediaPath(viaLink);
    assert.equal(result, foldDrive(fs.realpathSync(viaLink)));
    // 证明真的解析了:结果不应停留在链接路径上
    assert.notEqual(result, foldDrive(viaLink));
    assert.ok(result.startsWith(foldDrive(realDir)));
  });
});

describe('isAllowedMediaPath', () => {
  // ---- 放行矩阵 ----
  it('root 内文件放行,normalized 为 realpath 归一结果', () => {
    const material = path.join(tmpBase, 'material');
    fs.mkdirSync(material);
    const file = path.join(material, 'ep01.mp4');
    fs.writeFileSync(file, 'x');

    const result = isAllowedMediaPath(file, [material]);
    assert.deepEqual(result, { ok: true, normalized: foldDrive(fs.realpathSync(file)) });
  });

  it('root 本身放行(=== 某 root)', () => {
    const material = path.join(tmpBase, 'material');
    fs.mkdirSync(material);
    assert.equal(isAllowedMediaPath(material, [material]).ok, true);
  });

  it('大小写盘符差异放行(Windows 不区分大小写)', { skip: !isWin }, () => {
    const roots = [`${lowerDrive}\\material`];
    assert.equal(isAllowedMediaPath(`${tmpDrive.toUpperCase()}\\material\\ep.mp4`, roots).ok, true);
    // 路径中段大小写差异同样放行(win32 比较整体不区分大小写)
    assert.equal(isAllowedMediaPath(`${lowerDrive}\\Material\\EP01.MP4`, roots).ok, true);
  });

  it('URL 编码过的中文路径放行(root 内)', { skip: !isWin }, () => {
    const roots = [`${lowerDrive}\\素材`];
    const encoded = encodeSegments(`${lowerDrive}\\素材\\第01集.mp4`);
    const result = isAllowedMediaPath(encoded, roots);
    assert.equal(result.ok, true);
    assert.equal(result.normalized, `${lowerDrive}\\素材\\第01集.mp4`);
  });

  // ---- 拒绝矩阵 ----
  it('root 外路径拒绝(outside-roots)', () => {
    const material = path.join(tmpBase, 'material');
    fs.mkdirSync(material);
    const result = isAllowedMediaPath(path.join(tmpBase, 'elsewhere', 'x.mp4'), [material]);
    assert.equal(result.ok, false);
    assert.equal(result.reason, 'outside-roots');
  });

  it('`..` 穿越拒绝(C:\\material\\..\\system32\\x.mp4)', { skip: !isWin }, () => {
    const roots = [`${lowerDrive}\\material`];
    const result = isAllowedMediaPath(`${lowerDrive}\\material\\..\\system32\\x.mp4`, roots);
    assert.equal(result.ok, false);
    assert.equal(result.reason, 'traversal');
  });

  it('编码后的 %2e%2e 同样拒绝(URL 编码绕过)', { skip: !isWin }, () => {
    const roots = [`${lowerDrive}\\material`];
    const result = isAllowedMediaPath(`${lowerDrive}\\material\\%2e%2e\\system32\\x.mp4`, roots);
    assert.equal(result.ok, false);
    assert.equal(result.reason, 'traversal');
  });

  it('另一盘符拒绝(drive-mismatch)', { skip: !isWin }, () => {
    const roots = [`${lowerDrive}\\material`];
    const result = isAllowedMediaPath(`${otherDrive.toUpperCase()}\\material\\x.mp4`, roots);
    assert.equal(result.ok, false);
    assert.equal(result.reason, 'drive-mismatch');
  });

  it('空 roots 拒绝(empty-roots)', () => {
    assert.equal(isAllowedMediaPath(path.join(tmpBase, 'x.mp4'), []).reason, 'empty-roots');
    assert.equal(isAllowedMediaPath(path.join(tmpBase, 'x.mp4'), undefined).reason, 'empty-roots');
  });

  it('空串 / 非字符串路径拒绝(empty-path)', () => {
    assert.equal(isAllowedMediaPath('', [tmpBase]).reason, 'empty-path');
    assert.equal(isAllowedMediaPath('   ', [tmpBase]).reason, 'empty-path');
    assert.equal(isAllowedMediaPath(null, [tmpBase]).reason, 'empty-path');
  });

  it('root 相邻前缀欺骗拒绝(material-evil vs material)', () => {
    const material = path.join(tmpBase, 'material');
    fs.mkdirSync(material);
    fs.mkdirSync(path.join(tmpBase, 'material-evil'));
    const result = isAllowedMediaPath(path.join(tmpBase, 'material-evil', 'x.mp4'), [material]);
    assert.equal(result.ok, false);
    assert.equal(result.reason, 'outside-roots');
  });
});

describe('buildMediaUrl / decodeMediaUrl(media:// URL 契约)', () => {
  it('Windows 路径 → 媒体 URL:media:/// + 盘符段 + 各段 encodeURIComponent 用 / 连接', () => {
    // 契约锁死:media:///C%3A/<段>/<段>,盘符冒号编码为 %3A,空格 %20,中文按 UTF-8 百分号编码
    assert.equal(
      buildMediaUrl('C:\\素材\\ep 01.mp4'),
      'media:///C%3A/%E7%B4%A0%E6%9D%90/ep%2001.mp4',
    );
  });

  it('decodeMediaUrl 是 buildMediaUrl 的逆(中文 + 空格 + C 盘)', () => {
    const p = 'C:\\素材\\ep 01.mp4';
    assert.equal(decodeMediaUrl(buildMediaUrl(p)), p);
  });

  it('往返一致:特殊字符(% # ?)与多组路径', () => {
    const cases = [
      'C:\\a\\b c\\第 2 集-final.mp4',
      'C:\\',
      'D:\\x\\y\\100%\\a#b&c?q.mp4',
      '/data/films/ep 1.mp4',
    ];
    for (const p of cases) {
      assert.equal(decodeMediaUrl(buildMediaUrl(p)), p, `往返失败: ${p}`);
    }
  });

  it('posix 绝对路径由 media:/// 的第三个斜杠承担根', () => {
    assert.equal(buildMediaUrl('/data/films/x.mp4'), 'media:///data/films/x.mp4');
    assert.equal(decodeMediaUrl('media:///data/films/x.mp4'), '/data/films/x.mp4');
  });

  it('decodeMediaUrl 兼容 URL 规范化后盘符 %3A → : 的变体(Chromium 行为)', () => {
    assert.equal(decodeMediaUrl('media:///C:/a%20b.mp4'), 'C:\\a b.mp4');
  });

  it('decodeMediaUrl:非 media:/// 前缀 / 空路径 / 非法百分号 → 空串', () => {
    assert.equal(decodeMediaUrl('http://localhost:3000/a.mp4'), '');
    assert.equal(decodeMediaUrl('file:///C:/a.mp4'), '');
    assert.equal(decodeMediaUrl('media:///'), '');
    assert.equal(decodeMediaUrl('media:///%FF.mp4'), '');
    assert.equal(decodeMediaUrl(''), '');
  });

  it('_internals 暴露给测试的内部件存在(解码尽力 / .. 段识别 / 盘符提取)', () => {
    assert.equal(typeof _internals.decodeEncodedPath, 'function');
    assert.equal(_internals.decodeEncodedPath('%E7%B4%A0%E6%9D%90'), '素材');
    // 含裸 % 的真实路径解码失败 → 按原文返回(尽力,不抛)
    assert.equal(_internals.decodeEncodedPath('C:\\100%素材\\x.mp4'), 'C:\\100%素材\\x.mp4');
    assert.equal(_internals.hasDotDotSegment('C:\\a\\..\\b'), true);
    assert.equal(_internals.hasDotDotSegment('C:\\a\\b'), false);
    assert.equal(_internals.hasDotDotSegment('/a/../b'), true);
    assert.equal(_internals.driveOf('C:\\x\\y'), 'c:');
    assert.equal(_internals.driveOf('/data/x'), '');
  });
});

describe('guessContentTypeFromPath', () => {
  it('mp4 / webm / mkv 常见类型映射', () => {
    assert.equal(guessContentTypeFromPath('C:\\a\\ep.mp4'), 'video/mp4');
    assert.equal(guessContentTypeFromPath('C:\\a\\ep.webm'), 'video/webm');
    assert.equal(guessContentTypeFromPath('C:\\a\\ep.mkv'), 'video/x-matroska');
  });

  it('扩展名大小写不敏感', () => {
    assert.equal(guessContentTypeFromPath('C:\\a\\EP.MP4'), 'video/mp4');
    assert.equal(guessContentTypeFromPath('C:\\a\\EP.MOV'), 'video/quicktime');
  });

  it('未知扩展 → application/octet-stream', () => {
    assert.equal(guessContentTypeFromPath('C:\\a\\ep.xyz'), 'application/octet-stream');
    assert.equal(guessContentTypeFromPath('C:\\a\\noext'), 'application/octet-stream');
  });
});
