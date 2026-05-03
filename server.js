// ================================================
//  SkillRadar — Express Server (MEJORADO)
// ================================================

require('dotenv').config();
const express = require('express');
const path = require('path');
const cors = require('cors');

// 👇 Compatible con Node 18+ y versiones antiguas
let fetch;
try {
  fetch = global.fetch || require('node-fetch');
} catch {
  fetch = require('node-fetch');
}

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// ── Health / config check ────────────────────────
app.get('/api/config', (req, res) => {
  const hasAdzuna = !!(process.env.ADZUNA_APP_ID && process.env.ADZUNA_API_KEY);
  const hasGemini = !!process.env.GEMINI_API_KEY;
  res.json({ hasAdzuna, hasGemini });
});

// ── Adzuna proxy ─────────────────────────────────
app.get('/api/jobs', async (req, res) => {
  const { q, country = 'co', results = 30 } = req.query;

  if (!q) return res.status(400).json({ error: 'Parámetro "q" requerido.' });

  const appId = process.env.ADZUNA_APP_ID;
  const apiKey = process.env.ADZUNA_API_KEY;

  if (!appId || !apiKey) {
    return res.status(500).json({
      error: 'ADZUNA_APP_ID y ADZUNA_API_KEY no están configurados en el .env.'
    });
  }

  try {
    const encoded = encodeURIComponent(q);
    const url =
      `https://api.adzuna.com/v1/api/jobs/${country}/search/1` +
      `?app_id=${appId}&app_key=${apiKey}` +
      `&results_per_page=${results}&what=${encoded}&content-type=application/json`;

    const response = await fetch(url);
    const body = await response.json();

    if (!response.ok) {
      return res.status(response.status).json({
        error: body?.exception || 'Error de Adzuna API.'
      });
    }

    res.json({
      results: body.results || [],
      count: body.count || 0
    });

  } catch (err) {
    console.error('[Adzuna]', err.message);
    res.status(500).json({ error: err.message });
  }
});

// ── Gemini proxy (SOLO DESCRIPTIONS) ─────────────
app.post('/api/analyze', async (req, res) => {
  const { jobs, jobTitle } = req.body;

  if (!jobs || !Array.isArray(jobs) || jobs.length === 0) {
    return res.status(400).json({
      error: 'Se requiere un array "jobs" con vacantes.'
    });
  }

  const geminiKey = process.env.GEMINI_API_KEY;
  if (!geminiKey) {
    return res.status(500).json({
      error: 'GEMINI_API_KEY no está configurado en el .env.'
    });
  }

  // 👇 SOLO descriptions (optimizado)
  const descriptions = jobs
    .map(j => (j.description || '').slice(0, 300))
    .filter(Boolean); // elimina vacíos

  const prompt = `You are a job market analyst.

Analyze the following job descriptions for "${jobTitle}" positions.

Extract ALL technical and professional skills mentioned.

Rules:
- Count how many descriptions mention each skill
- Classify:
  - trending: >40%
  - stable: 20-40%
  - declining: <20%

Return ONLY JSON:

{
  "skills": [
    {
      "name": "skill name",
      "count": number,
      "percentage": number,
      "trend": "trending" | "stable" | "declining",
      "category": "language" | "framework" | "tool" | "platform" | "soft_skill" | "methodology" | "other"
    }
  ],
  "total_listings_analyzed": ${descriptions.length},
  "top_insight": "one sentence insight"
}

Descriptions:
${JSON.stringify(descriptions)}`;

  try {
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${geminiKey}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: {
            temperature: 0.1,
            maxOutputTokens: 2048
          }
        })
      }
    );

    const data = await response.json();

    if (!response.ok) {
      return res.status(response.status).json({
        error: data?.error?.message || 'Error de Gemini API.'
      });
    }

    if (!data.candidates || !data.candidates.length) {
      return res.status(500).json({
        error: 'Gemini no devolvió resultados válidos.'
      });
    }

    let raw = data.candidates[0].content.parts[0].text || '';

    // limpiar markdown
    raw = raw.replace(/```json\n?|```\n?/g, '').trim();

    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return res.status(500).json({
        error: 'Gemini devolvió JSON inválido.',
        raw: raw.slice(0, 300)
      });
    }

    res.json(parsed);

  } catch (err) {
    console.error('[Gemini]', err.message);
    res.status(500).json({ error: err.message });
  }
});

// ── Start ───────────────────────────────────────
app.listen(PORT, () => {
  console.log(`\n◈ SkillRadar corriendo en http://localhost:${PORT}`);
  console.log(`◈ Adzuna: ${process.env.ADZUNA_APP_ID ? '✓' : '✗'}`);
  console.log(`◈ Gemini: ${process.env.GEMINI_API_KEY ? '✓' : '✗'}\n`);
});