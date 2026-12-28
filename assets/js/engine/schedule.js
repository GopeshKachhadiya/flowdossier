// Schedules in words: cron expressions, Schedule Trigger rules, legacy Cron and Interval nodes.
import { isObj, str, asArray, baseType, joinList, isExpression } from './util.js';

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const DAY_ABBR = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 };
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const MONTH_ABBR = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };

const pad = (n) => String(n).padStart(2, '0');
const hhmm = (h, m) => `${pad(h)}:${pad(m)}`;
const isInt = (s) => /^\d+$/.test(s);

function num(token, abbr) {
  const t = token.toLowerCase();
  if (isInt(t)) return +t;
  if (abbr && t in abbr) return abbr[t];
  return NaN;
}

/** Parse one cron field into {any}|{step}|{list:[...]}|{range:[a,b]} or null when too exotic. */
function field(token, abbr, min, max) {
  if (token === '*' || token === '?') return { any: true };
  let m = /^\*\/(\d+)$/.exec(token);
  if (m) return +m[1] > 0 ? { step: +m[1] } : null;
  m = /^([a-z0-9]+)-([a-z0-9]+)$/i.exec(token);
  if (m) {
    const a = num(m[1], abbr), b = num(m[2], abbr);
    if (Number.isNaN(a) || Number.isNaN(b) || a < min || b > max) return null;
    return { range: [a, b] };
  }
  const parts = token.split(',');
  const list = parts.map((p) => num(p, abbr));
  if (list.some((n) => Number.isNaN(n) || n < min || n > max)) return null;
  return { list };
}

function dayName(n) { return DAYS[n % 7]; }

/** @returns {string} e.g. "at 09:00, Monday to Friday" */
export function cronToWords(expr) {
  const raw = str(expr).trim();
  const fallback = `on the cron schedule \`${raw}\``;
  if (!raw) return 'on a custom cron schedule';
  const parts = raw.split(/\s+/);
  let sec = null;
  if (parts.length === 6) sec = parts.shift();
  if (parts.length !== 5) return fallback;
  const [mi, ho, dom, mon, dow] = parts;
  const fMi = field(mi, null, 0, 59);
  const fHo = field(ho, null, 0, 23);
  const fDom = field(dom, null, 1, 31);
  const fMon = field(mon, MONTH_ABBR, 1, 12);
  const fDow = field(dow, DAY_ABBR, 0, 7);
  if (!fMi || !fHo || !fDom || !fMon || !fDow) return fallback;

  let time;
  const secField = sec == null ? null : field(sec, null, 0, 59);
  if (sec != null && !secField) return fallback;
  if (secField && secField.step && fMi.any && fHo.any) time = every(secField.step, 'second');
  else if (secField && secField.any && fMi.any && fHo.any) time = 'every second';
  else if (secField && !(secField.list && secField.list.length === 1)) return fallback; // runs many times within the minute
  else if (fMi.any && fHo.any) time = 'every minute';
  else if (fMi.step && fHo.any) time = fMi.step === 1 ? 'every minute' : `every ${fMi.step} minutes`;
  else if (fMi.step && (fHo.range || fHo.list)) {
    const hours = fHo.range ? `between ${hhmm(fHo.range[0], 0)} and ${hhmm(fHo.range[1], 59)}` : `during the hours ${joinList(fHo.list.map((h) => pad(h)))}`;
    time = `${every(fMi.step, 'minute')} ${hours}`;
  } else if (fMi.list && fMi.list.length === 1 && fHo.any) time = `every hour at minute ${fMi.list[0]}`;
  else if (fMi.list && fMi.list.length === 1 && fHo.step) time = `${every(fHo.step, 'hour')} at minute ${fMi.list[0]}`;
  else if (fMi.list && fMi.list.length === 1 && fHo.list) time = `at ${joinList(fHo.list.map((h) => hhmm(h, fMi.list[0])))}`;
  else if (fMi.list && fMi.list.length === 1 && fHo.range) time = `every hour from ${hhmm(fHo.range[0], fMi.list[0])} to ${hhmm(fHo.range[1], fMi.list[0])}`;
  else if (fMi.list && fMi.list.length > 1 && fHo.list && fHo.list.length === 1) time = `at ${joinList(fMi.list.map((m) => hhmm(fHo.list[0], m)))}`;
  else if (fMi.list && fMi.list.length > 1 && fHo.any) time = `every hour at minutes ${joinList(fMi.list.map(String))}`;
  else if (fMi.any && fHo.list) time = `every minute during the hours ${joinList(fHo.list.map((h) => pad(h)))}`;
  else return fallback;

  let days = '';
  if (!fDow.any) {
    if (fDow.range) days = `${dayName(fDow.range[0])} to ${dayName(fDow.range[1])}`;
    else if (fDow.list) days = `on ${joinList([...new Set(fDow.list.map(dayName))])}`;
    else if (fDow.step) days = `every ${fDow.step} days of the week`;
  }
  let dates = '';
  if (!fDom.any) {
    if (fDom.list) dates = fDom.list.length === 1 ? `on day ${fDom.list[0]} of the month` : `on days ${joinList(fDom.list.map(String))} of the month`;
    else if (fDom.range) dates = `on days ${fDom.range[0]} to ${fDom.range[1]} of the month`;
    else if (fDom.step) dates = `every ${fDom.step} days`;
  }
  let months = '';
  if (!fMon.any) {
    if (fMon.list) months = `in ${joinList(fMon.list.map((m) => MONTHS[m - 1]))}`;
    else if (fMon.range) months = `from ${MONTHS[fMon.range[0] - 1]} to ${MONTHS[fMon.range[1] - 1]}`;
    else if (fMon.step) months = `every ${fMon.step} months`;
  }
  const when = [days, dates, months].filter(Boolean);
  if (!when.length) return /^every (\d+ )?(second|minute|hour)/.test(time) ? time : `every day ${time}`;
  return `${time}, ${when.join(', ')}`;
}

