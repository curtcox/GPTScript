ace.define('ace/mode/gptscript_highlight_rules', ['require', 'exports', 'module', 'ace/lib/oop', 'ace/mode/text_highlight_rules'], function(require, exports, module) {
  'use strict';
  var oop = require('../lib/oop');
  var TextHighlightRules = require('./text_highlight_rules').TextHighlightRules;

  // Read when the editor first uses this mode, after src/gptscript-language.js has loaded.
  var Language = globalThis.GPTScriptLanguage;
  var directive = function() {
    var names = Array.prototype.map.call(arguments, Language.directivePattern).join('|');
    return '^((?:' + names + '))(\\s*:\\s*)';
  };

  var GPTScriptHighlightRules = function() {
    this.$rules = {
      start: [
        { token: 'keyword.operator.separator', regex: '^---\\s*$' },
        { token: 'meta.shebang', regex: '^#!.*$' },
        { token: 'comment.line.number-sign', regex: '^\\s*#.*$' },
        {
          token: ['keyword.control.directive', 'punctuation.separator', 'variable.parameter', 'punctuation.separator', 'string.unquoted'],
          regex: directive('pairs') + '(' + Language.PARAM_NAME + ')(\\s*:\\s*)(.*)$',
          caseInsensitive: true
        },
        {
          token: ['keyword.control.directive', 'punctuation.separator', 'constant.language.boolean'],
          regex: directive('boolean') + '(true|false)\\s*$',
          caseInsensitive: true
        },
        {
          token: ['keyword.control.directive', 'punctuation.separator', 'constant.numeric'],
          regex: directive('number') + '([0-9]+(?:\\.[0-9]+)?)\\s*$',
          caseInsensitive: true
        },
        {
          token: ['keyword.control.directive', 'punctuation.separator', 'support.function'],
          regex: directive('list') + '(.*)$',
          caseInsensitive: true
        },
        {
          token: ['keyword.control.directive', 'punctuation.separator', 'entity.name.function'],
          regex: directive('text', 'pairs') + '(.*)$',
          caseInsensitive: true
        },
        { token: 'variable.other.interpolation', regex: '\\$\\{' + Language.PARAM_NAME + '\\}' },
        { token: 'variable.other.interpolation', regex: '\\$' + Language.PARAM_NAME },
        { token: 'support.constant.sys', regex: '\\b' + Language.SYS_NAME }
      ]
    };
  };

  oop.inherits(GPTScriptHighlightRules, TextHighlightRules);
  exports.GPTScriptHighlightRules = GPTScriptHighlightRules;
});

ace.define('ace/mode/gptscript', ['require', 'exports', 'module', 'ace/lib/oop', 'ace/mode/text', 'ace/mode/gptscript_highlight_rules'], function(require, exports, module) {
  'use strict';
  var oop = require('../lib/oop');
  var TextMode = require('./text').Mode;
  var GPTScriptHighlightRules = require('./gptscript_highlight_rules').GPTScriptHighlightRules;

  var Mode = function() {
    this.HighlightRules = GPTScriptHighlightRules;
    this.$behaviour = this.$defaultBehaviour;
  };
  oop.inherits(Mode, TextMode);

  (function() {
    this.lineCommentStart = '#';
    this.$id = 'ace/mode/gptscript';
  }).call(Mode.prototype);

  exports.Mode = Mode;
});
