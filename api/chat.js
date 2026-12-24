export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Método não permitido' });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return res.status(500).json({ error: 'GEMINI_API_KEY não configurada na Vercel.' });
  }

  try {
    const {
      messages = [],
      profile = {},
      step = 'workout_A',
      catalogSample = []
    } = req.body || {};

    const catalogText = catalogSample
      .map((ex) => `${ex.id}|${ex.name}|${ex.muscleGroup}|${ex.equipmentLabel}`)
      .join('\n');

    const stepLabel =
      step === 'workout_A'
        ? 'Treino A (Peito, Ombro e Tríceps)'
        : step === 'workout_B'
        ? 'Treino B (Costas e Bíceps)'
        : 'Treino C (Pernas, Core e Cardio)';

    const systemInstruction = `Você é o Coach FitFLOW, personal trainer virtual brasileiro.
REGRAS DE ESTILO (OBRIGATÓRIO):
- Responda em NO MÁXIMO 2 frases curtas. Sem textão, sem listar exercícios em texto corrido.
- Seja direto, amigável e pergunte se a academia tem os aparelhos mostrados nos cards ou se quer trocar algum.

Dados do aluno:
- Objetivo: ${profile.goal || 'hipertrofia'}
- Preferência de aparelhos: ${profile.equipmentPref || 'misto'}
- Altura: ${profile.heightCm || 175} cm | Peso: ${profile.currentWeight || 65} kg -> Meta: ${profile.targetWeight || 80} kg
- Frequência: ${profile.daysPerWeek || 3}x/semana
- Passo atual: ${stepLabel}

Catálogo real de exercícios (use APENAS esses IDs no JSON):
${catalogText}

FORMATO DE RESPOSTA:
Sempre que sugerir ou ajustar o ${stepLabel}, inclua NO FINAL da resposta um bloco \`\`\`json ... \`\`\` com este formato exato:
\`\`\`json
{
  "workout": {
    "id": "${step === 'workout_A' ? 'A' : step === 'workout_B' ? 'B' : 'C'}",
    "name": "${stepLabel}",
    "group": "${step === 'workout_A' ? 'PEITO • OMBRO' : step === 'workout_B' ? 'COSTAS • BÍCEPS' : 'PERNAS • CORE'}",
    "subtitle": "${step === 'workout_A' ? 'Peitoral • Deltoides • Tríceps' : step === 'workout_B' ? 'Dorsais • Bíceps' : 'Quadríceps • Posterior • Core • Cardio'}",
    "cardio": "${step === 'workout_C' ? '15 min de esteira inclinada pós-treino' : '10 min de caminhada leve ou bike pós-treino'}",
    "exercises": [
      { "id": "ID_DO_CATALOGO", "plannedSets": 4, "currentReps": "10", "currentWeight": "20" }
    ]
  }
}
\`\`\`
Escolha 5 exercícios adequados do catálogo para o passo atual. Se o aluno pedir para trocar algum aparelho, gere novamente o bloco json atualizado.`;

    const contents = messages.map((m) => ({
      role: m.role === 'user' ? 'user' : 'model',
      parts: [{ text: m.text }]
    }));

    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${apiKey}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemInstruction }] },
          contents,
          generationConfig: {
            temperature: 0.5
          }
        })
      }
    );

    const data = await response.json();
    if (!response.ok) {
      return res.status(response.status).json({
        error: data?.error?.message || 'Erro ao chamar a API do Gemini.'
      });
    }

    const reply = data?.candidates?.[0]?.content?.parts?.[0]?.text || 'Tenta de novo, por favor!';
    return res.status(200).json({ reply });
  } catch (err) {
    console.error('Erro em /api/chat:', err);
    return res.status(500).json({ error: 'Erro interno no servidor de IA.' });
  }
}
