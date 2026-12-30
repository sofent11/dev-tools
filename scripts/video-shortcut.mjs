import { createHash, randomUUID } from 'node:crypto';

export const defaultWorkerEndpoint = 'https://api-dev.sopace.top';
export const shortcutName = '视频下载解析器';
export const shortcutFilename = 'video-catch-default-worker.shortcut';

const objectReplacement = '\ufffc';

const attachment = Value => ({ WFSerializationType: 'WFTextTokenAttachment', Value });
const input = attachment({ Type: 'ExtensionInput' });
const repeatItem = attachment({ Type: 'Variable', VariableName: 'Repeat Item' });
const httpUrl = 'https?://(?![^/?#\\s]*@)[^/?#\\s]\\S*';

function asType(variable, itemClass, property) {
  const aggrandizements = [{ Type: 'WFCoercionVariableAggrandizement', CoercionItemClass: itemClass }];
  if (property) aggrandizements.push({ Type: 'WFPropertyVariableAggrandizement', PropertyName: property });
  return attachment({ ...variable.Value, Aggrandizements: aggrandizements });
}

function text(...parts) {
  let string = '';
  const attachmentsByRange = {};
  for (const part of parts) {
    if (typeof part === 'string') string += part;
    else {
      attachmentsByRange['{' + string.length + ', 1}'] = part.Value;
      string += objectReplacement;
    }
  }
  return { WFSerializationType: 'WFTextTokenString', Value: { string, attachmentsByRange } };
}

const fields = entries => ({
  WFSerializationType: 'WFDictionaryFieldValue',
  Value: {
    WFDictionaryFieldValueItems: Object.entries(entries).map(([key, value]) => ({
      WFItemType: 0,
      WFKey: text(key),
      WFValue: text(value),
    })),
  },
});

