const DECISIONS_STORAGE_KEY = 'fitflow_intelligence_decisions_v2';

export const EQUIPMENT_INCREMENT_CONFIG = {
  leg_press: { defaultStep: 5, maxPercentJump: 0.15 },
  squat_rack: { defaultStep: 4, maxPercentJump: 0.15 },
  barbell: { defaultStep: 2, maxPercentJump: 0.12 },
  machine_stack: { defaultStep: 2, maxPercentJump: 0.15 },
  cable_pulley: { defaultStep: 2, maxPercentJump: 0.15 },
  dumbbell_per_hand: { defaultStep: 1, maxPercentJump: 0.20 },
  default: { defaultStep: 2, maxPercentJump: 0.15 }
};

function normalizeExerciseKey(name = '') {
  return String(name)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, '')
    .trim();
}

export function getStableExerciseKey(exerciseOrSummary) {
  if (exerciseOrSummary?.exerciseId) {
    return `id_${String(exerciseOrSummary.exerciseId).trim()}`;
  }
  if (exerciseOrSummary?.id) {
    return `id_${String(exerciseOrSummary.id).trim()}`;
  }
  return `name_${normalizeExerciseKey(exerciseOrSummary?.name || '')}`;
}

function classifyEquipmentType(exercise = {}) {
  const text = `${exercise.name || ''} ${exercise.equipmentLabel || ''}`.toLowerCase();

  if (text.includes('halter') || text.includes('dumbbell')) {
    return 'dumbbell_per_hand';
  }
  if (text.includes('leg press') || text.includes('hack')) {
    return 'leg_press';
  }
  if (text.includes('agachamento') || text.includes('terra') || text.includes('squat')) {
    return 'squat_rack';
  }
  if (text.includes('polia') || text.includes('pulley') || text.includes('cabo') || text.includes('corda')) {
    return 'cable_pulley';
  }
  if (text.includes('barra') || text.includes('supino') || text.includes('rosca direta')) {
    return 'barbell';
  }
  if (text.includes('máquina') || text.includes('maquina') || text.includes('extensora') || text.includes('flexora') || text.includes('peck')) {
    return 'machine_stack';
  }
  return 'default';
}

export function computeSafeWeightIncrement(exercise = {}, currentWeight = 0) {
  if (typeof exercise.weightIncrement === 'number' && exercise.weightIncrement > 0) {
    return exercise.weightIncrement;
  }

  const eqType = classifyEquipmentType(exercise);
  const config = EQUIPMENT_INCREMENT_CONFIG[eqType] || EQUIPMENT_INCREMENT_CONFIG.default;
  let step = config.defaultStep;

  if (eqType === 'dumbbell_per_hand') {
    step = currentWeight >= 10 ? 2 : 1;
  }

  if (currentWeight > 0 && step / currentWeight > config.maxPercentJump) {
    if (eqType === 'leg_press' || eqType === 'squat_rack') {
      step = currentWeight < 20 ? 2 : 2.5;
    } else {
      step = 1;
    }
  }

  return step;
}

function parseRepsNumber(repsValue) {
  if (typeof repsValue === 'number') return repsValue;
  const match = String(repsValue || '10').match(/\d+/);
  return match ? parseInt(match[0], 10) : 10;
}

export function loadIntelligenceDecisions(uid, remoteDecisions = {}) {
  let localMap = {};
  if (uid) {
    try {
      const raw = localStorage.getItem(`${DECISIONS_STORAGE_KEY}_${uid}`);
      localMap = raw ? JSON.parse(raw) : {};
    } catch (e) {}
  }

  const merged = { ...(remoteDecisions || {}) };
  Object.keys(localMap).forEach((key) => {
    const localItem = localMap[key];
    const remoteItem = merged[key];
    if (!remoteItem || (localItem?.updatedAt || 0) >= (remoteItem?.updatedAt || 0)) {
      merged[key] = localItem;
    }
  });

  return merged;
}

export function saveLocalIntelligenceDecision(uid, stableKey, decisionObj) {
  if (!uid || !stableKey) return {};
  try {
    const current = loadIntelligenceDecisions(uid);
    current[stableKey] = {
      ...decisionObj,
      updatedAt: Date.now()
    };
    localStorage.setItem(`${DECISIONS_STORAGE_KEY}_${uid}`, JSON.stringify(current));
    return current;
  } catch (e) {
    return {};
  }
}

