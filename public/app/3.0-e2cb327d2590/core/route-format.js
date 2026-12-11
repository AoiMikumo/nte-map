// 工坊发布版本与线路表单规则；浏览器和检查工具共用。
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RouteFormat = factory();
})(typeof globalThis === 'object' ? globalThis : this, function () {
  'use strict';
  const VERSION = typeof HaitaPublic === 'undefined' ? '261210-v2.7.1' : HaitaPublic.version, NAME_LIMIT = 20;
  const nameLength = text => [...text].reduce((n, ch) => n + (/^[\u0020-\u007e\uff61-\uffdc\uffe8-\uffee]$/.test(ch) ? 1 : 2), 0);
  function nameError(name) {
    return nameLength(name) > NAME_LIMIT ? '线路名最多 20 个半宽字符（10 个汉字），请缩短名称' : '';
  }
  function authorError(value){
    const name=typeof value==='string'?value.trim():'';
    const length=nameLength(name);
    return length<3||length>16||/[\p{Cc}\p{Zl}\p{Zp}]/u.test(name)||!name.replace(/[\p{White_Space}\p{Default_Ignorable_Code_Point}]/gu,'')
      ? '请填写 3–16 个等效半角字符的二创作者名，汉字按 2 个计。' : '';
  }
  function normalizeTime(value) {
    const match = /^(\d{1,2}):(\d{2})$/.exec(value);
    if (!match || +match[1] > 23 || +match[2] > 59) throw new Error('首末车时间须为有效的时:分，例如 06:00');
    return match[1].padStart(2, '0') + ':' + match[2];
  }
  function timing(first, last) {
    return { 首班: normalizeTime(first), 末班: normalizeTime(last) };
  }
  function versionMessage(version) {
    return version === VERSION ? '' : '设计来自' + (version ? '工坊 ' + version : '未标注版本的工坊') + '，当前工坊为 ' + VERSION + '。兼容性按文件格式和海塔地图数据版本判断。';
  }
  return { VERSION, NAME_LIMIT, nameLength, nameError, authorError, timing, versionMessage };
});
