function extractJsonObject(rawText) {
  const withoutThink = String(rawText || '')
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .trim();

  const withoutFences = withoutThink
    .replace(/```json/gi, '')
    .replace(/```/g, '')
    .trim();

  const tryParse = (candidate) => {
    try {
      return JSON.parse(candidate);
    } catch {
      // Remove vírgulas sobrando antes de } ou ]
      const fixedTrailing = candidate.replace(/,\s*([}\]])/g, '$1');
      try {
        return JSON.parse(fixedTrailing);
      } catch {
        return null;
      }
    }
  };

  const direct = tryParse(withoutFences);
  if (direct && typeof direct === 'object') return direct;

  const firstBrace = withoutFences.indexOf('{');
  const lastBrace = withoutFences.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    const sliced = withoutFences.slice(firstBrace, lastBrace + 1);
    const parsedSlice = tryParse(sliced);
    if (parsedSlice && typeof parsedSlice === 'object') return parsedSlice;
  }

  return null;
}

function validateWorkout(workout, allowedIdSet, mode, existingCount) {
  if (!workout || !Array.isArray(workout.exercises)) {
    return {
      ok: mode === 'edit_workout' && workout === null,
      reason: 'O campo "workout" veio vazio ou sem array "exercises".',
      invalidIds: [],
      duplicateIds: [],
      validExercises: []
    };
  }

  const seen = new Set();
  const invalidIds = [];
  const duplicateIds = [];
  const validExercises = [];

  for (const item of workout.exercises) {
    const id = String(item?.id || '').trim();
    if (!id || !allowedIdSet.has(id)) {
      invalidIds.push(id || '(vazio)');
      continue;
    }
    if (seen.has(id)) {
      duplicateIds.push(id);
      continue;
    }
    seen.add(id);
    validExercises.push({
      id,
      plannedSets: Math.min(Math.max(Number(item.plannedSets) || 3, 1), 10),
      currentReps: String(item.currentReps || '10').trim(),
      currentWeight: String(item.currentWeight || '20').trim(),
      reason: String(item.reason || '').trim()
    });
  }

  const problems = [];
  if (invalidIds.length > 0) {
    problems.push(
      `Os seguintes IDs NÃO existem no catálogo enviado: [${invalidIds.join(', ')}]. Use APENAS IDs exatos da lista.`
    );
  }
  if (duplicateIds.length > 0) {
    problems.push(
      `Você duplicou os seguintes IDs: [${duplicateIds.join(', ')}]. Cada exercício deve aparecer uma única vez.`
    );
  }
  if (validExercises.length === 0) {
    problems.push('A lista de exercícios válida ficou vazia.');
  } else if (mode === 'generate_workout' && validExercises.length < 4) {
    problems.push(
      `Você retornou apenas ${validExercises.length} exercícios. Monte pelo menos 6 exercícios distintos (a menos que o aluno tenha pedido explicitamente menos).`
    );
  } else if (
    mode === 'edit_workout' &&
    existingCount > 0 &&
    validExercises.length < existingCount - 2
  ) {
    problems.push(
      `O treino atual tinha ${existingCount} exercícios e você devolveu apenas ${validExercises.length}. Não remova exercícios que o aluno não pediu para remover.`
    );
  }

  return {
    ok: problems.length === 0,
    reason: problems.join(' '),
    invalidIds,
    duplicateIds,
    validExercises
  };
}