const n = (v, d) => (Number.isFinite(+v) && v !== '' && v != null ? +v : d);
const every = (count, unit) => (count === 1 ? `every ${unit}` : `every ${count} ${unit}s`);

function ruleToWords(r) {
  if (!isObj(r)) return 'every day at 00:00';
  const f = str(r.field) || 'days';
  if (f === 'cronExpression') return cronToWords(r.expression);
  if (Object.values(r).some(isExpression)) return 'at times set by an expression';
  if (f === 'seconds') return every(n(r.secondsInterval, 30), 'second');
  if (f === 'minutes') return every(n(r.minutesInterval, 5), 'minute');
  if (f === 'hours') return `${every(n(r.hoursInterval, 1), 'hour')} at minute ${n(r.triggerAtMinute, 0)}`;
  const at = hhmm(n(r.triggerAtHour, 0), n(r.triggerAtMinute, 0));
  if (f === 'days') return `${every(n(r.daysInterval, 1), 'day')} at ${at}`;
  if (f === 'weeks') {
    const days = asArray(r.triggerAtDay).map((d) => DAYS[n(d, 0) % 7]);
    return `${every(n(r.weeksInterval, 1), 'week')} on ${days.length ? joinList(days) : 'Sunday'} at ${at}`;
  }
  if (f === 'months') return `${every(n(r.monthsInterval, 1), 'month')} on day ${n(r.triggerAtDayOfMonth, 1)} at ${at}`;
  return 'at custom times';
}

function legacyCronToWords(t) {
  if (!isObj(t)) return 'at custom times';
  const mode = str(t.mode) || 'everyDay';
  const at = hhmm(n(t.hour, 14), n(t.minute, 0));
  if (mode === 'everyMinute') return 'every minute';
  if (mode === 'everyHour') return `every hour at minute ${n(t.minute, 0)}`;
  if (mode === 'everyDay') return `every day at ${at}`;
  if (mode === 'everyWeek') return `every week on ${DAYS[n(t.weekday, 1) % 7]} at ${at}`;
  if (mode === 'everyMonth') return `every month on day ${n(t.dayOfMonth, 1)} at ${at}`;
  if (mode === 'everyX') return every(n(t.value, 2), str(t.unit) === 'hours' ? 'hour' : 'minute');
  if (mode === 'custom') return cronToWords(t.cronExpression);
  return 'at custom times';
}

/** All schedules of a schedule-type node, in words. Empty array when the node is not a schedule. */
export function scheduleWords(node) {
  const b = baseType(node.type);
  const p = node.parameters || {};
  if (b === 'scheduleTrigger') {
    const rules = isObj(p.rule) && Array.isArray(p.rule.interval) ? p.rule.interval : [];
    return rules.length ? rules.map(ruleToWords) : ['every day at 00:00'];
  }
  if (b === 'cron') {
    const items = isObj(p.triggerTimes) && Array.isArray(p.triggerTimes.item) ? p.triggerTimes.item : [];
    return items.length ? items.map(legacyCronToWords) : ['at times that are not set yet'];
  }
  if (b === 'interval') {
    const unit = str(p.unit) || 'seconds';
    return [every(n(p.interval, 1), unit.replace(/s$/, ''))];
  }
  return [];
}

/** Poll times used by polling triggers (Gmail Trigger, RSS Trigger...). */
export function pollWords(p) {
  const items = isObj(p && p.pollTimes) && Array.isArray(p.pollTimes.item) ? p.pollTimes.item : [];
  return items.map(legacyCronToWords);
}

export const isScheduleBase = (b) => b === 'scheduleTrigger' || b === 'cron' || b === 'interval';
