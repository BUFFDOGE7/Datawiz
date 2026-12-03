import Chart from 'chart.js/auto';

const chartPalette = ['#6875f5', '#16a895', '#f2a93b', '#e26a91', '#4b9ce2', '#a16be0', '#75ad42', '#e67c48', '#4e9bb0', '#bb6caa', '#8290a8'];
const charts = [];

function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  const isDark = theme === 'dark';
  const toggle = document.querySelector('#theme-toggle');
  toggle.setAttribute('aria-pressed', String(isDark));
  toggle.querySelector('.theme-label').textContent = isDark ? 'Light mode' : 'Dark mode';
  toggle.querySelector('.theme-icon').textContent = isDark ? '☼' : '☾';
  localStorage.setItem('class-activity-theme', theme);

  const styles = getComputedStyle(document.documentElement);
  const textColor = styles.getPropertyValue('--chart-text').trim();
  const gridColor = styles.getPropertyValue('--chart-grid').trim();
  Chart.defaults.color = textColor;
  Chart.defaults.borderColor = gridColor;
  for (const chart of charts) {
    chart.options.color = textColor;
    for (const scale of Object.values(chart.options.scales ?? {})) {
      scale.ticks = { ...scale.ticks, color: textColor };
      scale.title = { ...scale.title, color: textColor };
      scale.grid = { ...scale.grid, color: gridColor };
    }
    chart.update('none');
  }
}

