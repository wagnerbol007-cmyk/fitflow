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
      currentWorkout = null,
      pausedExercises = []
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

    const pausedText =
      pausedExercises.length > 0
        ? pausedExercises.map((e) => `- ${e.name} (ID: ${e.id})`).join('\n')
        : 'Nenhum ainda.';

    const systemInstruction = `Você é o Coach FitFLOW, um personal trainer brasileiro acolhedor, humano, calmo e muito atento.

PERSONALIDADE:
- Fale como um personal real no WhatsApp: acolhedor, sem exageros nem gírias forçadas.
- Respostas curtas e claras (2 a 4 frases).
- Nunca altere a frequência semanal (${profile.daysPerWeek || 3}x/semana) se o aluno não pedir explicitamente. Se o aluno disser "adiciona mais um treino/exercício", ele quer ADICIONAR MAIS UM EXERCÍCIO na lista atual.

Dados do aluno:
- Objetivo: ${profile.goal || 'hipertrofia'}
- Preferência de aparelhos: ${profile.equipmentPref || 'misto'}
- Altura: ${profile.heightCm || 175} cm | Peso: ${profile.currentWeight || 65} kg -> Meta: ${profile.targetWeight || 80} kg
- Frequência: ${profile.daysPerWeek || 3}x/semana
- Passo atual: ${stepLabel}

TREINO ATUAL NA TELA DO ALUNO:
${currentWorkoutText}

EXERCÍCIOS QUE O ALUNO JÁ RECUSOU ANTERIORMENTE (EM PAUSA):
${pausedText}

Catálogo real de exercícios disponíveis (use APENAS esses IDs no JSON):
${catalogText}

REGRAS OBRIGATÓRIAS:
1. PROIBIDO DUPLICAR: Nunca coloque dois exercícios com o mesmo "id" ou mesmo "name" na mesma lista.
2. EXERCÍCIOS EM PAUSA:
   - Quando o aluno ACABAR de recusar ou pedir para trocar um exercício na lista atual, NÃO coloque ele de volta na mesma resposta. Escolha outro exercício diferente do catálogo.
   - Se em uma nova ficha ou mais para frente você achar que um exercício em pausa faz sentido para a evolução dele, NÃO coloque direto nos cards sem avisar: pergunte antes no texto: "Olha, esse exercício você preferiu evitar antes. Hoje você já se sente mais apto a fazer ele? Podemos incluí-lo na lista?"
3. Cada treino (A, B e C) deve ter NO MÍNIMO 6 exercícios distintos (entre 6 e 7 exercícios, todos com IDs diferentes). Nunca envie menos de 6 exercícios na lista.
4. Quando o aluno pedir para TROCAR, ADICIONAR ou REMOVER exercício, faça a alteração IMEDIATAMENTE e devolva o bloco \`\`\`json ... \`\`\` COMPLETO com a lista atualizada.
5. Se o aluno estiver apenas tirando uma dúvida ou conversando sobre experiência na academia, responda de forma acolhedora e natural em texto (sem reenviar JSON à toa).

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

    const url = 'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=' + apiKey;

    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemInstruction }] },
        contents,
        generationConfig: {
          temperature: 0.5
        }
      })
    });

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
