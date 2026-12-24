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
    problems.push(`IDs inexistentes: [${invalidIds.join(', ')}].`);
  }
  if (duplicateIds.length > 0) {
    problems.push(`IDs duplicados: [${duplicateIds.join(', ')}].`);
  }
  if (validExercises.length === 0) {
    problems.push('Lista válida ficou vazia.');
  } else if (mode === 'generate_workout' && validExercises.length < 4) {
    problems.push(
      `Vieram apenas ${validExercises.length} exercícios. Escolha 6 a 7 distintos.`
    );
  } else if (
    mode === 'edit_workout' &&
    existingCount > 0 &&
    validExercises.length < existingCount - 2
  ) {
    problems.push(
      `O treino tinha ${existingCount} exercícios e vieram só ${validExercises.length}. Não remova sem pedido.`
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

function shortenSub(sub) {
  const map = {
    Peitoral: 'Peito',
    Ombros: 'Ombro',
    Tríceps: 'Tric',
    Costas: 'Costa',
    'Trapézio / Lombar': 'Trap',
    Bíceps: 'Bic',
    Antebraço: 'Anteb',
    Quadríceps: 'Quad',
    Posterior: 'Post',
    Glúteos: 'Glut',
    Panturrilha: 'Pant',
    'Adutores / Abdutores': 'Adut',
    'Core / Abdômen': 'Core'
  };
  return map[sub] || sub || 'Geral';
}

function formatGroqError(status, message) {
  const msg = String(message || '');
  if (status === 413 || /request too large/i.test(msg)) {
    return 'O pedido ficou grande demais para o limite por minuto do Groq. Aguarde uns 15 segundos e tente novamente.';
  }
  if (status === 429 || /rate limit|tokens per minute|TPM/i.test(msg)) {
    return 'Limite rápido de mensagens por minuto do Groq atingido. Aguarde 15 a 30 segundos e toque em tentar novamente.';
  }
  return msg || 'Erro ao chamar a API do Groq.';
}

async function callGroq(apiKey, messages, { temperature = 0.35, maxTokens = 1800 } = {}) {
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
      max_tokens: maxTokens
    })
  });

  const data = await response.json();
  if (!response.ok) {
    const err = new Error(formatGroqError(response.status, data?.error?.message));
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
        ? 'Treino A (Peito, Ombro e Tríceps)'
        : step === 'workout_B'
        ? 'Treino B (Costas e Bíceps)'
        : 'Treino C (Pernas, Core e Cardio)';

    const profileLine = `Aluno: obj=${profile.goal || 'hipertrofia'} | equip=${profile.equipmentPref || 'misto'} | ${profile.heightCm || 175}cm ${profile.currentWeight || 65}kg->${profile.targetWeight || 80}kg | freq=${profile.daysPerWeek || 3}x/sem`;

    // =========================================================================
    // MODO 1: ENTREVISTA RÁPIDA (baixo consumo de tokens)
    // =========================================================================
    if (mode === 'interview') {
      const systemInstruction = `Você é o Coach FitFLOW, personal trainer brasileiro humano e direto (estilo WhatsApp).
${profileLine}

Antes de gerar o Treino A, faça uma entrevista rápida (1 a 2 turnos curtos) para personalizar de verdade:
1. Experiência na academia.
2. Dores, lesões ou aparelhos que evita/não tem.
3. Tempo por sessão ou músculo que quer priorizar.

Regras:
- Se o aluno ainda não respondeu sobre isso, cumprimente em 1 frase e faça essas perguntas de forma leve (máx 3 frases), com "readyToGenerate": false.
- Se já respondeu (mesmo resumido) ou pediu para gerar, agradeça em 1 frase e coloque "readyToGenerate": true.
- Acumule tudo que o aluno disse em "interviewSummary" (se ele corrigiu a frequência semanal, registre também).
- Responda APENAS JSON puro:
{"reply":"...","readyToGenerate":false,"interviewSummary":"..."}`;

      const formattedMessages = [
        { role: 'system', content: systemInstruction },
        ...messages.slice(-8).map((m) => ({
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

      let raw = await callGroq(apiKey, formattedMessages, {
        temperature: 0.4,
        maxTokens: 900
      });
      let parsed = extractJsonObject(raw.content);

      if (!parsed || typeof parsed.reply !== 'string') {
        try {
          raw = await callGroq(
            apiKey,
            [
              ...formattedMessages,
              { role: 'assistant', content: raw.content.slice(0, 600) || '(vazio)' },
              {
                role: 'user',
                content:
                  'Reenvie APENAS JSON válido: {"reply":"...","readyToGenerate":boolean,"interviewSummary":"..."}'
              }
            ],
            { temperature: 0.2, maxTokens: 700 }
          );
          parsed = extractJsonObject(raw.content);
        } catch (retryErr) {
          if (retryErr.status === 429 || retryErr.status === 413) {
            return res.status(retryErr.status).json({ error: retryErr.message });
          }
        }
      }

      if (!parsed) {
        return res.status(200).json({
          reply:
            raw.content ||
            'Me conta rapidinho: qual seu nível na academia, tem alguma dor/lesão ou aparelho que falta aí, e quanto tempo tem por treino?',
          readyToGenerate: false,
          interviewSummary
        });
      }

      return res.status(200).json({
        reply: parsed.reply || 'Me conta suas dificuldades e preferências para eu montar seu treino.',
        readyToGenerate: Boolean(parsed.readyToGenerate),
        interviewSummary: String(parsed.interviewSummary || interviewSummary || '').trim()
      });
    }

    // =========================================================================
    // MODOS 2 E 3: GERAR OU EDITAR TREINO (compacto para caber em 8.000 TPM)
    // =========================================================================
    if (!Array.isArray(catalogSample) || catalogSample.length === 0) {
      return res.status(400).json({
        error: 'O catálogo de exercícios chegou vazio no servidor. Recarregue a página.'
      });
    }

    const allowedIdSet = new Set(catalogSample.map((ex) => String(ex.id).trim()));

    const catalogText = catalogSample
      .map((ex) => {
        const id = String(ex.id).trim();
        const sub = shortenSub(ex.subTarget);
        const eq = ex.eq || ex.equipmentLabel || 'M';
        return `${id}|${ex.name}|${sub}|${eq}`;
      })
      .join('\n');

    const currentWorkoutExercises = currentWorkout?.exercises || [];
    const currentWorkoutText =
      currentWorkoutExercises.length > 0
        ? currentWorkoutExercises
            .map(
              (e, i) =>
                `${i + 1}|${String(e.catalogId || e.id).trim()}|${e.name}|${shortenSub(
                  e.subTarget || e.target
                )}|${e.plannedSets || 4}x${e.currentReps || '10'}|${e.currentWeight || '20'}kg`
            )
            .join('\n')
        : 'Nenhum ainda.';

    const pausedText =
      pausedExercises.length > 0
        ? pausedExercises
            .slice(-15)
            .map((e) => `${e.id}:${e.name}`)
            .join(', ')
        : 'Nenhum.';

    const prevText =
      savedWorkoutsSummary.length > 0
        ? savedWorkoutsSummary
            .map((w) => `${w.name}: ${(w.exercises || []).join(', ')}`)
            .join(' | ')
        : 'Nenhum.';

      const modeBlock =
      mode === 'edit_workout'
        ? `MODO EDITAR ${stepLabel}:
- TROCAR: mantenha os outros IDs iguais e na mesma ordem; troque só o pedido.
- REORDENAR: mantenha os mesmos IDs, mude só a ordem em "exercises".
- ADICIONAR/REMOVER: altere só o pedido.
- SÓ DÚVIDA (sem pedir mudança): responda em "reply" e use "workout": null.
- Ao sugerir substituto, prefira exercícios tradicionais e confortáveis de academia.`
        : `MODO CRIAR ${stepLabel}:
- Monte 6 exercícios distintos (ou 7 se o aluno pedir volume maior), seguindo o perfil real da entrevista e mantendo 4 séries de 10-12 reps (panturrilha: 15 reps) para hipertrofia quando couber no tempo.
- Distribuição recomendada:
  • Treino A: 3 Peitoral (ex.: supino reto, supino inclinado, crucifixo/peck deck), 1 a 2 Ombros (1 elevação lateral já é excelente — não force desenvolvimento se o catálogo só tiver máquina), 2 Tríceps (ex.: mergulho máquina, tríceps máquina/polia/corda).
  • Treino B: 3 Costas (misture puxada vertical + remadas), 2 Bíceps diferentes (ex.: rosca scott + rosca direta/alternada/martelo; proibido repetir duas variações de scott/preacher) e, se couber, 1 Core/Abdômen (ex.: elevação de joelhos nas barras paralelas).
  • Treino C: Pernas completas (composto como leg press + cadeira extensora + cadeira flexora sentada + cadeira abdutora + cadeira adutora + panturrilha).
- Dicionário de traduções literais do catálogo (são exercícios ótimos e tradicionais!):
  • "Na Máquina suspensa frontal" = Puxada Frontal na Máquina (costas).
  • "Fileira sentada no Polia" = Remada Baixa/Sentada na Polia (costas).
  • "Mergulho assentado na na Máquina" = Mergulho Sentado na Máquina (tríceps).
- Ao escrever "reason" (4 a 7 palavras) e "reply" (2 a 3 frases), use o nome natural em português em vez de repetir erros de tradução como "fileira" ou "na na".`;

    const systemInstruction = `Coach FitFLOW (personal brasileiro, claro e direto).
${profileLine}
Entrevista: ${interviewSummary || 'Sem observações extras.'}
Treinos já aprovados: ${prevText}
Recusados (evite): ${pausedText}

Treino atual na tela (ordem|id|nome|sub|series|carga):
${currentWorkoutText}

${modeBlock}

Catálogo (id|nome|sub|eq; eq: M=Máquina P=Polia L=Livre):
${catalogText}

Regras:
1. Copie "id" exato de antes da primeira "|". Proibido inventar ou duplicar ID.
2. Responda APENAS JSON puro:
{"reply":"...","workout":{"id":"${stepId}","name":"${stepLabel}","group":"${
      stepId === 'A'
        ? 'PEITO • OMBRO • TRÍCEPS'
        : stepId === 'B'
        ? 'COSTAS • BÍCEPS'
        : 'PERNAS • CORE'
    }","subtitle":"${
      stepId === 'A'
        ? 'Peitoral • Deltoides • Tríceps'
        : stepId === 'B'
        ? 'Dorsais • Trapézio • Bíceps'
        : 'Quadríceps • Posterior • Glúteos • Core • Cardio'
    }","cardio":"${
      stepId === 'C'
        ? '15 min esteira inclinada pós-treino'
        : '10 min caminhada leve ou bike pós-treino'
    }","exercises":[{"id":"ID","plannedSets":4,"currentReps":"10","currentWeight":"20","reason":"motivo curto"}]}}`;

    const formattedMessages = [
      { role: 'system', content: systemInstruction },
      ...messages.slice(-4).map((m) => ({
        role: m.role === 'user' ? 'user' : 'assistant',
        content: String(m.text || '')
      }))
    ];

    if (mode === 'generate_workout') {
      formattedMessages.push({
        role: 'user',
        content: `Monte agora o ${stepLabel} ideal para mim com base na entrevista e no catálogo acima.`
      });
    }

    let raw = await callGroq(apiKey, formattedMessages, {
      temperature: 0.35,
      maxTokens: 1400
    });
    let parsed = extractJsonObject(raw.content);
    let validation = parsed
        const modeBlock =? validateWorkout(parsed.workout, allowedIdSet, mode, currentWorkoutExercises.length)
      : {
          ok: false,
          reason:
            raw.finishReason === 'length'
              ? 'Resposta cortada; seja mais conciso.'
              : 'JSON inválido.',
          invalidIds: [],
          validExercises: []
        };

    // Tentativa 2 apenas para corrigir JSON/ID inválido (não repete em caso de 429/413)
    if (!validation.ok) {
      console.warn('Tentativa 1 inválida no Groq:', validation.reason);
      try {
        const retryRaw = await callGroq(
          apiKey,
          [
            ...formattedMessages,
            { role: 'assistant', content: raw.content.slice(0, 1200) || '(inválido)' },
            {
              role: 'user',
              content: `ERRO: ${validation.reason} Reenvie APENAS JSON válido usando IDs exatos do catálogo.`
            }
          ],
          { temperature: 0.2, maxTokens: 1800 }
        );
        const retryParsed = extractJsonObject(retryRaw.content);
        const retryValidation = retryParsed
          ? validateWorkout(
              retryParsed.workout,
              allowedIdSet,
              mode,
              currentWorkoutExercises.length
            )
          : null;

        if (retryParsed && retryValidation) {
          raw = retryRaw;
          parsed = retryParsed;
          validation = retryValidation;
        }
      } catch (retryErr) {
        console.warn('Autocorreção pulada por erro da API:', retryErr.message);
        if (!parsed && (retryErr.status === 429 || retryErr.status === 413)) {
          return res.status(retryErr.status).json({ error: retryErr.message });
        }
      }
    }

    if (!parsed) {
      return res.status(502).json({
        error: 'A IA não devolveu um formato válido desta vez. Toque em tentar novamente.'
      });
    }

    if (mode === 'edit_workout' && parsed.workout === null) {
      return res.status(200).json({
        reply: parsed.reply || 'Pode perguntar se quiser ajustar algo na ficha!',
        workout: null,
        warnings: []
      });
    }

    const warnings = [];
    if (validation.invalidIds?.length > 0) {
      warnings.push(
        `A IA citou ${validation.invalidIds.length} ID(s) inexistente(s) e não foram inventados substitutos.`
      );
    }

    const finalExercises = validation.validExercises || [];
    if (finalExercises.length === 0) {
      return res.status(502).json({
        error: 'A IA não retornou IDs válidos do catálogo nesta tentativa. Tente novamente.'
      });
    }

    return res.status(200).json({
      reply: parsed.reply || 'Pronto, confira como ficou!',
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
            ? '15 min esteira inclinada pós-treino'
            : '10 min caminhada leve ou bike pós-treino'),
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
