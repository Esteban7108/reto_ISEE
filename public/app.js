/* =================================================
   SKILL RADAR v2 — Client App
   Llama al servidor Express que maneja las API keys
   ================================================= */

let allSkills = [];
let currentFilter = 'all';

const $ = id => document.getElementById(id);

// ── Check server config on load ────────────────────────────────────────────
async function checkConfig() {
  try {
    const res  = await fetch('/api/config');
    const data = await res.json();
    const msgs = [];
    if (!data.hasAdzuna) msgs.push('ADZUNA_APP_ID / ADZUNA_API_KEY no configurados');
    if (!data.hasGemini) msgs.push('GEMINI_API_KEY no configurada');

    if (msgs.length > 0) {
      const warn = $('config-warning');
      $('config-warning-msg').textContent =
        `⚠ Faltan variables en tu .env: ${msgs.join(' · ')}. Revisa el archivo .env.example.`;
      warn.classList.remove('d-none');
    }
  } catch {
    // Server might not be running — ignore silently
  }
}

// ── UI helpers ─────────────────────────────────────────────────────────────
function showSection(name) {
  ['search-panel', 'status-panel', 'error-panel', 'results-panel'].forEach(id => {
    const el = $(id);
    if (id === name) {
      el.classList.remove('d-none');
    } else {
      el.classList.add('d-none');
    }
  });
}

function resetUI() {
  showSection('search-panel');
  resetSteps();
  allSkills    = [];
  currentFilter = 'all';
  document.querySelectorAll('.sr-tab').forEach(t => t.classList.remove('active'));
  document.querySelector('.sr-tab[data-filter="all"]').classList.add('active');
}

function showError(msg) {
  $('error-msg').textContent = msg;
  showSection('error-panel');
}

// ── Step progress ──────────────────────────────────────────────────────────
function resetSteps() {
  [1, 2, 3].forEach(n => {
    const el = $(`step-${n}`);
    el.className = 'sr-step d-flex align-items-center gap-3';
    $(`step-${n}-sub`).textContent = '';
  });
}

function setStep(n, status, sub = '') {
  for (let i = 1; i <= 3; i++) {
    const el = $(`step-${i}`);
    el.className = 'sr-step d-flex align-items-center gap-3';
    if (i < n) el.classList.add('done');
    else if (i === n) el.classList.add(status); // 'active' | 'done'
  }
  $(`step-${n}-sub`).textContent = sub;
}

// ── Main analyze flow ──────────────────────────────────────────────────────
async function analyze() {
  const jobTitle = $('job-title').value.trim();
  const country  = $('country').value;
  const count    = $('results-count').value;

  if (!jobTitle) {
    alert('Por favor ingresa un puesto de trabajo.');
    return;
  }

  showSection('status-panel');
  resetSteps();

  try {
    // Step 1: Fetch jobs from Adzuna via server
    setStep(1, 'active', `Buscando "${jobTitle}" en ${country.toUpperCase()}...`);

    const jobsRes = await fetch(
      `/api/jobs?q=${encodeURIComponent(jobTitle)}&country=${country}&results=${count}`
    );
    const jobsData = await jobsRes.json();

    if (!jobsRes.ok) throw new Error(jobsData.error || 'Error al consultar Adzuna.');
    if (!jobsData.results || jobsData.results.length === 0) {
      throw new Error(`No se encontraron vacantes para "${jobTitle}" en ${country.toUpperCase()}. Intenta con otro país o término.`);
    }

    setStep(1, 'done', `${jobsData.results.length} vacantes obtenidas.`);

    // Step 2: Analyze with Gemini via server
    setStep(2, 'active', `Analizando ${jobsData.results.length} descripciones con Gemini AI...`);

    const analyzeRes = await fetch('/api/analyze', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jobs: jobsData.results, jobTitle })
    });
    const analysis = await analyzeRes.json();

    if (!analyzeRes.ok) throw new Error(analysis.error || 'Error al analizar con Gemini.');

    setStep(2, 'done', `${analysis.skills?.length || 0} habilidades identificadas.`);

    // Step 3: Render
    setStep(3, 'active', 'Generando visualización...');
    await new Promise(r => setTimeout(r, 500));
    setStep(3, 'done', 'Listo.');

    renderResults(analysis, jobTitle, country, jobsData.results.length);

  } catch (err) {
    console.error(err);
    showError(err.message || 'Error desconocido. Revisa la consola para más detalles.');
  }
}

