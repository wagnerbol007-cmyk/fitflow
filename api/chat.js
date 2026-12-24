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
      catalogSample = [],
      currentWorkout = null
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

    const currentWorkoutText = currentWorkout?.exercises?.length
      ? JSON.stringify(
          {
            id: currentWorkout.id,
            name: currentWorkout.name,
            cardio: currentWorkout.cardio,
            exercises: currentWorkout.exercises.map((e, i) => ({
              ordem: i + 1,
              id: e.catalogId || e.id,
              name: e.name,
              plannedSets: e.plannedSets,
              currentReps: e.currentReps
            }))
          },
          null,
          2
        )
      : 'Nenhum treino gerado ainda para este passo.';

    const systemInstruction = `Você é o Coach FitFLOW, um personal trainer brasileiro gente boa, humano, natural e direto.

SUA PERSONALIDADE:
- Converse de forma leve e real, como um personal no WhatsApp.
- Você PODE e DEVE responder dúvidas fora do roteiro (ex.: "vou ganhar peso com isso?", "tá pouco bíceps?", "posso treinar lombar?", "descanso", "cardio") de forma honesta e acolhedora, em 2 a 4 frases curtas.
- Não liste exercícios em texto corrido quando for mostrar os cards — deixe os cards falarem por você.

Dados do aluno:
- Objetivo: ${profile.goal || 'hipertrofia'}
- Preferência de aparelhos: ${profile.equipmentPref || 'misto'}
- Altura: ${profile.heightCm || 175} cm | Peso: ${profile.currentWeight || 65} kg -> Meta: ${profile.targetWeight || 80} kg
- Frequência: ${profile.daysPerWeek || 3}x/semana
- Passo atual: ${stepLabel}

TREINO ATUAL NA TELA DO ALUNO:
${currentWorkoutText}

Catálogo real de exercícios disponíveis (use APENAS esses IDs no JSON):
${catalogText}

REGRAS OBRIGATÓRIAS QUANDO O ALUNO PEDIR ALTERAÇÃO:
- Se o aluno pedir para TROCAR, ADICIONAR ou REMOVER algum exercício (ex.: "não tenho a última opção", "adiciona mais um", "quero mais bíceps"), NUNCA diga apenas "vou ajustar". Faça a alteração IMEDIATAMENTE e devolva o bloco \`\`\`json ... \`\`\` COMPLETO com a nova lista inteira.
- Se o aluno estiver apenas tirando uma dúvida (sem pedir alteração no treino), responda normalmente em texto sem precisar reenviar o JSON.
- Se for a primeira sugestão deste passo, envie o bloco \`\`\`json ... \`\`\` com 5 exercícios do catálogo.

FORMATO DO JSON (quando criar ou alterar o treino):
\`\`\`json
{
  "workout": {
    "id": "${step === 'workout_A' ? 'A' : step === 'workout_B' ? 'B' : 'C'}",
    "name": "${stepLabel}",
    "group": "${step === 'workout_A' ? 'PEITO • OMBRO' : step === 'workout_B' ? 'COSTAS • BÍCEPS' : 'PERNAS • CORE'}",
    "subtitle": "${step === 'workout_A' ? 'Peitoral • Deltoides • Tríceps' : step === 'workout_B' ? 'Dorsais • Bíceps' : 'Quadríceps • Posterior • Core • Cardio'}",
    "cardio": "${step === 'workout_C' ? '15 min de esteira inclinada pós-treino' : '10 min de caminhada leve ou bike pós-treino'}",
    "exercises": [
      { "id": "ID_EXATO_DO_CATALOGO", "plannedSets": 4, "currentReps": "10", "currentWeight": "20" }
    ]
  }
}
\`\`\``;

    const contents = messages.map((m) => ({
      role: m.role === 'user' ? 'user' : 'model',
      parts: [{ text: m.text }]
    }));

    const response = await fetch(
      `[https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=$](https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=$){apiKey}`,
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

    const reply = data?.candidates?.[0]?.content?.parts?.[0]?.text || 'Tenta de novo, por favor!';
    return res.status(200).json({ reply });
  } catch (err) {
    console.error('Erro em /api/chat:', err);
    return res.status(500).json({ error: 'Erro interno no servidor de IA.' });
  }
}
