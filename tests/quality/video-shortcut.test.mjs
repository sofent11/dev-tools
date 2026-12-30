// @vitest-environment node
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createVideoShortcut, shortcutFilename, shortcutManifest } from '../../scripts/video-shortcut.mjs';

const shortcut = createVideoShortcut();
const actions = shortcut.WFWorkflowActions.map(action => ({
  id: action.WFWorkflowActionIdentifier.replace('is.workflow.actions.', ''),
  ...action.WFWorkflowActionParameters,
}));
const all = id => actions.filter(action => action.id === id);
const output = name => actions.find(action => action.CustomOutputName === name);

// Shortcuts uses different serialization for a text field and a variable picker.
// In a text field each U+FFFC must point at the intended variable by UTF-16 offset.
function render(token, values = {}) {
  expect(token.WFSerializationType).toBe('WFTextTokenString');
  const { string, attachmentsByRange } = token.Value;
  return string.replace(/\uFFFC/g, (_, index) => {
    const variable = attachmentsByRange['{' + index + ', 1}'];
    if (variable.Type === 'ExtensionInput') return 'SHARE';
    expect(variable.Type).toBe('ActionOutput');
    expect(variable.OutputUUID).toBe(output(variable.OutputName).UUID);
    return values[variable.OutputName] ?? variable.OutputName;
  });
}

function dictionary(field) {
  expect(field.WFSerializationType).toBe('WFDictionaryFieldValue');
  return Object.fromEntries(field.Value.WFDictionaryFieldValueItems.map(item => [render(item.WFKey), render(item.WFValue)]));
}

function match(name, values) {
  const action = output(name);
  const regex = new RegExp(action.WFMatchTextPattern, action.WFMatchTextCaseSensitive ? '' : 'i');
  return render(action.text, values).match(regex)?.[0];
}

describe('video download shortcut', () => {
  it('ships the signed archive matching the current template and public Worker', () => {
    const archive = readFileSync('public/shortcuts/' + shortcutFilename);
    expect(archive.subarray(0, 4).toString()).toBe('AEA1');
    const release = JSON.parse(readFileSync('src/video-shortcut.json', 'utf8'));
    expect(release, 'Run npm run build:shortcut on macOS after changing the workflow').toEqual(shortcutManifest(archive));
  });

  it('connects both the share sheet and a manual paste to the URL extractor', () => {
    expect(shortcut.WFWorkflowHasShortcutInputVariables).toBe(true);
    expect(shortcut.WFWorkflowTypes).toContain('ActionExtension');
    expect(shortcut.WFWorkflowInputContentItemClasses).toEqual(expect.arrayContaining([
      'WFURLContentItem', 'WFSafariWebPageContentItem', 'WFStringContentItem',
    ]));
    expect(all('detect.link').map(action => render(action.WFInput))).toEqual(['SHARE', '粘贴内容']);
    expect(output('粘贴内容').id).toBe('ask');
    expect(output('第一个链接').WFInput.Value.OutputUUID).toBe(output('输入链接').UUID);
    expect(render(output('链接路径').WFURL)).toBe('第一个链接');
    expect(output('链接路径').WFURLComponent).toBe('Path');
    for (const url of ['', 'not-a-link', 'file:///tmp/test.mp4', 'https://user:pass@host/clip']) {
      expect(match('网页地址', { 第一个链接: url })).toBeUndefined();
    }
    expect(match('直链格式', { 链接路径: '/media/clip.MOV' })).toBe('MOV');
    expect(match('直链格式', { 链接路径: '/media/clip.mp4/watch' })).toBeUndefined();
  });

  it('posts the original page link as JSON and binds the exact download URL and optional Referer', () => {
    const url = 'https://cdn.example.com/video.mp4?a=1&token=abc%2F%2B%3D+2';
    expect(match('网页地址', { 第一个链接: url })).toBe(url);
    expect(dictionary(output('直链资源').WFItems)).toEqual({ url: '第一个链接', format: '直链格式' });
    const post = output('解析响应');
    expect(post).toMatchObject({ WFHTTPMethod: 'POST', WFHTTPBodyType: 'JSON', WFURL: 'https://api-dev.sopace.top/api/extract' });
    expect(dictionary(post.WFJSONValues)).toEqual({ url: '第一个链接' });
    expect(output('解析结果').WFInput.Value.OutputUUID).toBe(post.UUID);
    expect(output('网页资源').WFDictionaryKey).toBe('formats');
    expect(all('repeat.each')[0].WFInput.Value.OutputUUID).toBe(output('候选资源').UUID);
    const downloads = all('downloadurl').filter(action => action.WFHTTPMethod === 'GET');
    expect(downloads.map(action => render(action.WFURL, { 资源地址: url }))).toEqual([url, url]);
    expect(dictionary(downloads[0].WFHTTPHeaders)).toEqual({ Referer: '来源页' });
    expect(downloads[1].WFHTTPHeaders).toBeUndefined();
    expect(match('来源地址', { 来源页: 'https://example.com/\r\nOther: value' })).toBeUndefined();
  });

  it.each([
    ['jpg', '', 'thumbnail.jpg', false],
    ['m3u8', '', 'live.m3u8', false],
    ['mp4', '', 'master.m3u8?sig=abc', false],
    ['mp4', '', 'clip.m4s', false],
    ['mp4', 'true', 'video.mp4', false],
    ['mp4', '1', 'video.mp4', false],
    ['mp4', '', 'asset?token=1&signature=x%2By', true],
    ['mov', '', 'original.mov', true],
    ['m4v', 'false', 'holiday.m4v', true],
  ])('filters %s videoOnly=%s path=%s', (format, videoOnly, path, allowed) => {
    const candidate = match('可保存的视频', { 视频格式: format, 是否为分轨: videoOnly, 资源地址: 'https://cdn.example.com/' + path });
    expect(Boolean(candidate)).toBe(allowed);
  });

  it('checks duration before saving and confirms the Photos result without notification permission', () => {
    const file = output('待保存文件');
    expect(file.WFInput.Value.OutputUUID).toBe(output('视频文件').UUID);
    expect(render(file.WFName, { 视频格式: 'mp4' })).toBe('视频.mp4');
    const saved = output('已保存的视频');
    expect(saved.WFInput.Value.OutputUUID).toBe(file.UUID);
    expect(saved.WFCameraRollSelectedGroup).toBeUndefined();
    const guard = actions[actions.indexOf(saved) - 1];
    expect(guard).toMatchObject({
      id: 'conditional', WFControlFlowMode: 0, WFCondition: 2,
      WFDuration: { Value: { Magnitude: 0, Unit: 'sec' } },
      WFInput: { Variable: { Value: { OutputUUID: file.UUID, Aggrandizements: [
        { CoercionItemClass: 'WFAVAssetContentItem' }, { PropertyName: 'Duration' },
      ] } } },
    });
    expect(all('notification')).toHaveLength(0);
    const confirmation = all('alert').find(action => action.WFAlertActionTitle === '视频已保存到相册');
    expect(confirmation).toMatchObject({ WFAlertActionCancelButtonShown: false });
    expect(actions[actions.indexOf(confirmation) - 1]).toMatchObject({
      id: 'conditional', WFControlFlowMode: 0, WFCondition: 100,
      WFInput: { Variable: { Value: { OutputUUID: saved.UUID } } },
    });
    for (const alert of all('alert')) expect(actions[actions.indexOf(alert) + 1].id).toBe('exit');
  });
});
