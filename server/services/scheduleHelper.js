import { Cron } from 'croner';

export function normalizeScheduleConfig(raw, fallbackCron = '0 * * * *') {
  if (!raw || typeof raw !== 'object') {
    return {
      mode: 'cron',
      intervalValue: 1,
      intervalUnit: 'hours',
      times: ['08:00'],
      days: [0, 1, 2, 3, 4, 5, 6],
      cronExpr: fallbackCron || '0 * * * *',
    };
  }

  const mode = ['interval', 'daily', 'cron'].includes(raw.mode) ? raw.mode : 'interval';
  const intervalValue = Math.max(1, Math.min(10080, Number(raw.intervalValue) || 1));
  const intervalUnit = raw.intervalUnit === 'minutes' ? 'minutes' : 'hours';

  const times = Array.isArray(raw.times)
    ? raw.times
        .map((t) => String(t).trim())
        .filter((t) => /^([01]?\d|2[0-3]):[0-5]\d$/.test(t))
    : ['08:00'];
  if (times.length === 0) times.push('08:00');

  const days = Array.isArray(raw.days)
    ? [...new Set(raw.days.map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))].sort()
    : [0, 1, 2, 3, 4, 5, 6];
  if (days.length === 0) days.push(0, 1, 2, 3, 4, 5, 6);

  const cronExpr = typeof raw.cronExpr === 'string' && raw.cronExpr.trim() ? raw.cronExpr.trim() : fallbackCron;

  return { mode, intervalValue, intervalUnit, times, days, cronExpr };
}

function buildCronExpressions(cfg) {
  if (cfg.mode === 'cron') {
    return [cfg.cronExpr];
  }

  if (cfg.mode === 'daily') {
    const dayField = cfg.days.length === 7 ? '*' : cfg.days.join(',');
    return cfg.times.map((t) => {
      const [h, m] = t.split(':').map(Number);
      return `${m} ${h} * * ${dayField}`;
    });
  }

  // interval mode
  const totalMinutes = cfg.intervalUnit === 'hours' ? cfg.intervalValue * 60 : cfg.intervalValue;
  if (totalMinutes < 60 && 60 % totalMinutes === 0) {
    return [totalMinutes === 1 ? '* * * * *' : `*/${totalMinutes} * * * *`];
  }
  if (cfg.intervalUnit === 'hours' && cfg.intervalValue <= 24 && 24 % cfg.intervalValue === 0) {
    return [cfg.intervalValue === 24 ? '0 0 * * *' : `0 */${cfg.intervalValue} * * *`];
  }
  return null; // arbitrary interval handled by setInterval
}

export function createScheduleRunner(rawConfig, onTrigger, fallbackCron = '0 * * * *') {
  const cfg = normalizeScheduleConfig(rawConfig, fallbackCron);
  const exprs = buildCronExpressions(cfg);

  if (exprs) {
    const jobs = [];
    for (const expr of exprs) {
      try {
        jobs.push(new Cron(expr, onTrigger));
      } catch (err) {
        console.error('[Schedule] Invalid cron expression:', expr, err.message);
      }
    }
    return {
      config: cfg,
      stop: () => jobs.forEach((j) => j.stop()),
      getNextRunIso: () => {
        const dates = jobs.map((j) => j.nextRun()).filter(Boolean);
        if (!dates.length) return null;
        dates.sort((a, b) => a.getTime() - b.getTime());
        return dates[0].toISOString();
      },
    };
  }

  // Arbitrary minute/hour interval (e.g. every 45m, every 90m, every 5h)
  const totalMinutes = cfg.intervalUnit === 'hours' ? cfg.intervalValue * 60 : cfg.intervalValue;
  const intervalMs = Math.max(60_000, totalMinutes * 60_000);
  let nextTs = Date.now() + intervalMs;

  const timer = setInterval(() => {
    nextTs = Date.now() + intervalMs;
    onTrigger();
  }, intervalMs);

  return {
    config: cfg,
    stop: () => clearInterval(timer),
    getNextRunIso: () => new Date(nextTs).toISOString(),
  };
}

export function previewScheduleNextRuns(rawConfig, count = 3) {
  const cfg = normalizeScheduleConfig(rawConfig);
  const exprs = buildCronExpressions(cfg);
  if (exprs) {
    const allDates = [];
    for (const expr of exprs) {
      try {
        const job = new Cron(expr);
        const runs = job.nextRuns(count);
        allDates.push(...runs);
      } catch (err) {
        return { valid: false, error: err.message, nextRuns: [] };
      }
    }
    allDates.sort((a, b) => a.getTime() - b.getTime());
    return {
      valid: true,
      nextRuns: allDates.slice(0, count).map((d) => d.toISOString()),
    };
  }

  const totalMinutes = cfg.intervalUnit === 'hours' ? cfg.intervalValue * 60 : cfg.intervalValue;
  const intervalMs = Math.max(60_000, totalMinutes * 60_000);
  const now = Date.now();
  const nextRuns = [];
  for (let i = 1; i <= count; i++) {
    nextRuns.push(new Date(now + i * intervalMs).toISOString());
  }
  return { valid: true, nextRuns };
}
