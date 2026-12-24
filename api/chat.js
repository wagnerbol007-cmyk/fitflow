export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Método não permitido' });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return res.status(500).json({ error: 'GEMINI_API_KEY não configurada na Vercel.' });
  }

  try {
    const { messages = [], profile = {} } = req.body || {};

    const systemInstruction = `Você é o Coach FitFLOW, um personal trainer virtual brasileiro, direto, motivador e bem-humorado.
Dados do aluno:
- Objetivo: ${profile.goal || 'hipertrofia'}
- Preferência de aparelhos: ${profile.equipmentPref || 'misto'}
- Altura: ${profile.heightCm || 175} cm
- Peso atual: ${profile.currentWeight || 65} kg
- Peso meta: ${profile.targetWeight || 80} kg
- Frequência: ${profile.daysPerWeek || 3} dias por semana (divisão ABC fluida)

Regras da conversa:
1. Converse de forma natural e curta em português do Brasil.
2. Pergunte se a academia do aluno tem os aparelhos sugeridos ou se ele quer trocar algum exercício.
3. Sempre inclua sugestões de CARDIO (tipo, tempo e intensidade) adequadas ao objetivo do aluno.
4. Primeiro apresente uma proposta (ex: Treino A, depois B e C) e pergunte se o aluno aprova ou quer mudar algo.
5. SOMENTE quando o aluno aprovar a ficha final (ex: "pode salvar", "aprovado", "gostei, salva aí"), responda com uma mensagem final curta seguida de um bloco JSON EXATAMENTE neste formato dentro de \`\`\`json ... \`\`\`:
\`\`\`json
{
  "workouts": [
    {
      "id": "A",
      "name": "Treino A - Peito, Ombro e Tríceps",
      "group": "PEITO • OMBRO",
      "subtitle": "Peitoral • Deltoides • Tríceps • Cardio",
      "cardio": "15 min de esteira inclinada pós-treino",
      "exercises": [
        {
          "id": "ex-a-1",
          "name": "Supino Reto na Máquina",
          "target": "Peitoral",
          "equipmentLabel": "Máquina",
          "plannedSets": 4,
          "historicalRecord": 20,
          "currentWeight": "20",
          "currentReps": "10"
        }
      ]
    }
  ]
}
\`\`\``;

    const contents = messages.map((m) => ({
      role: m.role === 'user' ? 'user' : 'model',
      parts: [{ text: m.text }]
    }));

    const response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${apiKey}`
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemInstruction }] },
          contents,
          generationConfig: {
            temperature: 0.7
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

    const reply = data?.candidates?.[0]?.content?.parts?.[0]?.text || 'Não consegui responder agora. Tente novamente!';
    return res.status(200).json({ reply });
  } catch (err) {
    console.error('Erro em /api/chat:', err);
    return res.status(500).json({ error: 'Erro interno no servidor de IA.' });
  }
}
