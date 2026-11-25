#!/usr/bin/env node
// 금지패턴 검사 - 외부 의존성 없음.
// 사용: git diff --cached --name-only --diff-filter=ACM -z -- '*.js' '*.clx' | node .githooks/check-forbidden.js
// stdin 으로 NUL 구분 경로 목록을 받아, 이번 커밋에서 추가·변경된 줄만 검사한다.
// (기존 코드에 남아 있는 패턴은 막지 않는다)
//  - .js  : "화면 JS"(같은 이름의 .clx 가 인덱스에 있는 .js)만
//  - .clx : 전부
'use strict';
const { execFileSync } = require('child_process');

// ---- 화면 JS 금지패턴 - 늘리려면 여기에 추가한다 ----
const JS_RULES = [
  { name: 'eval 사용', re: /\beval\s*\(/ },
  { name: 'console 출력', re: /\bconsole\.(log|debug|info|warn|error|trace)\s*\(/ },
  { name: 'debugger 문', re: /\bdebugger\b/ },
  { name: 'alert 사용 (util.Msg 를 사용)', re: /(^|[^.\w])alert\s*\(/ },
  { name: '비밀번호 하드코딩', re: /\b\w*(password|passwd|pwd|secret)\w*\s*[:=]\s*["'][^"']+["']/i },
];

// ---- .clx 금지패턴 ----
// 컨트롤 유형별 표준 ID 접두어
const ID_PREFIX = {
  inputbox: 'ipb', combobox: 'cmb', dateinput: 'dti', numbereditor: 'nbe', checkbox: 'cbx',
  radiobutton: 'rdb', textarea: 'txa', button: 'btn', grid: 'grd', output: 'opt',
};
const CLX_RULES = [
  {
    name: '컨트롤 ID 접두어 위반',
    test: (l) => {
      const m = /<cl:(\w+)\b[^>]*\sid="([^"]*)"/.exec(l);
      if (!m || !ID_PREFIX[m[1]]) return null;
      return m[2].indexOf(ID_PREFIX[m[1]]) === 0 ? null : `${m[1]} 의 id 는 '${ID_PREFIX[m[1]]}' 로 시작 (현재: ${m[2]})`;
    },
  },
  {
    name: '색상 하드코딩 (테마 less 클래스를 사용)',
    test: (l) => /\sstyle="[^"]*(color|background)[^"]*:\s*(#[0-9a-f]{3,8}|rgba?\()/i.test(l) ? 'style 속성에 색상 값' : null,
  },
  {
    name: '서브미션 절대 URL (상대 경로를 사용)',
    test: (l) => /<cl:submission\b[^>]*\saction="https?:\/\//i.test(l) ? 'action 이 http(s):// 로 시작' : null,
  },
];

const git = (args) => execFileSync('git', args, { maxBuffer: 512 * 1024 * 1024 }).toString('utf8');

function isTarget(f) {
  if (/\.clx$/i.test(f)) return true;
  try {
    execFileSync('git', ['cat-file', '-e', ':' + f.replace(/\.js$/, '.clx')], { stdio: 'ignore' });
    return true;
  } catch (e) {
    return false;
  }
}

// 주석 줄은 검사하지 않는다 (// … , /* … , * … , <!-- …)
const isComment = (line) => /^\s*(\/\/|\/\*|\*|<!--)/.test(line);

function checkLine(f, code) {
  const out = [];
  if (/\.clx$/i.test(f)) {
    for (const r of CLX_RULES) {
      const msg = r.test(code);
      if (msg) out.push(`${r.name} - ${msg}`);
    }
  } else {
    for (const r of JS_RULES) {
      if (r.re.test(code)) out.push(r.name);
    }
  }
  return out;
}

let input = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (d) => { input += d; });
process.stdin.on('end', () => {
  const files = input.split('\0').filter(Boolean).filter(isTarget);
  let bad = 0;
  for (const f of files) {
    const diff = git(['diff', '--cached', '-U0', '--no-color', '--', f]).split('\n');
    let lineNo = 0;
    for (const l of diff) {
      const h = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(l);
      if (h) { lineNo = Number(h[1]); continue; }
      if (!l.startsWith('+') || l.startsWith('+++')) continue;
      const code = l.slice(1).replace(/\r$/, '');
      if (!isComment(code)) {
        for (const msg of checkLine(f, code)) {
          bad++;
          console.log(`  [금지패턴] ${f}:${lineNo}  ${msg}\n      ${code.trim().slice(0, 120)}`);
        }
      }
      lineNo++;
    }
  }
  process.exit(bad ? 1 : 0);
});
