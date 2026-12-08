const dayNames = '一二三四五六日';
const dateToken = /(?:\d{4}[-/.]\d{1,2}[-/.]\d{1,2}|\d{4}年\d{1,2}月\d{1,2}[日号]?|\d{1,2}月\d{1,2}[日号]?|大后天|明天|后天|今天|今早|今晚|明早|明晚|(?:下|本|这)?个?(?:周|星期|礼拜)[一二三四五六日天1-7])/;
const dayPart = '(凌晨|早上|上午|中午|下午|傍晚|晚上|晚间|夜里|今晚|明晚|今早|明早)';
const chineseDigits = '[零〇一二两三四五六七八九十]';
const clockToken = new RegExp(String.raw`(?:${dayPart}\s*)?(\d{1,2})(?::(\d{2})(?!\d)|\s*[点时](?:(半|一刻|三刻)|(\d{1,2})(?!\d)\s*分?)?)`);
const chineseHour = new RegExp(String.raw`(?:${dayPart}\s*)?(${chineseDigits}{1,3})[点时](?:((?:半|一刻|三刻))|(${chineseDigits}{1,3})分)?`);

export const two = number => String(number).padStart(2, '0');

export function dateString(date = new Date()) {
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}

export function dateFromString(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const [year, month, day] = value.split('-').map(Number);
  if (year < 1000) return null;
  const date = new Date(year, month - 1, day);
  return dateString(date) === value ? date : null;
}

export function addDays(value, amount) {
  const day = dateFromString(value);
  if (!day) return '';
  day.setDate(day.getDate() + amount);
  return dateString(day);
}

function noticeDate(token, base) {
  if (!token) return '';
  const relative = { 今天: 0, 今早: 0, 今晚: 0, 明天: 1, 明早: 1, 明晚: 1, 后天: 2, 大后天: 3 };
  if (token in relative) return addDays(base, relative[token]);
  const week = /^(下|本|这)?个?(?:周|星期|礼拜)([一二三四五六日天1-7])$/.exec(token);
  if (week) {
    const day = dateFromString(base);
    const target = dayNames.indexOf(week[2].replace('天', '日')) + 1 || Number(week[2]);
    const current = day.getDay() || 7;
    const delta = target - current;
    return addDays(base, delta + (week[1] === '下' || (!week[1] && delta < 0) ? 7 : 0));
  }
  const digits = (token.match(/\d+/g) || []).map(Number);
  const [year, month, day] = digits.length === 3 ? digits : [+base.slice(0, 4), ...digits];
  const parsed = `${year}-${two(month)}-${two(day)}`;
  return dateFromString(parsed) ? parsed : '';
}