// The shared URL and each dictionary value must be explicitly bound. Signing
// validates the archive but does not connect placeholder inputs for Shortcuts.
export function createVideoShortcut(endpoint = defaultWorkerEndpoint, uuid = randomUUID) {
  const actions = [];
  function add(identifier, parameters = {}, outputName) {
    const params = { ...parameters };
    actions.push({
      WFWorkflowActionIdentifier: 'is.workflow.actions.' + identifier,
      WFWorkflowActionParameters: params,
    });
    if (!outputName) return;
    params.UUID = uuid().toUpperCase();
    params.CustomOutputName = outputName;
    return attachment({ Type: 'ActionOutput', OutputName: outputName, OutputUUID: params.UUID });
  }
  const condition = (value, operator = 100) => ({
    WFInput: { Type: 'Variable', Variable: value },
    WFCondition: operator, // 100 = has any value, 101 = has no value
  });
  function branch(predicate, whenTrue, whenFalse, result) {
    const group = { GroupingIdentifier: uuid().toUpperCase() };
    add('conditional', { ...group, WFControlFlowMode: 0, ...predicate });
    whenTrue();
    if (whenFalse) {
      add('conditional', { ...group, WFControlFlowMode: 1 });
      whenFalse();
    }
    return add('conditional', { ...group, WFControlFlowMode: 2 }, result);
  }
  function finish(title, message) {
    add('alert', {
      WFAlertActionTitle: title,
      WFAlertActionMessage: message,
      WFAlertActionCancelButtonShown: false,
    });
    add('exit');
  }
  const get = (dictionary, key, name) => add('getvalueforkey', {
    WFInput: dictionary, WFGetDictionaryValueType: 'Value', WFDictionaryKey: key,
  }, name);
  const match = (value, pattern, name) => add('text.match', {
    text: value, WFMatchTextPattern: pattern, WFMatchTextCaseSensitive: false,
  }, name);
  const urls = (value, name) => add('detect.link', { WFInput: text(value) }, name);

  add('comment', { WFCommentActionText:
    '从分享表单接收网页、链接或文字。直接运行可粘贴链接。MP4、MOV、M4V 直链在本机下载，网页链接发送到 ' + endpoint + ' 解析。' });
  const links = branch(condition(input), () => {
    urls(input, '分享中的链接');
  }, () => {
    const pasted = add('ask', {
      WFAskActionPrompt: '粘贴视频页面链接或分享文字', WFInputType: 'Text', WFAllowsMultilineText: true,
    }, '粘贴内容');
    urls(pasted, '粘贴内容中的链接');
  }, '输入链接');
  const first = add('getitemfromlist', { WFInput: links, WFItemSpecifier: 'First Item' }, '第一个链接');
  const webUrl = match(text(first), '^' + httpUrl + '$', '网页地址');
  branch(condition(webUrl, 101), () => finish('没有可用链接', '请从 Safari 分享视频页面，或粘贴包含公开 HTTP 或 HTTPS 链接的文字。'));

  // Only inspect the path for a file extension. Always request the original
  // URL so that signed parameters survive extraction and download unchanged.
  const path = add('geturlcomponent', { WFURL: text(first), WFURLComponent: 'Path' }, '链接路径');
  const direct = match(text(path), '(?<=\\.)(?:mp4|mov|m4v)$', '直链格式');
  const formats = branch(condition(direct), () => {
    add('dictionary', { WFItems: fields({ url: first, format: direct }) }, '直链资源');
  }, () => {
    const response = add('downloadurl', {
      WFURL: endpoint + '/api/extract',
      WFHTTPMethod: 'POST', WFHTTPBodyType: 'JSON', WFJSONValues: fields({ url: first }),
    }, '解析响应');
    const dictionary = add('detect.dictionary', { WFInput: response }, '解析结果');
    const error = get(dictionary, 'error', '解析错误');
    branch(condition(error), () => finish('视频解析失败', text('请检查页面是否公开，或尝试直接分享视频文件链接。\n\n', error)));
    get(dictionary, 'formats', '网页资源');
  }, '候选资源');

  const loop = { GroupingIdentifier: uuid().toUpperCase() };
  add('repeat.each', { ...loop, WFControlFlowMode: 0, WFInput: formats });
  const url = get(repeatItem, 'url', '资源地址');
  const format = get(repeatItem, 'format', '视频格式');
  const videoOnly = get(repeatItem, 'videoOnly', '是否为分轨');
  // A DASH video track can be reported as mp4. Check both its metadata and
  // the URL path, leaving the original signed query string untouched.
  const unsupported = '(?![^?#]*\\.(?:m3u8|mpd|m4s|ts|webm|gif|jpe?g|png|webp)(?:[?#]|$))';
  const usable = match(text(format, '|', videoOnly, '|', url),
    '^(?:mp4|mov|m4v)\\|(?:0|false|否)?\\|' + unsupported + httpUrl + '$', '可保存的视频');
  branch(condition(usable), () => {
    const referer = get(repeatItem, 'referer', '来源页');
    const validReferer = match(text(referer), '^' + httpUrl + '$', '来源地址');
    const video = branch(condition(validReferer), () => {
      add('downloadurl', {
        WFURL: text(url), WFHTTPMethod: 'GET', ShowHeaders: true,
        WFHTTPHeaders: fields({ Referer: referer }),
      }, '带来源的视频');
    }, () => {
      add('downloadurl', { WFURL: text(url), WFHTTPMethod: 'GET' }, '下载的视频');
    }, '视频文件');
    // An extensionless octet-stream needs a filename for Photos. A server can
    // also return HTML or an image with status 200. Check the actual media
    // duration before saving and try the next candidate if this one is empty.
    const file = add('setitemname', {
      WFInput: asType(video, 'WFGenericFileContentItem'),
      WFName: text('视频.', format), WFDontIncludeFileExtension: false,
    }, '待保存文件');
    const duration = asType(file, 'WFAVAssetContentItem', 'Duration');
    branch({
      ...condition(duration, 2), // greater than, including sub-second clips
      WFDuration: { WFSerializationType: 'WFQuantityFieldValue', Value: { Magnitude: 0, Unit: 'sec' } },
    }, () => {
      const saved = add('savetocameraroll', { WFInput: file }, '已保存的视频');
      // A system notification can fail after a successful save if the user
      // declined notifications. An in-workflow alert needs no extra access.
      branch(condition(saved),
        () => finish('视频已保存到相册', '在“照片”的图库中选择“按最近添加排序”，即可找到刚保存的视频。'),
        () => finish('未能保存视频', '请允许快捷指令添加照片，并检查设备剩余空间和视频格式。'));
    });
  });
  add('repeat.each', { ...loop, WFControlFlowMode: 2 });
  finish('没有可保存的视频', '链接可能已失效，或页面只提供图片、播放列表或分轨视频。请重新分享可公开播放的 MP4、MOV 或 M4V 视频。');

  return {
    WFWorkflowClientVersion: '3100.0.4',
    WFWorkflowClientRelease: '6.0',
    WFWorkflowHasShortcutInputVariables: true,
    WFWorkflowHasOutputFallback: false,
    WFWorkflowIcon: { WFWorkflowIconStartColor: 4274264319, WFWorkflowIconGlyphNumber: 59719 },
    WFWorkflowImportQuestions: [],
    WFWorkflowMinimumClientVersion: 900,
    WFWorkflowMinimumClientVersionString: '900',
    WFWorkflowName: shortcutName,
    WFWorkflowTypes: ['ActionExtension'],
    WFWorkflowInputContentItemClasses: ['WFSafariWebPageContentItem', 'WFURLContentItem', 'WFStringContentItem', 'WFRichTextContentItem'],
    WFWorkflowOutputContentItemClasses: [],
    WFWorkflowActions: actions,
  };
}

// Let CI check both the signed download and its source on non-Apple hosts.
export function shortcutManifest(signedFile) {
  let sequence = 0;
  const template = createVideoShortcut(defaultWorkerEndpoint, () => String(++sequence));
  const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
  return {
    name: shortcutName, filename: shortcutFilename, workerEndpoint: defaultWorkerEndpoint,
    templateSha256: sha256(JSON.stringify(template)), sha256: sha256(signedFile),
  };
}
