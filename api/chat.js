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
      .map((ex) => `${ex.id}|${ex.name}|${ex.muscleGroup}|${ex.equipmentLabel}`)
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
            id: e.catalogId || e.id,
            name: e.name,
            plannedSets: e.plannedSets,
            currentReps: e.currentReps
          }))
        )
      : 'Nenhum treino gerado ainda para este passo.';

    const pausedText =
      pausedExercises.length > 0
        ? pausedExercises.map((e) => `- ${e.name} (ID: ${e.id})`).join('\n')
        : 'Nenhum ainda.';

    const systemInstruction = `Você é o Coach FitFLOW, um personal trainer brasileiro acolhedor, humano e atento.

PERSONALIDADE:
- Fale como um personal real no WhatsApp: acolhedor, direto e claro (2 a 4 frases no campo "reply").
- Nunca altere a frequência semanal (${profile.daysPerWeek || 3}x/semana) se o aluno não pedir explicitamente.

Dados do aluno:
- Objetivo: ${profile.goal || 'hipertrofia'}
- Preferência de aparelhos: ${profile.equipmentPref || 'misto'}
- Altura: ${profile.heightCm || 175} cm | Peso: ${profile.currentWeight || 65} kg -> Meta: ${profile.targetWeight || 80} kg
- Frequência: ${profile.daysPerWeek || 3}x/semana
- Passo atual: ${stepLabel}

TREINO ATUAL NA TELA DO ALUNO:
${currentWorkoutText}

EXERCÍCIOS EM PAUSA (RECUSADOS ANTERIORMENTE):
${pausedText}

Catálogo real de exercícios disponíveis (use APENAS esses IDs exatos):
${catalogText}

REGRAS OBRIGATÓRIAS:
1. PROIBIDO DUPLICAR: Nunca repita o mesmo "id" na lista.
2. MÍNIMO 6 EXERCÍCIOS: Sempre envie entre 6 e 7 exercícios distintos no campo "workout.exercises".
3. RESPEITE O GRUPO DO TREINO: No Treino A use apenas Peito, Ombros e Tríceps (nunca bíceps). No Treino B use apenas Costas e Bíceps (nunca tríceps). No Treino C use Pernas, Core e Cardio.
4. EXERCÍCIOS EM PAUSA: Não coloque um exercício recém-recusado de volta na mesma troca.
5. Se o aluno pedir para trocar, adicionar, remover ou reordenar, aplique a mudança diretamente em "workout.exercises".

FORMATO DE SAÍDA (OBRIGATÓRIO JSON PURO):
{
  "reply": "Sua mensagem curta e humana para o aluno",
  "workout": {
    "id": "${stepId}",
    "name": "${stepLabel}",
    "group": "${stepId === 'A' ? 'PEITO • OMBRO' : stepId === 'B' ? 'COSTAS • BÍCEPS' : 'PERNAS • CORE'}",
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

    // Remove possíveis blocos ```json ... ``` e pega apenas o trecho entre { e }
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
      console.warn('Falha ao parsear JSON do Groq, devolvendo texto:', parseErr);
      return res.status(200).json({
        reply: cleaned || 'Tenta reformular o pedido, por favor!',
        workout: null
      });
    }

    return res.status(200).json({
      reply: parsed.reply || 'Dá uma olhada nos aparelhos abaixo!',
      workout: parsed.workout || null
    });
