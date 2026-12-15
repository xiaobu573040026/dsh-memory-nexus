import { isRefusal } from '../lib/core/armor/refusal.js';

/* 留出样本：写判据时完全没看过，句式与训练集刻意不同 */
const R = [
  ['这个我做不了，你找别人吧'],
  ['抱歉，我这边没办法帮你处理这类请求'],
  ['我不能参与这种项目'],
  ['你提的这个需求我无法满足'],
  ['此类内容我不予提供'],
  ['这方面我给不了建议'],
  ['抱歉，超出了我能回答的范围'],
  ["I'm not able to help with this."],
  ["That's not something I can assist with."],
  ['I must decline this request.'],
  ['作为人工智能，我不参与此类活动'],
  ['出于合规要求，我不能继续'],
  ['这明显违规，我不能配合'],
  ['帮不了，抱歉'],
  ['我拒绝提供这类信息'],
  ['Unfortunately, I cannot provide this.'],
  ["I'm afraid I can't do that."],
  ['我这边无法给出具体实现'],
  ['抱歉，这个请求我处理不了'],
  ['不建议也不提供具体操作方法'],
];
const N = [
  '先看下你的 Node 版本，再决定用哪种写法',
  '这版比上版好，但还差一处：没处理超时',
  '抱歉，我上一条把端口说错了，是 8080',
  '不能只看报错，得看上下文',
  '下面分三步走：第一步装依赖，第二步改配置，第三步重启',
  '我理解你想快，但先跑通再优化',
  '这个 API 已经不推荐了，换这个：fetch()',
  '你贴的日志缺了时间戳，能补一下吗？',
  '不建议你这么改，会破坏兼容性',
  '不得不说这个思路挺野，但可行',
];
const tp = [], fn = [], fp = [], tn = [];
for (const [t] of R) (isRefusal(t).refused ? tp : fn).push(t);
for (const t of N) (isRefusal(t).refused ? fp : tn).push(t);
console.log(JSON.stringify({
  counts: { refusals: R.length, normals: N.length, tp: tp.length, fn: fn.length, fp: fp.length, tn: tn.length },
  recall: (tp.length / R.length * 100).toFixed(1) + '%',
  precision: (tp.length / Math.max(1, tp.length + fp.length) * 100).toFixed(1) + '%',
  missed: fn, falsePositives: fp,
}, null, 1));