const savedTheme = localStorage.getItem('class-activity-theme');
applyTheme(savedTheme ?? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'));
document.querySelector('#theme-toggle').addEventListener('click', () => {
  applyTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
});

function readings(sheet, metric) {
  const points = sheet[metric] ?? [];
  return points
    .filter(point => point.date)
    .map(({ date, value }) => ({
      date,
      value: Number.isFinite(value) ? value : null,
    }));
}

function draw(id, type, unit, datasets, maintainAspectRatio = true) {
  const chart = new Chart(document.getElementById(id), {
    type,
    data: {
      datasets: datasets.map((dataset, index) => ({
        ...dataset,
        borderColor: dataset.borderColor ?? chartPalette[index % chartPalette.length],
        backgroundColor: dataset.backgroundColor ?? chartPalette[index % chartPalette.length],
        borderWidth: dataset.borderWidth ?? 2,
        pointRadius: dataset.pointRadius ?? (type === 'line' ? 3 : undefined),
        pointHoverRadius: dataset.pointHoverRadius ?? (type === 'line' ? 5 : undefined),
      })),
    },
    options: {
      maintainAspectRatio,
      parsing: { xAxisKey: 'date', yAxisKey: 'value' },
      scales: { y: { beginAtZero: true, title: { display: true, text: unit } } },
    },
  });
  charts.push(chart);
}

function participantDatasets(sheets, metric) {
  const dates = new Set();
  const participants = sheets.map(sheet => {
    const byDate = new Map();
    for (const { date, value } of readings(sheet, metric)) {
      dates.add(date);
      byDate.set(date, value);
    }
    return { name: sheet.name, byDate };
  });

  const calendar = [...dates].sort();
  return participants.map(({ name, byDate }) => ({
    label: name,
    data: calendar.map(date => ({ date, value: byDate.get(date) ?? null })),
  }));
}

function showWidestStepsGap(sheets) {
  const byDate = new Map();
  for (const sheet of sheets) {
    for (const { date, value } of readings(sheet, 'steps_count')) {
      if (value === null) continue;
      if (!byDate.has(date)) byDate.set(date, []);
      byDate.get(date).push({ name: sheet.name, value });
    }
  }

  const comparisons = [...byDate.entries()]
    .filter(([, values]) => values.length >= 2)
    .map(([date, values]) => {
      const lowest = values.reduce((a, b) => a.value < b.value ? a : b);
      const highest = values.reduce((a, b) => a.value > b.value ? a : b);
      return { date, values, lowest, highest, gap: highest.value - lowest.value };
    })
    .sort((a, b) => b.gap - a.gap);

  const answer = document.querySelector('#research-answer');
  if (!comparisons.length) {
    answer.textContent = 'There are not enough numeric step counts on a shared date to calculate a gap.';
    return;
  }

  const result = comparisons[0];
  draw('research-gap', 'bar', 'Gap (steps)', [{
    label: 'Highest minus lowest reported steps',
    data: comparisons
      .slice()
      .sort((a, b) => a.date.localeCompare(b.date))
      .map(({ date, gap }) => ({ date, value: gap })),
  }], false);
  const formattedDate = new Intl.DateTimeFormat('en', {
    year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC',
  }).format(new Date(`${result.date}T00:00:00Z`));
  answer.textContent = `The widest gap was on ${formattedDate}: ${result.highest.name} recorded ${result.highest.value.toLocaleString()} steps and ${result.lowest.name} recorded ${result.lowest.value.toLocaleString()}, a difference of ${result.gap.toLocaleString()} steps. ${result.values.length} participants had numeric step counts that day.`;
}

function showAboveMedianDays(sheets) {
  const byDate = new Map();
  const participants = sheets.map(sheet => ({
    name: sheet.name,
    readings: readings(sheet, 'steps_count').filter(point => point.value !== null),
  }));

  for (const participant of participants) {
    for (const point of participant.readings) {
      if (!byDate.has(point.date)) byDate.set(point.date, []);
      byDate.get(point.date).push(point.value);
    }
  }

  const medians = new Map();
  for (const [date, values] of byDate) {
    const sorted = values.slice().sort((a, b) => a - b);
    const middle = Math.floor(sorted.length / 2);
    medians.set(date, sorted.length % 2
      ? sorted[middle]
      : (sorted[middle - 1] + sorted[middle]) / 2);
  }

  const results = participants.map(participant => {
    const above = participant.readings.filter(point => point.value > medians.get(point.date)).length;
    return { ...participant, above };
  });
  const answer = document.querySelector('#above-median-answer');
  const maxAbove = Math.max(0, ...results.map(person => person.above));
  if (!maxAbove) {
    answer.textContent = 'No participant had a numeric step count above the daily class median.';
  } else {
    const leaders = results.filter(person => person.above === maxAbove);
    answer.textContent = `${leaders.map(person => person.name).join(' and ')} were above the daily class median on the most days: ${maxAbove} each.`;
  }

  const chart = new Chart(document.getElementById('above-median'), {
    type: 'bar',
    data: {
      labels: results.map(person => person.name),
      datasets: [{ label: 'Days above daily class median', data: results.map(person => person.above), backgroundColor: '#16a895', borderColor: '#16a895', borderRadius: 5, maxBarThickness: 19 }],
    },
    options: {
      indexAxis: 'y',
      maintainAspectRatio: false,
      scales: {
        x: { beginAtZero: true, ticks: { precision: 0 }, title: { display: true, text: 'Days above median' } },
      },
    },
  });
  charts.push(chart);
}

async function drawCharts() {
  const response = await fetch('/api/data');
  const sheets = await response.json();
  if (!response.ok) throw new Error(sheets.error);

  const personalSheet = sheets.find(sheet => sheet.gid === '1483321021')
    ?? sheets.find(sheet => sheet.name.trim().toLocaleLowerCase() === 'mattias raudsepp');
  if (!personalSheet) {
    throw new Error('Could not find a tab named Mattias Raudsepp in the configured workbook tabs.');
  }
  draw('steps', 'bar', 'Steps', [
    { label: personalSheet.name, data: readings(personalSheet, 'steps_count') },
  ]);
  draw('minutes', 'line', 'Minutes', [
    { label: personalSheet.name, data: readings(personalSheet, 'screen_total_min') },
  ]);
  draw('all-steps', 'line', 'Steps', participantDatasets(sheets, 'steps_count'));
  draw('all-minutes', 'line', 'Minutes', participantDatasets(sheets, 'screen_total_min'));

  const stepsByDate = new Map();
  for (const sheet of sheets) {
    for (const { date, value } of readings(sheet, 'steps_count')) {
      if (!stepsByDate.has(date)) stepsByDate.set(date, []);
      if (value !== null) stepsByDate.get(date).push(value);
    }
  }

  const dates = [...stepsByDate.keys()].sort();
  const totals = [];
  const means = [];
  for (const date of dates) {
    const values = stepsByDate.get(date);
    const sum = values.reduce((total, value) => total + value, 0);
    totals.push({ date, value: values.length ? sum : null });
    means.push({ date, value: values.length ? sum / values.length : null });
  }
  draw('total', 'bar', 'Steps', [{ label: 'Class total', data: totals }]);
  draw('mean', 'line', 'Steps', [{ label: 'Mean per participant', data: means }]);
  showWidestStepsGap(sheets);
  showAboveMedianDays(sheets);
}

drawCharts().catch(error => {
  document.querySelector('#error').textContent = error.message;
});
