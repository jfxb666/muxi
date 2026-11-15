/**
 * W4.2 封面帧选择器:大字模板叠加纯逻辑测试(测试先行,node:test)。
 * 覆盖:模板表完整/未知模板回落/布局盒缺失拒绝/文本清洗(去话题)/文件名补零/
 * buildCoverPlan 成功路径与三类失败(无效序号/无帧/坏模板)。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  COVER_TEMPLATES,
  DEFAULT_TEMPLATE_ID,
  resolveTemplate,
  coverTexts,
  coverFileName,
  buildCoverPlan,
} from './cover-overlay.cjs';

test('模板表:三档模板,布局盒在 0~1 画布内且不越界', () => {
  const ids = Object.keys(COVER_TEMPLATES);
  assert.ok(ids.includes('title-top') && ids.includes('title-center') && ids.includes('title-bottom'));
  for (const template of Object.values(COVER_TEMPLATES)) {
    for (const box of [template.title, template.topics]) {
      assert.ok(box.x >= 0 && box.y >= 0, '左上角非负');
      assert.ok(box.x + box.w <= 1.0001, '宽不越右界');
      assert.ok(box.y + box.h <= 1.0001, '高不越下界');
    }
  }
});

test('resolveTemplate:未知 id 回落默认模板,合法 id 原样返回', () => {
  assert.equal(resolveTemplate('nope').id, DEFAULT_TEMPLATE_ID);
  assert.equal(resolveTemplate('title-bottom').id, 'title-bottom');
  assert.equal(resolveTemplate(undefined).id, DEFAULT_TEMPLATE_ID);
});

test('coverTexts:标题剥离话题标签,话题数组转 # 串', () => {
  const { titleText, topicText } = coverTexts({
    title: '剧名·钩子 3 #剧名 #短剧',
    topics: ['剧名', '短剧'],
  });
  assert.equal(titleText, '剧名·钩子 3');
  assert.equal(topicText, '#剧名 #短剧');
});

test('coverFileName:两位补零,非法序号回落 01', () => {
  assert.equal(coverFileName(7), '07_cover.png');
  assert.equal(coverFileName(0), '01_cover.png');
  assert.equal(coverFileName('x'), '01_cover.png');
});

test('buildCoverPlan:成功路径产出文件名/布局/文本/帧引用', () => {
  const plan = buildCoverPlan(
    { no: 3, title: '剧名·钩子 3 #剧名 #短剧', topics: ['剧名', '短剧'], startEpisode: 2 },
    { ok: true, url: 'data:image/png;base64,xxx', episode: 2 },
    'title-top',
  );
  assert.equal(plan.ok, true);
  assert.equal(plan.comboNo, 3);
  assert.equal(plan.fileName, '03_cover.png');
  assert.equal(plan.templateId, 'title-top');
  assert.equal(plan.titleText, '剧名·钩子 3');
  assert.equal(plan.topicText, '#剧名 #短剧');
  assert.equal(plan.episode, 2);
  assert.ok(plan.layout.title && plan.layout.topics);
});

test('buildCoverPlan:无可用帧拒绝(抽帧失败的组合不出封面)', () => {
  const plan = buildCoverPlan(
    { no: 1, title: 't', topics: [] },
    { ok: false, reason: '抽帧失败' },
    'title-center',
  );
  assert.equal(plan.ok, false);
  assert.ok(plan.reason.includes('抽帧'));
});

test('buildCoverPlan:组合序号无效拒绝', () => {
  const plan = buildCoverPlan({ no: 0, title: 't', topics: [] }, { ok: true, url: 'u' }, 'title-center');
  assert.equal(plan.ok, false);
  assert.ok(plan.reason.includes('序号'));
});

test('buildCoverPlan:未知模板回落默认,不阻断出封面', () => {
  const plan = buildCoverPlan(
    { no: 2, title: '标题', topics: ['短剧'] },
    { ok: true, url: 'u', episode: 1 },
    'ghost',
  );
  assert.equal(plan.ok, true);
  assert.equal(plan.templateId, DEFAULT_TEMPLATE_ID);
});
