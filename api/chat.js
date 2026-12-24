export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Método não permitido' });
  }

  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) {
    return res.status(500).json({ error: 'GROQ_API_KEY não configurada na Vercel.' });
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
      .map((ex) => `${ex.id}|${ex.name}|${ex.target}|${ex.equipmentLabel}`)
      .join('\n');

    const stepId = step === 'workout_B' ? 'B' : step === 'workout_C' ? 'C' : 'A';
    const stepLabel =
      step === 'workout_A'
        ? 'Treino A (Peito, Ombro e Tríceps)'
        : step === 'workout_B'
        ? 'Treino B (Costas e Bíceps)'
        : 'Treino C (Pernas, Core e Cardio)';

    const currentWorkoutText = currentWorkout?.exercises?.length
      ? JSON.stringify(
          currentWorkout.exercises.map((e, i) => ({
            ordem: i + 1,
            id: String(e.catalogId || e.id),
            name: e.name,
            target: e.target,
            plannedSets: e.plannedSets,
            currentReps: e.currentReps
          })),
          null,
          2
        )
      : 'Nenhum treino gerado ainda para este passo.';

    const pausedText =
      pausedExercises.length > 0
        ? pausedExercises.map((e) => `- ${e.name} (ID: ${e.id})`).join('\n')
        : 'Nenhum ainda.';

    const systemInstruction = `Você é o Coach FitFLOW, um personal trainer brasileiro acolhedor, direto e muito atento.

Fale de forma natural e curta no campo "reply" (2 a 3 frases, sem markdown pesado, pois será lido em voz alta).

DADOS DO ALUNO:
- Objetivo: ${profile.goal || 'hipertrofia'}
- Preferência: ${profile.equipmentPref || 'misto'}
- Altura: ${profile.heightCm || 175} cm | Peso: ${profile.currentWeight || 65} kg -> Meta: ${profile.targetWeight || 80} kg
- Frequência: ${profile.daysPerWeek || 3}x/semana
- Passo atual: ${stepLabel}

TREINO ATUAL NA TELA DO ALUNO:
${currentWorkoutText}

EXERCÍCIOS EM PAUSA (RECUSADOS):
${pausedText}

CATÁLOGO DISPONÍVEL (use APENAS estes IDs exatos):
${catalogText}

REGRAS ESTRITAS:
1. NUNCA invente IDs que não estão no catálogo acima. Copie o ID exatamente como aparece antes da primeira barra "|".
2. NUNCA repita o mesmo ID na lista.
3. SE JÁ EXISTE UM TREINO ATUAL:
   - Se o aluno pedir para TROCAR um exercício, mantenha todos os outros iguais e substitua SOMENTE o exercício pedido.
   - Se o aluno pedir para REORDENAR (ex.: intercalar músculos), mantenha os mesmos IDs e apenas mude a ordem deles no array "exercises".
   - Nunca remova um exercício que o aluno não pediu para remover.
4. SE FOR A PRIMEIRA VEZ NO PASSO (nenhum treino atual): crie entre 6 e 7 exercícios distintos respeitando o grupo do treino.
5. Responda SOMENTE um JSON puro e válido, sem texto fora das chaves { }:

{
  "reply": "Sua mensagem curta e humana para o aluno",
  "workout": {
    "id": "${stepId}",
    "name": "${stepLabel}",
    "group": "${stepId === 'A' ? 'PEITO • OMBRO • TRÍCEPS' : stepId === 'B' ? 'COSTAS • BÍCEPS' : 'PERNAS • CORE'}",
    "subtitle": "${stepId === 'A' ? 'Peitoral • Deltoides • Tríceps' : stepId === 'B' ? 'Dorsais • Bíceps' : 'Quadríceps • Posterior • Core • Cardio'}",
    "cardio": "${stepId === 'C' ? '15 min de esteira inclinada pós-treino' : '10 min de caminhada leve ou bike pós-treino'}",
    "exercises": [
      { "id": "ID_EXATO_DO_CATALOGO", "plannedSets": 4, "currentReps": "10", "currentWeight": "20" }
    ]
  }
}`;

    const formattedMessages = [
      { role: 'system', content: systemInstruction },
      ...messages.map((m) => ({
        role: m.role === 'user' ? 'user' : 'assistant',
        content: m.text
      }))
    ];

    const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer ' + apiKey
      },
      body: JSON.stringify({
        model: 'openai/gpt-oss-120b',
        messages: formattedMessages,
        temperature: 0.2
      })
    });

    const data = await response.json();
    if (!response.ok) {
      return res.status(response.status).json({
        error: data?.error?.message || 'Erro ao chamar a API do Groq.'
      });
    }

    const rawContent = (data?.choices?.[0]?.message?.content || '').trim();
    const cleaned = rawContent
      .replace(/```json/gi, '')
      .replace(/```/g, '')
      .trim();

    const firstBrace = cleaned.indexOf('{');
    const lastBrace = cleaned.lastIndexOf('}');
    const jsonString =
      firstBrace !== -1 && lastBrace !== -1
        ? cleaned.slice(firstBrace, lastBrace + 1)
        : cleaned;

    let parsed = null;
    try {
      parsed = JSON.parse(jsonString);
    } catch (parseErr) {
      console.warn('Falha ao parsear JSON do Groq:', parseErr);
      return res.status(200).json({
        reply: cleaned || 'Não consegui montar a resposta agora. Tenta falar de outro jeito?',
        workout: null
      });
    }

    return res.status(200).json({
      reply: parsed.reply || 'Pronto, dá uma olhada como ficou!',
      workout: parsed.workout || null
    });
  } catch (err) {
    console.error('Erro em /api/chat (Groq):', err);
    return res.status(500).json({ error: 'Erro interno no servidor de IA.' });
  }
}
