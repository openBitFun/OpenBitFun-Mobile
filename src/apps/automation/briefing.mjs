import { Problem } from './common.mjs';

const sources = { both: 'GitHub 合入和 Gmail 新邮件', github: 'GitHub 合入', gmail: 'Gmail 新邮件' };
const two = n => String(n).padStart(2, '0');
const validTime = value => typeof value === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value);
const dayAfter = (day, n) => new Date(Date.parse(day + 'T00:00Z') + n * 86400000).toISOString().slice(0, 10);
const weekday = day => ![0, 6].includes(new Date(day + 'T00:00Z').getUTCDay());

// Calendar comparisons use the host's wall clock. A missing DST minute can
// run on the next tick, and the day key also covers repeated clock times.
export function briefing(db, { timeZone = 'Asia/Shanghai', hour = 8 } = {}) {
  const fmt = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit',
    day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const local = now => {
    const p = Object.fromEntries(fmt.formatToParts(now).map(x => [x.type, x.value]));
    return { day: [p.year, p.month, p.day].join('-'), time: p.hour + ':' + p.minute };
  };
  db.exec(`
    CREATE TABLE IF NOT EXISTS briefing_plan (
      id INTEGER PRIMARY KEY CHECK(id=1), version INTEGER NOT NULL, enabled INTEGER NOT NULL,
      days TEXT NOT NULL, time TEXT NOT NULL, source TEXT NOT NULL, first_day TEXT NOT NULL
    );
  `);
  const stored = db.prepare('SELECT * FROM briefing_plan WHERE id=1');
  const delivered = db.prepare('SELECT 1 FROM digests WHERE day=?');
  function status(now = new Date()) {
    const { day, time } = local(now);
    const row = stored.get() ?? { version: 0, enabled: 1, days: 'daily', time: two(hour) + ':00', source: 'both', first_day: '' };
    let nextDay = null;
    if (row.enabled) {
      for (let n = 0; n <= 3; n++) {
        const date = dayAfter(day, n);
        if (date >= row.first_day && (row.days === 'daily' || weekday(date)) && !delivered.get(date)) {
          nextDay = date;
          break;
        }
      }
    }
    return { version: row.version, enabled: !!row.enabled, days: row.days, time: row.time, source: row.source,
      timeZone, nextDay, due: nextDay === day && time >= row.time };
  }
  function save(input, now = new Date()) {
    if (!input || typeof input.enabled !== 'boolean' || !['daily','weekdays'].includes(input.days) ||
        !validTime(input.time) || typeof input.source !== 'string' || !Object.hasOwn(sources, input.source)) {
      throw new Problem('请检查晨报时间、重复日期和来源', 400);
    }
    const current = status(now);
    if (input.version !== current.version) throw new Problem('晨报设置已更新，请刷新后再试', 409);
    if (['enabled','time','days','source'].every(k => input[k] === current[k])) return current;
    const { day, time } = local(now);
    // An afternoon edit must not cause an immediate catch-up notification.
    const first = time < input.time ? day : dayAfter(day, 1);
    db.prepare('INSERT OR REPLACE INTO briefing_plan VALUES (1,?,?,?,?,?,?)')
      .run(current.version + 1, +input.enabled, input.days, input.time, input.source, first);
    db.prepare("INSERT INTO activity(at,kind,subject,event) VALUES(?,'briefing',?,?)").run(now.getTime(),
      '晨报 · ' + (input.days === 'daily' ? '每天 ' : '周一至周五 ') + input.time + ' · ' + sources[input.source],
      !input.enabled ? 'paused' : current.enabled ? 'rescheduled' : 'active');
    return status(now);
  }
  return { status, save, local };
}

const digits = '零一二三四五六七八九';
function numeral(s) {
  if (/^\d{1,2}$/.test(s)) return Number(s);
  if (s === '两') return 2;
  if (/^零[一二三四五六七八九]$/.test(s)) return digits.indexOf(s[1]);
  if (/^[零一二三四五六七八九]$/.test(s)) return digits.indexOf(s);
  const m = /^([一二三四五]?)十([一二三四五六七八九]?)$/.exec(s);
  return m ? (m[1] ? digits.indexOf(m[1]) : 1) * 10 + digits.indexOf(m[2]) : NaN;
}