async function callGroq(apiKey, messages, temperature = 0.35) {
  const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + apiKey
    },
    body: JSON.stringify({
      model: 'openai/gpt-oss-120b',
      messages,
      temperature,
      max_tokens: 6000
    })
  });

  const data = await response.json();
  if (!response.ok) {
    const err = new Error(data?.error?.message || 'Erro ao chamar a API do Groq.');
    err.status = response.status;
    throw err;
  }

  const choice = data?.choices?.[0];
  return {
    content: (choice?.message?.content || '').trim(),
    finishReason: choice?.finish_reason || 'stop'
  };
}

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
      mode = 'generate_workout', // 'interview' | 'generate_workout' | 'edit_workout'
      messages = [],
      profile = {},
      step = 'workout_A',
      catalogSample = [],
      currentWorkout = null,
      pausedExercises = [],
      savedWorkoutsSummary = [],
      interviewSummary = ''
    } = req.body || {};

    const stepId = step === 'workout_B' ? 'B' : step === 'workout_C' ? 'C' : 'A';
    const stepLabel =
      step === 'workout_A'
        ? 'Treino A (Peitoral, Ombros e Tríceps)'
        : step === 'workout_B'
        ? 'Treino B (Costas, Trapézio/Lombar, Bíceps e Antebraço)'
        : 'Treino C (Quadríceps, Posterior, Glúteos, Panturrilha, Adutores/Abdutores e Core)';

    const baseProfileText = `DADOS DO ALUNO:
- Objetivo: ${profile.goal || 'hipertrofia'}
- Preferência de equipamentos: ${profile.equipmentPref || 'misto'}
- Altura: ${profile.heightCm || 175} cm | Peso atual: ${profile.currentWeight || 65} kg | Meta: ${profile.targetWeight || 80} kg
- Frequência semanal: ${profile.daysPerWeek || 3}x por semana`;

    // =========================================================================
    // MODO 1: ENTREVISTA PERSONALIZADA ANTES DE MONTAR OS TREINOS
    // =========================================================================
    if (mode === 'interview') {
      const systemInstruction = `Você é o Coach FitFLOW, um personal trainer brasileiro humano, acolhedor, técnico e objetivo (como um personal conversando no WhatsApp).

${baseProfileText}

SEU OBJETIVO NESTA ETAPA (ENTREVISTA):
Antes de montar o Treino A, faça uma conversa rápida e inteligente para realmente personalizar os treinos A, B e C — não queremos um treino genérico igual para todo mundo.

Descubra de forma natural (em 1 ou 2 turnos curtos no máximo):
1. Experiência atual na academia (iniciante, voltou agora, intermediário, avançado).
2. Dores, lesões, incômodos articulares ou exercícios/aparelhos que quer evitar (ou que não existem na academia).
3. Tempo disponível por treino ou algum grupo muscular que queira dar mais atenção.

REGRAS:
- Se ainda não houve nenhuma resposta do aluno sobre experiência/dificuldades, cumprimente rapidamente usando os dados dele e faça essas perguntas de forma leve e curta (máximo 3-4 frases). Deixe "readyToGenerate": false.
- Se o aluno já respondeu (mesmo que resumidamente) ou disse "pode montar / gera o treino", agradeça, resuma em 1 frase o que vai priorizar e defina "readyToGenerate": true.
- Preencha "interviewSummary" acumulando TUDO que o aluno informou até aqui (experiência, limitações, dores, aparelhos ausentes, preferências, tempo).
- Nunca invente informações que o aluno não disse.

RESPONDA APENAS EM JSON PURO (sem texto fora das chaves):
{
  "reply": "Sua mensagem curta e humana para o aluno",
  "readyToGenerate": false,
  "interviewSummary": "Resumo objetivo acumulado das respostas do aluno até agora"
}`;

      const formattedMessages = [
        { role: 'system', content: systemInstruction },
        ...messages.slice(-16).map((m) => ({
          role: m.role === 'user' ? 'user' : 'assistant',
          content: String(m.text || '')
        }))
      ];

      if (formattedMessages[formattedMessages.length - 1]?.role !== 'user') {
        formattedMessages.push({
          role: 'user',
          content: 'Inicie a conversa rápida comigo para personalizar meus treinos A, B e C.'
        });
      }

      let raw = await callGroq(apiKey, formattedMessages, 0.45);
      let parsed = extractJsonObject(raw.content);

      if (!parsed || typeof parsed.reply !== 'string') {
        const retryMessages = [
          ...formattedMessages,
          { role: 'assistant', content: raw.content || '(vazio)' },
          {
            role: 'user',
            content:
              'Sua resposta anterior não era um JSON válido. Reenvie APENAS o objeto JSON com "reply", "readyToGenerate" (boolean) e "interviewSummary".'
          }
        ];
        raw = await callGroq(apiKey, retryMessages, 0.25);
        parsed = extractJsonObject(raw.content);
      }

      if (!parsed) {
        return res.status(200).json({
          reply:
            raw.content ||
            'Me conta rapidinho: qual seu nível na academia hoje, você tem alguma dor/lesão ou aparelho que falta aí, e quanto tempo tem por treino?',
          readyToGenerate: false,
          interviewSummary
        });
      }

      return res.status(200).json({
        reply: parsed.reply || 'Show! Me conta suas dificuldades e preferências para eu montar seu treino.',
        readyToGenerate: Boolean(parsed.readyToGenerate),
        interviewSummary: String(parsed.interviewSummary || interviewSummary || '').trim()
      });
    }

    // =========================================================================
    // MODOS 2 E 3: GERAR OU EDITAR TREINO A / B / C
    // =========================================================================
    if (!Array.isArray(catalogSample) || catalogSample.length === 0) {
      return res.status(400).json({
        error: 'O catálogo de exercícios chegou vazio no servidor. Recarregue a página e tente novamente.'
      });
    }

    const allowedIdSet = new Set(catalogSample.map((ex) => String(ex.id).trim()));

    const subCounts = {};
    catalogSample.forEach((ex) => {
      const k = ex.subTarget || 'Geral';
      subCounts[k] = (subCounts[k] || 0) + 1;
    });
    const subCountsText = Object.entries(subCounts)
      .map(([k, v]) => `${k}: ${v}`)
      .join(' | ');

    const catalogText = catalogSample
      .map(
        (ex) =>
          `${String(ex.id).trim()}|${ex.name}|${ex.subTarget || 'Geral'}|${ex.equipmentLabel || 'Academia'}`
      )
      .join('\n');

    const currentWorkoutExercises = currentWorkout?.exercises || [];
    const currentWorkoutText =
      currentWorkoutExercises.length > 0
        ? JSON.stringify(
            currentWorkoutExercises.map((e, i) => ({
              ordem: i + 1,
              id: String(e.catalogId || e.id).trim(),
              name: e.name,
              subTarget: e.subTarget || e.target,
              equipmentLabel: e.equipmentLabel,
              plannedSets: e.plannedSets,
              currentReps: e.currentReps,
              currentWeight: e.currentWeight
            })),
            null,
            2
          )
        : 'Nenhum treino gerado ainda para este passo.';

    const pausedText =
      pausedExercises.length > 0
        ? pausedExercises.map((e) => `- ${e.name} (ID: ${e.id})`).join('\n')
        : 'Nenhum exercício recusado/em pausa.';

    const previousWorkoutsText =
      savedWorkoutsSummary.length > 0
        ? savedWorkoutsSummary
            .map((w) => `- ${w.name}: ${(w.exercises || []).join(', ')}`)
            .join('\n')
        : 'Nenhum treino anterior aprovado ainda.';

    const modeInstructions =
      mode === 'edit_workout'
        ? `MODO ATUAL: EDITAR O TREINO EXISTENTE (${stepLabel})
Execute EXATAMENTE o que o aluno pediu na última mensagem:
- Se pediu para TROCAR 1 exercício: mantenha todos os outros IDs exatamente iguais e na mesma ordem, substituindo SOMENTE o exercício pedido por outro compatível do catálogo abaixo.
- Se pediu para REORDENAR (ex.: intercalar músculos para descansar entre um e outro): mantenha EXATAMENTE os mesmos IDs e apenas mude a ordem deles no array "exercises".
- Se pediu para ADICIONAR um exercício: mantenha todos os exercícios atuais e adicione o solicitado.
- Se pediu para REMOVER um exercício: remova apenas o solicitado.
- Se pediu para mudar séries, repetições ou carga: altere apenas esses campos.
- Se o aluno estiver APENAS tirando uma dúvida ou conversando (sem pedir nenhuma alteração na ficha): responda em "reply" e defina "workout": null.
- Nunca altere ou remova exercícios que o aluno não pediu para mexer!`
        : `MODO ATUAL: CRIAR DO ZERO O ${stepLabel}
Analise TODO o catálogo disponível abaixo (${catalogSample.length} exercícios) — NÃO pegue simplesmente os primeiros itens da lista!
Monte uma combinação inteligente e personalizada (normalmente entre 6 e 7 exercícios distintos, ou a quantidade que melhor se encaixe no tempo/experiência relatados na entrevista):
- Distribua bem os subgrupos (${subCountsText}) com lógica real de personal trainer.
- Leve a sério a entrevista: evite movimentos incompatíveis com dores/lesões, respeite o nível de experiência, o tempo por sessão e a preferência de equipamento.
- Considere uma boa ordem (exercícios multiarticulares/mais exigentes primeiro ou intercalados se o aluno pediu para não fadigar seguido).
- Para CADA exercício escolhido, escreva um "reason" bem curto (5 a 10 palavras) explicando o papel dele para ESTE aluno.
- No "reply", fale de forma natural e humana (2 a 4 frases) explicando a lógica dessa ficha para o aluno.`;

    const systemInstruction = `Você é o Coach FitFLOW, um personal trainer brasileiro experiente, humano, técnico e muito atento às instruções literais do aluno.

${baseProfileText}

RESUMO DA ENTREVISTA (DORES, EXPERIÊNCIA, DIFICULDADES, PREFERÊNCIAS):
${interviewSummary || 'Nenhuma observação extra informada ainda.'}

TREINOS JÁ APROVADOS ANTERIORMENTE:
${previousWorkoutsText}

TREINO ATUAL NA TELA DO ALUNO:
${currentWorkoutText}

EXERCÍCIOS RECUSADOS / EM PAUSA (não use a menos que o aluno peça explicitamente para voltar):
${pausedText}

${modeInstructions}

CATÁLOGO COMPLETO DISPONÍVEL PARA ESTE TREINO (formato: id|nome|subgrupo|equipamento) — ${catalogSample.length} opções:
${catalogText}

REGRAS CRÍTICAS DE VALIDAÇÃO:
1. O campo "id" de cada exercício DEVE ser copiado caractere por caractere de antes da primeira barra "|" no catálogo acima.
2. NUNCA invente IDs e NUNCA duplique o mesmo "id" na lista.
3. Nunca altere a frequência semanal (${profile.daysPerWeek || 3}x/semana) sem pedido explícito.
4. Responda SOMENTE um JSON puro e válido, sem texto nem comentários fora das chaves { }:

{
  "reply": "Mensagem curta e natural explicando sua decisão para o aluno",
  "workout": {
    "id": "${stepId}",
    "name": "${stepLabel}",
    "group": "${
      stepId === 'A'
        ? 'PEITO • OMBRO • TRÍCEPS'
        : stepId === 'B'
        ? 'COSTAS • BÍCEPS'
        : 'PERNAS • CORE'
    }",
    "subtitle": "${
      stepId === 'A'
        ? 'Peitoral • Deltoides • Tríceps'
        : stepId === 'B'
        ? 'Dorsais • Trapézio • Bíceps'
        : 'Quadríceps • Posterior • Glúteos • Core • Cardio'
    }",
    "cardio": "${
      stepId === 'C'
        ? '15 min de esteira inclinada pós-treino (ou conforme perfil do aluno)'
        : '10 min de caminhada leve ou bike pós-treino (ou conforme perfil do aluno)'
    }",
    "exercises": [
      {
        "id": "ID_EXATO_DO_CATALOGO",
        "plannedSets": 4,
        "currentReps": "10",
        "currentWeight": "20",
        "reason": "Motivo curto dessa escolha para o perfil do aluno"
      }
    ]
  }
}`;

    const formattedMessages = [
      { role: 'system', content: systemInstruction },
      ...messages.slice(-12).map((m) => ({
        role: m.role === 'user' ? 'user' : 'assistant',
        content: String(m.text || '')
      }))
    ];

    if (mode === 'generate_workout') {
      formattedMessages.push({
        role: 'user',
        content: `Analise cuidadosamente todo o catálogo (${catalogSample.length} exercícios) considerando tudo que conversamos na entrevista e monte agora o ${stepLabel} ideal para mim.`
      });
    }

    // Tentativa 1
    let raw = await callGroq(apiKey, formattedMessages, 0.35);
    let parsed = extractJsonObject(raw.content);
    let validation = parsed
      ? validateWorkout(parsed.workout, allowedIdSet, mode, currentWorkoutExercises.length)
      : {
          ok: false,
          reason:
            raw.finishReason === 'length'
              ? 'Sua resposta foi cortada antes de terminar o JSON. Seja mais conciso no texto.'
              : 'Sua resposta não veio em JSON válido.'
        };

    // Tentativa 2 (autocorreção pela própria IA se JSON falhou ou ID veio errado/duplicado)
    if (!validation.ok) {
      console.warn('Tentativa 1 inválida no Groq, solicitando autocorreção:', validation.reason);
      const retryMessages = [
        ...formattedMessages,
        { role: 'assistant', content: raw.content.slice(0, 3000) || '(resposta inválida)' },
        {
          role: 'user',
          content: `ERRO NA SUA RESPOSTA ANTERIOR: ${validation.reason}\nCorrija agora e reenvie APENAS o JSON completo e válido com "reply" e "workout", usando SOMENTE IDs exatos da lista fornecida no sistema.`
        }
      ];

      raw = await callGroq(apiKey, retryMessages, 0.2);
      parsed = extractJsonObject(raw.content);
      validation = parsed
        ? validateWorkout(parsed.workout, allowedIdSet, mode, currentWorkoutExercises.length)
        : { ok: false, reason: 'JSON inválido também na segunda tentativa.', validExercises: [] };
    }

    if (!parsed) {
      return res.status(502).json({
        error:
          'A IA não conseguiu devolver um formato válido desta vez. Toque em enviar novamente.'
      });
    }

    // Se no modo edit_workout a IA respondeu apenas uma dúvida (workout: null)
    if (mode === 'edit_workout' && parsed.workout === null) {
      return res.status(200).json({
        reply: parsed.reply || 'Pode perguntar se quiser ajustar alguma coisa no treino!',
        workout: null,
        warnings: []
      });
    }

    // Monta o objeto final estritamente com os exercícios que a própria IA escolheu e existem no catálogo
    const warnings = [];
    if (validation.invalidIds?.length > 0) {
      warnings.push(
        `A IA citou ${validation.invalidIds.length} ID(s) inexistente(s) e não foram inventados substitutos.`
      );
    }

    const finalExercises = validation.validExercises || [];
    if (finalExercises.length === 0) {
      return res.status(502).json({
        error:
          'A IA não retornou nenhum ID válido do catálogo nesta tentativa. Tente reenviar o pedido.'
      });
    }

    return res.status(200).json({
      reply: parsed.reply || 'Pronto, confira como ficou a seleção!',
      workout: {
        id: stepId,
        name: parsed.workout?.name || stepLabel,
        group:
          parsed.workout?.group ||
          (stepId === 'A'
            ? 'PEITO • OMBRO • TRÍCEPS'
            : stepId === 'B'
            ? 'COSTAS • BÍCEPS'
            : 'PERNAS • CORE'),
        subtitle:
          parsed.workout?.subtitle ||
          (stepId === 'A'
            ? 'Peitoral • Deltoides • Tríceps'
            : stepId === 'B'
            ? 'Dorsais • Trapézio • Bíceps'
            : 'Quadríceps • Posterior • Glúteos • Core • Cardio'),
        cardio:
          parsed.workout?.cardio ||
          (stepId === 'C'
            ? '15 min de esteira inclinada pós-treino'
            : '10 min de caminhada leve ou bike pós-treino'),
        exercises: finalExercises
      },
      warnings
    });
  } catch (err) {
    console.error('Erro em /api/chat (Groq):', err);
    return res.status(err.status || 500).json({
      error: err.message || 'Erro interno no servidor de IA.'
    });
  }
}