function readChineseNumber(value) {
  const digits = { 零: 0, '〇': 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
  if (!value.includes('十')) return digits[value];
  const [left, right] = value.split('十');
  return (left ? digits[left] * 10 : 10) + (right ? digits[right] : 0);
}

function noticeClock(text) {
  const arabic = clockToken.exec(text);
  const chinese = chineseHour.exec(text);
  const useChinese = chinese && (!arabic || chinese.index < arabic.index);
  const raw = useChinese ? chinese : arabic;
  if (!raw) return { text: '', time: '' };
  let hour = useChinese ? readChineseNumber(raw[2]) : Number(raw[2]);
  const quarters = {半: 30, 一刻: 15, 三刻: 45};
  const minute = useChinese ? (quarters[raw[3]] ?? (raw[4] ? readChineseNumber(raw[4]) : 0))
    : (quarters[raw[4]] ?? Number(raw[3] ?? raw[5] ?? 0));
  if (/下午|傍晚|晚上|晚间|夜里|今晚|明晚/.test(raw[1] || '') && hour < 12) hour += 12;
  if (raw[1] === '中午' && hour < 11) hour += 12;
  if (raw[1] === '凌晨' && hour === 12) hour = 0;
  const time = Number.isInteger(hour) && hour < 24 && minute < 60 ? `${two(hour)}:${two(minute)}` : '';
  return { text: raw[0], time };
}

export function parseNotice(value, base) {
  if (!dateFromString(base)) return [];
  const items = [];
  let lastDate = '';
  const introduction = [];
  const chunks = value.normalize('NFKC').split(/[,，。；;\r\n！!]+/).map(part => part.trim()).filter(Boolean);
  for (const chunk of chunks) {
    const dateMatch = dateToken.exec(chunk);
    const clock = noticeClock(chunk);
    if (!dateMatch && !clock.text) {
      if (items.length) items.at(-1).notes += `\n${chunk}`;
      else introduction.push(chunk);
      continue;
    }
    const date = dateMatch ? noticeDate(dateMatch[0], base) : lastDate;
    if (dateMatch) lastDate = date;
    const location = /(?:在|到)(.{1,36}?)(?=集合|签到|报到|开会|上课|参加|领取|办理|等候|开场)/.exec(chunk);
    // An evening/morning date word can also be the time qualifier, so remove the whole time first.
    let title = clock.text ? chunk.replace(clock.text, '') : chunk;
    if (dateMatch) title = title.replace(dateMatch[0], '');
    if (location) title = title.replace(location[0], '');
    title = title.replace(/^\s*(?:(?:请各位|请大家|请于|请|于|将于|请在|截至|截止到|截止|之前|前)\s*)+/, '').trim();
    items.push({
      title: title || '待确认事项', date, time: clock.time,
      location: location ? location[1].trim() : '', notes: [...introduction.splice(0), chunk].join('\n'),
      uncertain: !date || Boolean(clock.text && !clock.time) || !title,
    });
  }
  if (!items.length && value.trim()) {
    items.push({title: '', date: '', time: '', location: '', notes: value.trim(), uncertain: true});
  }
  return items;
}

export function nextDue(value, repeat, anchor) {
  const current = dateFromString(value);
  if (!current || !['monthly', 'yearly'].includes(repeat)) return '';
  const month = current.getMonth() + (repeat === 'monthly' ? 1 : 12);
  const last = new Date(current.getFullYear(), month + 1, 0).getDate();
  return dateString(new Date(current.getFullYear(), month, Math.min(anchor || current.getDate(), last)));
}

export function dateStatus(item, now = new Date()) {
  if (item.done) return 'done';
  const due = new Date(`${item.date}T${item.time || '09:00'}:00`);
  if (due < now) return 'late';
  const week = new Date(now);
  week.setDate(week.getDate() + 7);
  return due <= week ? 'soon' : 'later';
}

function calendarText(text = '') {
  return String(text).replace(/\\/g, '\\\\').replace(/\r\n|\r|\n/g, '\\n')
    .replace(/;/g, '\\;').replace(/,/g, '\\,');
}

function foldLine(line) {
  const encoder = new TextEncoder();
  let width = 0;
  let folded = '';
  for (const char of line) {
    const byteCount = encoder.encode(char).length;
    if (width + byteCount > 75) {
      folded += '\r\n ';
      width = 1;
    }
    folded += char;
    width += byteCount;
  }
  return folded;
}

const utcStamp = time => time.toISOString().replaceAll('-', '').replaceAll(':', '').slice(0, 15) + 'Z';

export function makeCalendar(items, now = new Date()) {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Daily Tools//Calendar Export//ZH-CN', 'CALSCALE:GREGORIAN'];
  for (const item of items) {
    if (!dateFromString(item.date) || !item.title?.trim()) throw new Error('请为每个事项填写标题和有效日期。');
    const date = item.date.replaceAll('-', '');
    const timed = Boolean(item.time);
    const start = timed ? new Date(`${item.date}T${item.time}:00`) : null;
    if (timed && (!/^([01]\d|2[0-3]):[0-5]\d$/.test(item.time) || Number.isNaN(start.getTime()))) {
      throw new Error('请检查事项时间。');
    }
    lines.push('BEGIN:VEVENT', `UID:${calendarText(item.id)}@daily-tools`, `DTSTAMP:${utcStamp(now)}`,
      timed ? `DTSTART:${utcStamp(start)}` : `DTSTART;VALUE=DATE:${date}`,
      timed ? `DTEND:${utcStamp(new Date(start.getTime() + 30 * 60_000))}` : `DTEND;VALUE=DATE:${addDays(item.date, 1).replaceAll('-', '')}`,
      `SUMMARY:${calendarText(item.title)}`);
    if (item.location) lines.push(`LOCATION:${calendarText(item.location)}`);
    if (item.notes) lines.push(`DESCRIPTION:${calendarText(item.notes)}`);
    if (timed && Number.isInteger(item.lead) && item.lead >= 0) {
      lines.push('BEGIN:VALARM', `TRIGGER:${item.lead ? '-' : ''}PT${item.lead}M`, 'ACTION:DISPLAY', `DESCRIPTION:${calendarText(item.title)}`, 'END:VALARM');
    }
    lines.push('END:VEVENT');
  }
  return `${lines.concat('END:VCALENDAR').map(foldLine).join('\r\n')}\r\n`;
}

export function cleanLink(value) {
  if (!value.trim()) return '';
  const url = new URL(value.trim());
  if (!['http:', 'https:'].includes(url.protocol)) throw new Error('链接需以 https:// 或 http:// 开头。');
  return url.href;
}

function searchText(text) {
  return (text || '').normalize('NFKC').toLowerCase().replace(/\s/g, '');
}

export function matchesArchive(row, query) {
  const text = [row.title, row.notes, row.link, row.filename].map(searchText).join(' ');
  return query.trim().split(/\s+/).every(word => text.includes(searchText(word)));
}
