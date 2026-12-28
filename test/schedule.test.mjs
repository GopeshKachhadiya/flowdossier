import test from 'node:test';
import assert from 'node:assert/strict';
import { cronToWords, scheduleWords, pollWords, isScheduleBase } from '../site/assets/js/engine/schedule.js';

test('common cron expressions read as plain words', () => {
  assert.match(cronToWords('0 9 * * 1-5'), /09:00/);
  assert.match(cronToWords('0 9 * * 1-5'), /Monday/i);
  assert.match(cronToWords('*/15 * * * *'), /15 minutes/);
  assert.match(cronToWords('0 0 1 * *'), /1st|day 1|first/i);
  assert.match(cronToWords('30 6 * * *'), /06:30/);
});

test('unreadable cron falls back to showing the expression', () => {
  const out = cronToWords('not a cron');
  assert.equal(typeof out, 'string');
  assert.match(out, /not a cron/);
  assert.doesNotThrow(() => cronToWords(''));
  assert.doesNotThrow(() => cronToWords(null));
});

test('Schedule Trigger rules', () => {
  const n = (interval) => ({ type: 'n8n-nodes-base.scheduleTrigger', typeVersion: 1.2, parameters: { rule: { interval } } });
  assert.match(scheduleWords(n([{ field: 'minutes', minutesInterval: 10 }]))[0], /10 minutes/);
  assert.match(scheduleWords(n([{ field: 'hours', hoursInterval: 2 }]))[0], /2 hours/);
  assert.match(scheduleWords(n([{ field: 'days', triggerAtHour: 8 }]))[0], /08:00/);
  assert.match(scheduleWords(n([{ field: 'weeks', triggerAtDay: [1], triggerAtHour: 9 }]))[0], /Monday/);
  assert.match(scheduleWords(n([{ field: 'cronExpression', expression: '0 7 * * *' }]))[0], /07:00/);
  assert.equal(scheduleWords(n([{ field: 'minutes' }, { field: 'hours' }])).length, 2);
  assert.equal(scheduleWords({ type: 'n8n-nodes-base.scheduleTrigger', parameters: {} }).length, 1);
});

test('legacy Cron and Interval nodes', () => {
  assert.match(scheduleWords({ type: 'n8n-nodes-base.cron', parameters: { triggerTimes: { item: [{ mode: 'everyDay', hour: 7, minute: 5 }] } } })[0], /07:05/);
  assert.match(scheduleWords({ type: 'n8n-nodes-base.interval', parameters: { interval: 30, unit: 'minutes' } })[0], /30 minutes/);
});

test('polling triggers and schedule base detection', () => {
  assert.ok(pollWords({ pollTimes: { item: [{ mode: 'everyMinute' }] } })[0].length > 3);
  assert.deepEqual(pollWords({}), []);
  assert.equal(isScheduleBase('scheduleTrigger'), true);
  assert.equal(isScheduleBase('cron'), true);
  assert.equal(isScheduleBase('webhook'), false);
});