export function getExerciseExecutionHistory(exercise, completedSessions = []) {
  if (!exercise || !Array.isArray(completedSessions)) return [];

  const targetId = exercise.id ? String(exercise.id).trim() : null;
  const targetNormName = normalizeExerciseKey(exercise.name);

  const chronologicalSessions = [...completedSessions].sort(
    (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime()
  );

  const history = [];

  chronologicalSessions.forEach((sess) => {
    const summaryList = sess.exercisesSummary || [];

    let found = targetId
      ? summaryList.find((item) => item.exerciseId && String(item.exerciseId).trim() === targetId)
      : null;

    if (!found && targetNormName) {
      found = summaryList.find(
        (item) => !item.exerciseId && normalizeExerciseKey(item.name) === targetNormName
      );
    }

    if (found) {
      const planned = Number(found.plannedSets) || 4;
      const done = Number(found.setsDone) || 0;
      const isLegacyUnchecked = done === 0 && planned > 0;

      history.push({
        sessionId: sess.id,
        date: sess.date,
        workoutId: sess.workoutId,
        weight: parseFloat(found.weight) || 0,
        reps: parseRepsNumber(found.reps),
        setsDone: done,
        plannedSets: planned,
        hasDiscomfort: Boolean(found.hasDiscomfort || sess.hasDiscomfort),
        isLegacyUnchecked,
        isVerifiedCompletion: done > 0 && done >= planned
      });
    }
  });

  return history;
}

export function resolveActiveChallengeForExercise(exercise, history = [], decisionsMap = {}) {
  const stableKey = getStableExerciseKey(exercise);
  const nameFallbackKey = `name_${normalizeExerciseKey(exercise?.name)}`;
  const decision = decisionsMap[stableKey] || decisionsMap[nameFallbackKey] || null;

  if (!decision || decision.status !== 'accepted') return null;

  const lastExec = history.length > 0 ? history[history.length - 1] : null;
  if (lastExec && new Date(lastExec.date).getTime() > (decision.updatedAt || 0)) {
    return null;
  }

  const currentW = parseFloat(exercise?.currentWeight) || 0;
  const currentR = parseRepsNumber(exercise?.currentReps);
  const currentS = Number(exercise?.plannedSets) || 4;

  const matchesPlanned =
    currentW === Number(decision.proposedWeight) &&
    currentR === Number(decision.proposedReps) &&
    currentS === Number(decision.proposedSets);

  if (!matchesPlanned) return null;

  return decision;
}

export function analyzeExerciseProgression(
  exercise,
  completedSessions = [],
  uid = null,
  remoteDecisions = {}
) {
  const history = getExerciseExecutionHistory(exercise, completedSessions);
  const decisionsMap = loadIntelligenceDecisions(uid, remoteDecisions);
  const stableKey = getStableExerciseKey(exercise);

  const verifiedHistory = history.filter((h) => !h.isLegacyUnchecked);

  const activeChallenge = resolveActiveChallengeForExercise(exercise, history, decisionsMap);
  if (activeChallenge) {
    return {
      exerciseId: exercise?.id,
      stableKey,
      exerciseName: exercise?.name,
      status: 'challenge_active',
      executionsCount: verifiedHistory.length,
      suggestion: null,
      activeChallenge
    };
  }

  if (verifiedHistory.length < 2) {
    return {
      exerciseId: exercise?.id,
      stableKey,
      exerciseName: exercise?.name,
      status: 'insufficient_data',
      executionsCount: verifiedHistory.length,
      suggestion: null,
      activeChallenge: null
    };
  }

  const last = verifiedHistory[verifiedHistory.length - 1];
  const prev = verifiedHistory[verifiedHistory.length - 2];

  if (last.hasDiscomfort || prev.hasDiscomfort) {
    return {
      exerciseId: exercise?.id,
      stableKey,
      exerciseName: exercise?.name,
      status: 'discomfort_hold',
      executionsCount: verifiedHistory.length,
      suggestion: null,
      activeChallenge: null
    };
  }

  const hasWeightDrop = last.weight < prev.weight;
  const hasRepsDrop = last.weight === prev.weight && last.reps < prev.reps;
  const failedSets = !last.isVerifiedCompletion;

  if (hasWeightDrop || hasRepsDrop || failedSets) {
    return {
      exerciseId: exercise?.id,
      stableKey,
      exerciseName: exercise?.name,
      status: 'regressing',
      executionsCount: verifiedHistory.length,
      suggestion: null,
      activeChallenge: null
    };
  }

  const justProgressed =
    last.weight > prev.weight || (last.weight === prev.weight && last.reps > prev.reps);

  if (justProgressed) {
    return {
      exerciseId: exercise?.id,
      stableKey,
      exerciseName: exercise?.name,
      status: 'progressing',
      executionsCount: verifiedHistory.length,
      suggestion: null,
      activeChallenge: null
    };
  }

  let consecutiveConsistentSessions = 0;
  for (let i = verifiedHistory.length - 1; i >= 0; i--) {
    const entry = verifiedHistory[i];
    if (
      entry.isVerifiedCompletion &&
      !entry.hasDiscomfort &&
      entry.weight === last.weight &&
      entry.reps === last.reps &&
      entry.weight > 0
    ) {
      consecutiveConsistentSessions++;
    } else {
      break;
    }
  }

  if (consecutiveConsistentSessions < 2) {
    return {
      exerciseId: exercise?.id,
      stableKey,
      exerciseName: exercise?.name,
      status: 'stable',
      executionsCount: verifiedHistory.length,
      suggestion: null,
      activeChallenge: null
    };
  }

  const nameFallbackKey = `name_${normalizeExerciseKey(exercise?.name)}`;
  const savedDecision = decisionsMap[stableKey] || decisionsMap[nameFallbackKey] || null;

  if (savedDecision) {
    const sameBaseline =
      Number(savedDecision.baseWeight) === last.weight &&
      Number(savedDecision.baseReps) === last.reps &&
      Number(savedDecision.baseSets) === last.plannedSets;

    if (sameBaseline && savedDecision.status === 'declined') {
      return {
        exerciseId: exercise?.id,
        stableKey,
        exerciseName: exercise?.name,
        status: 'declined_by_user',
        executionsCount: verifiedHistory.length,
        suggestion: null,
        activeChallenge: null
      };
    }

    if (
      sameBaseline &&
      savedDecision.status === 'snoozed' &&
      verifiedHistory.length <= (savedDecision.executionsAtDecision || 0)
    ) {
      return {
        exerciseId: exercise?.id,
        stableKey,
        exerciseName: exercise?.name,
        status: 'snoozed',
        executionsCount: verifiedHistory.length,
        suggestion: null,
        activeChallenge: null
      };
    }
  }

  const currentPlannedWeight = parseFloat(exercise?.currentWeight) || last.weight;
  const currentPlannedSets = Number(exercise?.plannedSets) || last.plannedSets;
  const eqType = classifyEquipmentType(exercise);
  const isDumbbell = eqType === 'dumbbell_per_hand';
  const increment = computeSafeWeightIncrement(exercise, last.weight);
  const statusLabel = consecutiveConsistentSessions >= 4 ? 'stagnated' : 'ready_to_progress';

  let suggestion = null;

  if (last.reps < 10 && consecutiveConsistentSessions < 3) {
    const targetReps = Math.min(12, last.reps + 2);
    suggestion = {
      type: 'increase_reps',
      baseWeight: last.weight,
      baseReps: last.reps,
      baseSets: last.plannedSets,
      proposedWeight: currentPlannedWeight,
      proposedReps: targetReps,
      proposedSets: currentPlannedSets,
      consecutiveSessions: consecutiveConsistentSessions,
      message: `Você está evoluindo com consistência! Fechou todas as ${last.plannedSets} séries com ${last.reps} reps usando ${last.weight} kg${isDumbbell ? ' (por mão)' : ''} nas últimas ${consecutiveConsistentSessions} sessões. Que tal subir para ${targetReps} repetições mantendo a boa execução?`
    };
  } else if (last.reps >= 12 && currentPlannedSets <= 3) {
    const targetSets = currentPlannedSets + 1;
    suggestion = {
      type: 'increase_sets',
      baseWeight: last.weight,
      baseReps: last.reps,
      baseSets: last.plannedSets,
      proposedWeight: currentPlannedWeight,
      proposedReps: last.reps,
      proposedSets: targetSets,
      consecutiveSessions: consecutiveConsistentSessions,
      message: `Excelente domínio técnico! Você completou ${last.plannedSets} séries de ${last.reps} reps com ${last.weight} kg nas últimas ${consecutiveConsistentSessions} sessões. Que tal adicionar 1 série (${targetSets} séries) antes de subir a carga?`
    };
  } else {
    const targetWeight = Number((last.weight + increment).toFixed(1));
    const adjustedReps = last.reps > 10 ? 10 : last.reps;
    suggestion = {
      type: 'increase_weight',
      baseWeight: last.weight,
      baseReps: last.reps,
      baseSets: last.plannedSets,
      proposedWeight: targetWeight,
      proposedReps: adjustedReps,
      proposedSets: currentPlannedSets,
      consecutiveSessions: consecutiveConsistentSessions,
      message: `Você completou todas as séries com ${last.reps} repetições utilizando ${last.weight} kg${isDumbbell ? ' por mão' : ''} nas últimas ${consecutiveConsistentSessions} sessões. Se executou com boa técnica e sem desconforto, que tal experimentar ${targetWeight} kg?`
    };
  }

  return {
    exerciseId: exercise?.id,
    stableKey,
    exerciseName: exercise?.name,
    status: statusLabel,
    executionsCount: verifiedHistory.length,
    suggestion,
    activeChallenge: null
  };
}

export function evaluateWorkoutIntelligence(
  workout,
  completedSessions = [],
  uid = null,
  remoteDecisions = {}
) {
  const exercises = workout?.exercises || [];
  const analyses = exercises.map((ex) =>
    analyzeExerciseProgression(ex, completedSessions, uid, remoteDecisions)
  );

  const pendingSuggestions = analyses.filter((a) => a.suggestion !== null);
  const activeChallenges = analyses.filter((a) => a.activeChallenge !== null);

  return {
    analyses,
    pendingSuggestions,
    activeChallenges,
    topSuggestion: pendingSuggestions[0] || null
  };
}