function describe(plan) {
  if (!plan.enabled) return '晨报已暂停。原来的时间和来源都保留了。';
  const repeat = plan.days === 'daily' ? '每天' : '周一至周五';
  const zone = plan.timeZone === 'Asia/Shanghai' ? '北京时间' : plan.timeZone;
  const next = plan.due || !plan.nextDay ? '今天的记录还在等同步。' :
    '下次是 ' + Number(plan.nextDay.slice(5, 7)) + ' 月 ' + Number(plan.nextDay.slice(8)) + ' 日。';
  return repeat + ' ' + plan.time + '（' + zone + '），我会整理已同步的 ' + sources[plan.source] + '。' + next + '没新动态就不打扰你。';
}

// Only whole, explicit user commands can change the schedule. Keep quoted
// messages, hypothetical questions and model output out of this path.
export function briefingCommand(message, plan) {
  const text = message.trim().replace(/[。！!]$/, '').replace(/^(?:请帮我|帮我|请)/, '').replace(/[，, \t]/g, '');
  if (!text.includes('晨报')) return;
  const current = plan.status();
  if (/^(?:查看晨报设置|晨报设置|晨报几点发|下次晨报是什么时候)[?？]?$/.test(text)) return describe(current);
  if (/^(?:暂停|关闭|停止|恢复|开启)晨报$/.test(text)) {
    return describe(plan.save({ ...current, enabled: /^(恢复|开启)/.test(text) }));
  }
  const prefix = text.match(/^(?:(?:把)?晨报(?:改到|改成|改为|设为|设置为)?|设置|开启)/)?.[0] ?? '';
  const suffix = text.endsWith('晨报') && !prefix.includes('晨报');
  let rest = text.slice(prefix.length, suffix ? -2 : undefined);
  function take(pattern) {
    const token = rest.match(pattern)?.[0];
    if (token) rest = rest.slice(token.length);
    return token;
  }
  const repeat = take(/^(?:每个工作日|工作日|每天|每日|(?:每)?周一[到至]周五)/);
  const morning = take(/^(?:早上|上午|清晨)/);
  const clock = take(/^[零一二两三四五六七八九十\d]{1,3}(?:[点时](?:半|[零一二三四五六七八九十\d]{1,3}分?)?|[:：]\d{2})/);
  const action = take(/^(?:给我发一份|发我一份|给我发|发给我|发一份|发我|发|只看|只要|只发我|只发)/);
  const service = take(/^(?:github和gmail|gmail和github|github|gmail|邮件|全部)/i);
  const explicit = (prefix && prefix !== '晨报') || action?.startsWith('只') || (repeat && (clock || action));
  if (rest || !explicit || !(repeat || clock || service) || (morning && !clock) ||
      (action?.startsWith('只') && !service) || !(suffix || prefix.includes('晨报'))) {
    if (/^(?:暂停|恢复|开启|设置|关闭|每天|每日|工作日|每个工作日|(?:把)?晨报(?:改|设|只))/.test(text)) {
      return '晨报设置没有变。可以说「工作日早上八点半，只看 GitHub 晨报」或「暂停晨报」。';
    }
    return;
  }
  const next = { ...current };
  if (repeat) next.days = ['每天','每日'].includes(repeat) ? 'daily' : 'weekdays';
  if (clock) {
    const [h, m] = clock.replace(/分$/, '').split(/[点时:：]/);
    const hour = numeral(h);
    const minute = m === '半' ? 30 : m ? numeral(m) : 0;
    next.time = two(hour) + ':' + two(minute);
    if (!validTime(next.time) || (morning && hour > 12)) return '晨报时间没有改。请用 24 小时制，例如「晨报改到 08:30」。';
  }
  if (service) next.source = ({ github: 'github', gmail: 'gmail', 邮件: 'gmail' })[service.toLowerCase()] ?? 'both';
  if (prefix === '开启') next.enabled = true;
  const saved = plan.save(next);
  return saved.enabled ? describe(saved) : '已更新晨报设置，仍处于暂停状态。说「恢复晨报」就能继续。';
}