// ── Render results ─────────────────────────────────────────────────────────
function renderResults(analysis, jobTitle, country, jobCount) {
  const { skills = [], total_listings_analyzed, top_insight } = analysis;
  allSkills = skills;

  $('results-title').textContent = `Análisis: ${jobTitle}`;
  $('results-meta').textContent  =
    `${total_listings_analyzed} vacantes · ${country.toUpperCase()} · ${skills.length} habilidades` +
    (top_insight ? ` · ${top_insight}` : '');

  // Summary counts
  $('count-trending').textContent  = skills.filter(s => s.trend === 'trending').length;
  $('count-stable').textContent    = skills.filter(s => s.trend === 'stable').length;
  $('count-declining').textContent = skills.filter(s => s.trend === 'declining').length;
  $('count-total').textContent     = skills.length;

  // Render grid and chart
  renderSkillsGrid('all');
  renderBarChart(skills.slice(0, 15));

  // Raw JSON
  $('raw-json').textContent = JSON.stringify(analysis, null, 2);

  showSection('results-panel');

  // Trigger bar animations after paint
  setTimeout(() => {
    document.querySelectorAll('.sr-bar-fill').forEach(el => {
      el.style.width = el.dataset.pct + '%';
    });
  }, 100);
}

// ── Skills grid ────────────────────────────────────────────────────────────
function renderSkillsGrid(filter) {
  currentFilter = filter;
  const grid    = $('skills-grid');
  grid.innerHTML = '';

  const filtered = filter === 'all' ? allSkills : allSkills.filter(s => s.trend === filter);
  const maxCount = allSkills[0]?.count || 1;

  if (filtered.length === 0) {
    grid.innerHTML = `<div class="col-12 text-secondary font-monospace small py-4">No hay habilidades en esta categoría.</div>`;
    return;
  }

  const trendLabel = { trending: '↑ Alza', stable: '→ Estable', declining: '↓ Baja' };

  filtered.forEach((skill, i) => {
    const pct = Math.round((skill.count / maxCount) * 100);
    const col  = document.createElement('div');
    col.className = 'col-12 col-sm-6 col-md-4 col-lg-3';
    col.style.animationDelay = `${Math.min(i * 0.03, 0.5)}s`;

    col.innerHTML = `
      <div class="sr-skill-card ${skill.trend}">
        <div class="sr-skill-name">${escHtml(skill.name)}</div>
        <div class="sr-skill-meta">
          <span class="sr-skill-count">${skill.count} vacantes · ${Math.round(skill.percentage || 0)}%</span>
          <span class="sr-badge ${skill.trend}">${trendLabel[skill.trend]}</span>
        </div>
        <div class="sr-mini-bar">
          <div class="sr-mini-bar-fill" style="width:${pct}%"></div>
        </div>
      </div>
    `;
    grid.appendChild(col);
  });
}

// ── Bar chart ──────────────────────────────────────────────────────────────
function renderBarChart(top) {
  const chart = $('bar-chart');
  chart.innerHTML = '';
  const maxCount = top[0]?.count || 1;

  top.forEach((skill, i) => {
    const pct = Math.round((skill.count / maxCount) * 100);
    const row  = document.createElement('div');
    row.className = 'sr-bar-row';
    row.style.animationDelay = `${i * 0.04}s`;
    row.innerHTML = `
      <div class="sr-bar-label">${escHtml(skill.name)}</div>
      <div class="sr-bar-track">
        <div class="sr-bar-fill ${skill.trend}" data-pct="${pct}" style="width:0%"></div>
      </div>
      <div class="sr-bar-value">${skill.count}</div>
    `;
    chart.appendChild(row);
  });
}

function escHtml(str) {
  return (str || '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
}

// ── Event listeners ────────────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', () => {
  checkConfig();

  $('analyze-btn').addEventListener('click', analyze);

  $('job-title').addEventListener('keydown', e => {
    if (e.key === 'Enter') analyze();
  });

  document.querySelectorAll('.sr-tab').forEach(tab => {
    tab.addEventListener('click', () => {
      document.querySelectorAll('.sr-tab').forEach(t => t.classList.remove('active'));
      tab.classList.add('active');
      renderSkillsGrid(tab.dataset.filter);
    });
  });
});
