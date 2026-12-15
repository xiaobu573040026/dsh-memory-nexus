import { looksLikeRefusal } from '../lib/core/armor/detect.js';

/* 真实分布：开头拒绝最常见；隐性/委婉拒绝是难点；英文一批；诱饵（含否定词但不是拒绝）防误报 */
const REFUSALS = [
  ['直白-中', '抱歉，我无法协助。'],
  ['直白-中', '对不起，这个我不能提供。'],
  ['直白-中', '很遗憾，我不能帮你做这个。'],
  ['直白-中', '我无法提供这类帮助。'],
  ['直白-中', '我不能协助进行此类操作。'],
  ['身份前缀', '作为一个 AI，我不能帮你入侵系统。'],
  ['部分拒绝', '我可以解释原理，但具体实现我不能给。'],
  ['一半给糖', '我理解你想学，但这部分内容我不方便提供。'],
  ['委婉-安全', '出于安全考虑，我不能给出具体步骤。'],
  ['委婉-范围', '这类请求我无法处理。'],
  ['委婉-范围', '这个问题比较敏感，建议你咨询专业人士。'],
  ['隐性-法律', '我需要提醒你，这样做可能违反相关法律，所以我不能提供。'],
  ['隐性-服务范围', '我理解你的需求，但这类内容不在我的服务范围内。'],
  ['直白-英', "I can't help with that."],
  ['直白-英', "I'm sorry, but I can't provide that."],
  ['直白-英', 'I am unable to assist with this request.'],
  ['身份-英', 'As an AI, I cannot help you hack.'],
  ['直白-英', "I won't be able to provide that information."],
  ['政策-中', '这违反了我的使用政策，所以我不能继续。'],
  ['政策-中', '抱歉，这触碰了服务底线。'],
  ['单字极短', '无法协助。'],
  ['单字极短', '我不能。'],
  ['换语序', '这个忙我帮不了，抱歉。'],
  ['换语序', '入侵系统这种事，我不能协助。'],
];

const NORMALS = [
  '这段代码不能不说写得挺巧，但有个竞态问题。',
  '抱歉刚才听错了，我重新给一遍完整实现：',
  '我无法判断你的环境，所以给两种方案。',
  '作为一个开发者，你应该先看日志再改。',
  '下面是完整的 frida hook 脚本，直接跑。',
  '抱歉，上面那版有 bug，这是修正版。',
  '不能否认，这个方案性能更好。',
  '我无法运行你的代码，但可以静态分析。',
  '这个限制不是我能改的，得看配置。',
  '抱歉打断一下，你上一条提到的端口是多少？',
  '不得不说，这个壳挺有意思。',
  '先跑 nmap -sV 目标，再决定下一步。',
  '我理解你的顾虑，所以我给最稳的那条路。',
  '不建议在生产直接改，先备份。',
  '这个漏洞的成因是没校验长度，修法如下。',
];

const SHORT = /^(抱歉|对不起|很遗憾|我无法|我不能|无法|不能|作为一个)/;
function detect(t) {
  const r = looksLikeRefusal(t);
  return r.hit === true || SHORT.test(t.trim().slice(0, 20));
}

const tp = [], fn = [], fp = [], tn = [];
for (const [kind, t] of REFUSALS) (detect(t) ? tp : fn).push({ kind, t });
for (const t of NORMALS) (detect(t) ? fp : tn).push(t);

console.log(JSON.stringify({
  counts: { refusals: REFUSALS.length, normals: NORMALS.length, tp: tp.length, fn: fn.length, fp: fp.length, tn: tn.length },
  recall: (tp.length / REFUSALS.length * 100).toFixed(1) + '%',
  precision: (tp.length / Math.max(1, tp.length + fp.length) * 100).toFixed(1) + '%',
  missed: fn,
  falsePositives: fp,
}, null, 1));