import React, { useState, useRef, useEffect } from 'react';
import { Sparkles, Send, CheckCircle2, Wrench, RotateCcw, RefreshCw } from 'lucide-react';
import { fetchFullExerciseCatalog } from '../data/exerciseCatalog';
import { saveInitialPlan } from '../services/workoutService';

const DRAFT_KEY = 'fitflow_onboarding_draft_v2';

const TARGETS_BY_STEP = {
  workout_A: ['Peitoral', 'Deltoides (Ombros)', 'Tríceps'],
  workout_B: ['Dorsais', 'Costas Superior', 'Lombar', 'Trapézio', 'Bíceps', 'Antebraço'],
  workout_C: [
    'Quadríceps',
    'Posterior de Coxa',
    'Glúteos',
    'Panturrilhas',
    'Adutores (Parte Interna)',
    'Abdutores (Glúteo Médio)',
    'Abdômen'
  ]
};

function extractWorkoutJson(text) {
  const match = text.match(/```json\s*([\s\S]*?)```/i);
  if (!match) return null;
  try {
    const parsed = JSON.parse(match[1].trim());
    if (parsed?.workout && Array.isArray(parsed.workout.exercises)) {
      return parsed.workout;
    }
  } catch (e) {
    console.warn('JSON inválido:', e);
  }
  return null;
}

function cleanText(text) {
  return (text || '').replace(/```json[\s\S]*?```/gi, '').trim();
}

function buildCompactSample(catalog, step, equipmentPref, pausedExercises = []) {
  const pausedIds = new Set(pausedExercises.map((e) => String(e.id)));
  const allowedTargets = TARGETS_BY_STEP[step] || TARGETS_BY_STEP.workout_A;

  const sortByPref = (list) =>
    [...list].sort((a, b) => {
      if (equipmentPref === 'misto') return 0;
      const aMatch = a.equipmentType === equipmentPref ? 0 : 1;
      const bMatch = b.equipmentType === equipmentPref ? 0 : 1;
      return aMatch - bMatch;
    });

  const result = [];
  const seen = new Set();

  allowedTargets.forEach((targetName) => {
    const groupItems = catalog.filter(
      (ex) =>
        (ex.target || '').toLowerCase() === targetName.toLowerCase() &&
        !pausedIds.has(String(ex.id))
    );

    const sorted = sortByPref(groupItems);
    const limitPerTarget = targetName === 'Tríceps' || targetName === 'Bíceps' ? 25 : 18;

    let added = 0;
    for (const ex of sorted) {
      if (added >= limitPerTarget) break;
      if (seen.has(ex.id)) continue;
      seen.add(ex.id);
      result.push({
        id: ex.id,
        name: ex.name,
        muscleGroup: ex.target || ex.muscleGroup,
        equipmentLabel: ex.equipmentLabel
      });
      added++;
    }
  });

  return result;
}

function hydrateWorkout(rawWorkout, catalog, pausedExercises = []) {
  const byId = new Map(catalog.map((ex) => [String(ex.id).trim(), ex]));
  const byName = new Map(
    catalog.map((ex) => [(ex.name || '').toLowerCase().trim(), ex])
  );
  const pausedIds = new Set(pausedExercises.map((e) => String(e.id)));
  const seenIds = new Set();
  const seenNames = new Set();

  const exercises = [];
  (rawWorkout.exercises || []).forEach((item, idx) => {
    const cleanId = String(item.id || '').trim();
    const cleanName = (item.name || '').toLowerCase().trim();
    let found = byId.get(cleanId) || (cleanName ? byName.get(cleanName) : null);

    // Tentativa extra: busca parcial pelo nome caso a IA abrevie ou mude algo pequeno
    if (!found && cleanName) {
      found = catalog.find(
        (ex) => (ex.name || '').toLowerCase().includes(cleanName)
      );
    }

    if (!found) return;

    const uniqueKey = String(found.id);
    const nameKey = (found.name || '').toLowerCase().trim();
    if (seenIds.has(uniqueKey) || (nameKey && seenNames.has(nameKey))) return;

    seenIds.add(uniqueKey);
    if (nameKey) seenNames.add(nameKey);

    exercises.push({
      id: `${found.id}-${idx}`,
      catalogId: found.id,
      name: found.name,
      target: found.target,
      equipmentLabel: found.equipmentLabel,
      gifUrl: found.gifUrl,
      images: found.images,
      plannedSets: Number(item.plannedSets) || 4,
      historicalRecord: Number(item.currentWeight) || 20,
      currentWeight: String(item.currentWeight || '20'),
      currentReps: String(item.currentReps || '10')
    });
  });

  // Garante no mínimo 6 exercícios reais e diferentes (primeiro por target, depois por muscleGroup)
  if (exercises.length < 6 && catalog.length > 0) {
    const stepKey =
      rawWorkout.id === 'B'
        ? 'workout_B'
        : rawWorkout.id === 'C'
        ? 'workout_C'
        : 'workout_A';
    const allowedTargets = TARGETS_BY_STEP[stepKey] || TARGETS_BY_STEP.workout_A;

    const fallbackGroups =
      stepKey === 'workout_B'
        ? ['Costas', 'Braços']
        : stepKey === 'workout_C'
        ? ['Pernas', 'Core']
        : ['Peito', 'Ombros', 'Braços'];

    // Tentativa 1: por target exato
    for (const ex of catalog) {
      if (exercises.length >= 6) break;
      const t = (ex.target || '').toLowerCase().trim();
      if (!allowedTargets.some((at) => at.toLowerCase().trim() === t)) continue;
      if (pausedIds.has(String(ex.id))) continue;
      const nameKey = (ex.name || '').toLowerCase().trim();
      if (seenIds.has(String(ex.id)) || (nameKey && seenNames.has(nameKey))) continue;

      seenIds.add(String(ex.id));
      if (nameKey) seenNames.add(nameKey);
      exercises.push({
        id: `${ex.id}-${exercises.length}`,
        catalogId: ex.id,
        name: ex.name,
        target: ex.target,
        equipmentLabel: ex.equipmentLabel,
        gifUrl: ex.gifUrl,
        images: ex.images,
        plannedSets: 3,
        historicalRecord: 20,
        currentWeight: '20',
        currentReps: '12'
      });
    }

    // Tentativa 2 (plano B): por muscleGroup
    if (exercises.length < 6) {
      for (const ex of catalog) {
        if (exercises.length >= 6) break;
        if (!fallbackGroups.includes(ex.muscleGroup)) continue;
        if (pausedIds.has(String(ex.id))) continue;
        const nameKey = (ex.name || '').toLowerCase().trim();
        if (seenIds.has(String(ex.id)) || (nameKey && seenNames.has(nameKey))) continue;

        seenIds.add(String(ex.id));
        if (nameKey) seenNames.add(nameKey);
        exercises.push({
          id: `${ex.id}-${exercises.length}`,
          catalogId: ex.id,
          name: ex.name,
          target: ex.target,
          equipmentLabel: ex.equipmentLabel,
          gifUrl: ex.gifUrl,
          images: ex.images,
          plannedSets: 3,
          historicalRecord: 20,
          currentWeight: '20',
          currentReps: '12'
        });
      }
    }
  }

  return {
    ...rawWorkout,
    exercises
  };
}


export default function OnboardingScreen({ user, onComplete, onChooseManual }) {
  const firstName = user?.displayName?.split(' ')[0] || 'Atleta';

  const loadDraft = () => {
    try {
      const raw = localStorage.getItem(DRAFT_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.step) return parsed;
      }
    } catch (e) {}
    return null;
  };

  const saved = loadDraft();

  const [step, setStep] = useState(saved?.step || 'goal');
  const [profile, setProfile] = useState(
    saved?.profile || {
      goal: 'hipertrofia',
      equipmentPref: 'misto',
      heightCm: 175,
      currentWeight: 65,
      targetWeight: 80,
      daysPerWeek: 3
    }
  );
  const [messages, setMessages] = useState(
    saved?.messages || [
      {
        role: 'model',
        text: `Fala, ${firstName}! Sou seu Coach FitFLOW. Vamos montar sua ficha passo a passo. Qual é o seu objetivo principal?`
      }
    ]
  );
  const [savedWorkouts, setSavedWorkouts] = useState(saved?.savedWorkouts || []);
  const [pendingWorkout, setPendingWorkout] = useState(saved?.pendingWorkout || null);
  const [pausedExercises, setPausedExercises] = useState(saved?.pausedExercises || []);

  const [swapModalExercise, setSwapModalExercise] = useState(null);
  const [swapSearch, setSwapSearch] = useState('');
  const [swapTargetFilter, setSwapTargetFilter] = useState('');

  const [heightInput, setHeightInput] = useState(String(profile.heightCm || 175));
  const [weightInput, setWeightInput] = useState(String(profile.currentWeight || 65));
  const [targetInput, setTargetInput] = useState(String(profile.targetWeight || 80));

  const [catalog, setCatalog] = useState([]);
  const [inputText, setInputText] = useState('');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const chatEndRef = useRef(null);

  useEffect(() => {
    fetchFullExerciseCatalog()
      .then((list) => setCatalog(list))
      .catch((err) => console.warn('Erro ao carregar catálogo:', err));
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(
        DRAFT_KEY,
        JSON.stringify({
          step,
          profile,
          messages,
          savedWorkouts,
          pendingWorkout,
          pausedExercises
        })
      );
    } catch (e) {}
  }, [step, profile, messages, savedWorkouts, pendingWorkout, pausedExercises]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, loading, pendingWorkout, step]);

  const resetDraft = () => {
    localStorage.removeItem(DRAFT_KEY);
    setStep('goal');
    setSavedWorkouts([]);
    setPendingWorkout(null);
    setSwapModalExercise(null);
    setSwapTargetFilter('');
    setMessages([
      {
        role: 'model',
        text: `Fala, ${firstName}! Recomeçamos. Qual é o seu objetivo principal?`
      }
    ]);
  };

  const askAiForWorkout = async (
    targetStep,
    currentProfile,
    convoMessages,
    activePaused = pausedExercises
  ) => {
    setLoading(true);
    try {
      const fullCatalog = catalog.length > 0 ? catalog : await fetchFullExerciseCatalog();
      if (catalog.length === 0) setCatalog(fullCatalog);

      const compactSample = buildCompactSample(
        fullCatalog,
        targetStep,
        currentProfile.equipmentPref,
        activePaused
      );

      const response = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          step: targetStep,
          profile: currentProfile,
          messages: convoMessages.slice(-10),
          catalogSample: compactSample,
          currentWorkout: pendingWorkout,
          pausedExercises: activePaused
        })
      });

      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Erro ao conectar com a IA');

      const rawReply = data.reply || '';
      const rawWorkout = extractWorkoutJson(rawReply);
      const hydrated = rawWorkout ? hydrateWorkout(rawWorkout, fullCatalog, activePaused) : null;

      if (hydrated) {
        setPendingWorkout(hydrated);
      }

      setMessages((prev) => [
        ...prev,
        {
          role: 'model',
          text: cleanText(rawReply) || 'Dá uma olhada nesses aparelhos. Sua academia tem todos?',
          workoutPreview: hydrated
        }
      ]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        { role: 'model', text: `Ops, falhou a conexão (${err.message}). Tenta de novo!` }
      ]);
    } finally {
      setLoading(false);
    }
  };

  const handleSwapExercise = async (exercise) => {
    if (loading || !step.startsWith('workout_')) return;

    const exId = String(exercise.catalogId || exercise.id);
    const alreadyPaused = pausedExercises.some((p) => String(p.id) === exId);
    const nextPaused = alreadyPaused
      ? pausedExercises
      : [...pausedExercises, { id: exId, name: exercise.name }];

    setPausedExercises(nextPaused);

    const userMsg = {
      role: 'user',
      text: `Quero trocar o exercício "${exercise.name}" por outro diferente do catálogo.`
    };
    const nextMsgs = [...messages, userMsg];
    setMessages(nextMsgs);

    await askAiForWorkout(step, profile, nextMsgs, nextPaused);
  };

  const handleManualSwapSelect = (newEx) => {
    if (!swapModalExercise || !pendingWorkout) return;

    const oldId = String(swapModalExercise.catalogId || swapModalExercise.id);
    const nextPaused = pausedExercises.some((p) => String(p.id) === oldId)
      ? pausedExercises
      : [...pausedExercises, { id: oldId, name: swapModalExercise.name }];
    setPausedExercises(nextPaused);

    const replacement = {
      id: `${newEx.id}-${Date.now()}`,
      catalogId: newEx.id,
      name: newEx.name,
      target: newEx.target,
      equipmentLabel: newEx.equipmentLabel,
      gifUrl: newEx.gifUrl,
      images: newEx.images,
      plannedSets: swapModalExercise.plannedSets || 4,
      historicalRecord: Number(swapModalExercise.currentWeight) || 20,
      currentWeight: String(swapModalExercise.currentWeight || '20'),
      currentReps: String(swapModalExercise.currentReps || '10')
    };

    const updatedWorkout = {
      ...pendingWorkout,
      exercises: pendingWorkout.exercises.map((item) =>
        item.id === swapModalExercise.id ? replacement : item
      )
    };
    setPendingWorkout(updatedWorkout);

    setMessages((prev) => {
      const copy = [...prev];
      for (let i = copy.length - 1; i >= 0; i--) {
        if (copy[i].workoutPreview) {
          copy[i] = { ...copy[i], workoutPreview: updatedWorkout };
          break;
        }
      }
      return copy;
    });

    setSwapModalExercise(null);
  };

  const stepAllowedTargets = TARGETS_BY_STEP[step] || TARGETS_BY_STEP.workout_A;

  const swapCandidates = swapModalExercise
    ? catalog
        .filter((ex) => {
          const alreadyInWorkout = pendingWorkout?.exercises?.some(
            (w) => String(w.catalogId || w.id) === String(ex.id)
          );
          if (alreadyInWorkout) return false;

          const exTargetLower = (ex.target || '').toLowerCase();
          const inCurrentStepCategory = stepAllowedTargets.some(
            (t) => t.toLowerCase() === exTargetLower
          );
          if (!inCurrentStepCategory) return false;

          const matchesTarget =
            swapTargetFilter === 'ALL' ||
            exTargetLower === (swapTargetFilter || '').toLowerCase();

          const matchesSearch =
            !swapSearch.trim() ||
            ex.name.toLowerCase().includes(swapSearch.toLowerCase());

          return matchesTarget && matchesSearch;
        })
        .sort((a, b) => {
          if (profile.equipmentPref === 'misto') return 0;
          const aMatch = a.equipmentType === profile.equipmentPref ? 0 : 1;
          const bMatch = b.equipmentType === profile.equipmentPref ? 0 : 1;
          return aMatch - bMatch;
        })
    : [];

  const handleSelectGoal = (goalId, label) => {
    setProfile((p) => ({ ...p, goal: goalId }));
    setMessages((prev) => [
      ...prev,
      { role: 'user', text: label },
      { role: 'model', text: 'Boa! E o que você prefere nos aparelhos?' }
    ]);
    setStep('equipment');
  };

  const handleSelectEquipment = (prefId, label) => {
    setProfile((p) => ({ ...p, equipmentPref: prefId }));
    setMessages((prev) => [
      ...prev,
      { role: 'user', text: label },
      { role: 'model', text: 'Show! Me confirma sua altura, peso atual e peso meta:' }
    ]);
    setStep('measures');
  };

  const handleSubmitMeasures = (e) => {
    e.preventDefault();
    const h = parseFloat(heightInput) || 175;
    const w = parseFloat(weightInput) || 65;
    const t = parseFloat(targetInput) || 80;
    const hM = h / 100;
    const bmi = hM > 0.5 ? parseFloat((w / (hM * hM)).toFixed(1)) : null;
    const label = !bmi
      ? 'Não informado'
      : bmi < 18.5
      ? 'Abaixo do peso'
      : bmi < 25
      ? 'Peso ideal'
      : bmi < 30
      ? 'Acima do peso'
      : 'Obesidade';

    setProfile((p) => ({
      ...p,
      heightCm: h,
      currentWeight: w,
      targetWeight: t,
      bmi,
      bodyStatusLabel: label
    }));

    setMessages((prev) => [
      ...prev,
      { role: 'user', text: `${h} cm, ${w} kg → meta ${t} kg` },
      { role: 'model', text: 'Perfeito! Quantos dias por semana você pretende treinar?' }
    ]);
    setStep('days');
  };

  const handleSelectDays = async (days) => {
    const nextProfile = { ...profile, daysPerWeek: days };
    setProfile(nextProfile);
    const nextMsgs = [
      ...messages,
      { role: 'user', text: `${days}x por semana` }
    ];
    setMessages(nextMsgs);
    setStep('workout_A');
    setPendingWorkout(null);

    await askAiForWorkout('workout_A', nextProfile, [
      ...nextMsgs,
      { role: 'user', text: 'Pode me sugerir o Treino A (Peito, Ombro e Tríceps) com no mínimo 6 aparelhos diferentes do catálogo?' }
    ]);
  };

  const handleApproveCurrentWorkout = async () => {
    if (!pendingWorkout || loading || saving) return;

    const updatedWorkouts = [
      ...savedWorkouts.filter((w) => w.id !== pendingWorkout.id),
      pendingWorkout
    ];
    setSavedWorkouts(updatedWorkouts);
    setPendingWorkout(null);

    if (step === 'workout_A') {
      const userMsg = { role: 'user', text: 'Aprovado o Treino A! Pode montar o Treino B com no mínimo 6 exercícios diferentes.' };
      const nextMsgs = [...messages, userMsg];
      setMessages(nextMsgs);
      setStep('workout_B');
      await askAiForWorkout('workout_B', profile, nextMsgs);
      return;
    }

    if (step === 'workout_B') {
      const userMsg = { role: 'user', text: 'Aprovado o Treino B! Agora monta o Treino C com no mínimo 6 exercícios diferentes e cardio.' };
      const nextMsgs = [...messages, userMsg];
      setMessages(nextMsgs);
      setStep('workout_C');
      await askAiForWorkout('workout_C', profile, nextMsgs);
      return;
    }

    setSaving(true);
    try {
      const savedData = await saveInitialPlan(user.uid, profile, updatedWorkouts);
      localStorage.removeItem(DRAFT_KEY);
      onComplete(savedData);
    } catch (error) {
      console.error('Erro ao salvar ficha:', error);
      alert('Erro ao salvar sua ficha no Supabase. Tente novamente.');
    } finally {
      setSaving(false);
    }
  };

  const handleSendText = async (e) => {
    e.preventDefault();
    const trimmed = inputText.trim();
    if (!trimmed || loading || !step.startsWith('workout_')) return;

    const nextMsgs = [...messages, { role: 'user', text: trimmed }];
    setMessages(nextMsgs);
    setInputText('');
    await askAiForWorkout(step, profile, nextMsgs);
  };

  const isWorkoutStep = step.startsWith('workout_');

  return (
    <div style={{ display: 'flex', justifyContent: 'center', minHeight: '100vh', backgroundColor: '#000000' }}>
      <div style={{ width: '100%', maxWidth: '420px', backgroundColor: '#0b1118', minHeight: '100vh', display: 'flex', flexDirection: 'column', borderLeft: '1px solid #141d26', borderRight: '1px solid #141d26' }}>
        {/* Header */}
        <div style={{ padding: '12px 14px', borderBottom: '1px solid #141d26', display: 'flex', alignItems: 'center', justifyContent: 'space-between', backgroundColor: '#0f1721' }}>
          <div>
            <h2 style={{ fontSize: '15px', fontWeight: '900', color: '#ffffff', margin: 0, display: 'flex', alignItems: 'center', gap: '6px' }}>
              <Sparkles style={{ width: '15px', height: '15px', color: '#22c55e' }} />
              Coach FitFLOW (IA)
            </h2>
            <span style={{ fontSize: '10px', color: '#9ca3af' }}>
              {step === 'workout_A'
                ? 'Passo 1/3 • Montando Treino A'
                : step === 'workout_B'
                ? 'Passo 2/3 • Montando Treino B'
                : step === 'workout_C'
                ? 'Passo 3/3 • Montando Treino C + Cardio'
                : 'Configurando seu perfil'}
            </span>
          </div>

          <div style={{ display: 'flex', gap: '6px' }}>
            <button
              type="button"
              onClick={() => onChooseManual(profile)}
              title="Montar manualmente"
              style={{ background: '#141d26', border: '1px solid #222f3e', color: '#22c55e', borderRadius: '10px', padding: '6px 8px', fontSize: '10px', fontWeight: 'bold', display: 'flex', alignItems: 'center', gap: '4px', cursor: 'pointer' }}
            >
              <Wrench style={{ width: '12px', height: '12px' }} />
              Manual
            </button>
            <button
              type="button"
              onClick={resetDraft}
              title="Recomeçar"
              style={{ background: '#141d26', border: '1px solid #222f3e', color: '#9ca3af', borderRadius: '10px', width: '30px', height: '30px', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}
            >
              <RotateCcw style={{ width: '13px', height: '13px' }} />
            </button>
          </div>
        </div>

        {/* Conversa */}
        <div style={{ flex: 1, overflowY: 'auto', padding: '14px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
          {messages.map((m, idx) => {
            const isUser = m.role === 'user';
            return (
              <div key={idx} style={{ display: 'flex', flexDirection: 'column', gap: '8px', alignSelf: isUser ? 'flex-end' : 'flex-start', maxWidth: '94%' }}>
                <div
                  style={{
                    backgroundColor: isUser ? '#22c55e' : '#141d26',
                    color: isUser ? '#000000' : '#f3f4f6',
                    border: isUser ? 'none' : '1px solid #222f3e',
                    borderRadius: isUser ? '14px 14px 4px 14px' : '14px 14px 14px 4px',
                    padding: '10px 12px',
                    fontSize: '12px',
                    lineHeight: '1.45'
                  }}
                >
                  {m.text}
                </div>

                {/* Cards com GIF do aparelho + botão Trocar */}
                {m.workoutPreview && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                    {m.workoutPreview.cardio && (
                      <div style={{ backgroundColor: 'rgba(249, 115, 22, 0.12)', border: '1px solid rgba(249, 115, 22, 0.35)', borderRadius: '10px', padding: '7px 10px', fontSize: '11px', color: '#fdba74' }}>
                        <strong>Cardio:</strong> {m.workoutPreview.cardio}
                      </div>
                    )}
                    {(m.workoutPreview.exercises || []).map((ex, eIdx) => (
                      <div
                        key={eIdx}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '10px',
                          backgroundColor: '#141d26',
                          border: '1px solid #222f3e',
                          borderRadius: '12px',
                          padding: '8px'
                        }}
                      >
                        {ex.gifUrl ? (
                          <img
                            src={ex.gifUrl}
                            alt={ex.name}
                            style={{ width: '56px', height: '56px', borderRadius: '8px', objectFit: 'cover', backgroundColor: '#ffffff', flexShrink: 0 }}
                          />
                        ) : (
                          <div style={{ width: '56px', height: '56px', borderRadius: '8px', backgroundColor: '#0b1118', flexShrink: 0 }} />
                        )}
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ fontSize: '12px', fontWeight: '800', color: '#ffffff', lineHeight: '1.2' }}>
                            {ex.name}
                          </div>
                          <div style={{ fontSize: '10px', color: '#9ca3af', marginTop: '2px' }}>
                            {ex.equipmentLabel} • {ex.plannedSets}x{ex.currentReps}
                          </div>
                        </div>
                        {isWorkoutStep && (
                          <button
                            type="button"
                            disabled={loading}
                            onClick={() => {
                              setSwapSearch('');
                              setSwapTargetFilter(ex.target || '');
                              setSwapModalExercise(ex);
                            }}
                            title="Trocar este exercício"
                            style={{
                              backgroundColor: '#0b1118',
                              border: '1px solid #222f3e',
                              color: '#9ca3af',
                              borderRadius: '8px',
                              padding: '6px 8px',
                              fontSize: '10px',
                              fontWeight: 'bold',
                              display: 'flex',
                              alignItems: 'center',
                              gap: '4px',
                              cursor: 'pointer',
                              flexShrink: 0
                            }}
                          >
                            <RefreshCw style={{ width: '11px', height: '11px' }} />
                            Trocar
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}

          {loading && (
            <div style={{ alignSelf: 'flex-start', backgroundColor: '#141d26', border: '1px solid #222f3e', borderRadius: '14px', padding: '10px 12px', fontSize: '12px', color: '#22c55e' }}>
              Coach está separando os aparelhos...
            </div>
          )}

          {step === 'goal' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', marginTop: '4px' }}>
              {[
                { id: 'hipertrofia', label: 'Ganhar Massa (Hipertrofia)' },
                { id: 'emagrecimento', label: 'Perder Peso / Definição' },
                { id: 'condicionamento', label: 'Condicionamento e Saúde' }
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => handleSelectGoal(opt.id, opt.label)}
                  style={{ backgroundColor: '#141d26', border: '1px solid #22c55e', color: '#ffffff', fontWeight: '800', fontSize: '12px', padding: '11px', borderRadius: '12px', cursor: 'pointer', textAlign: 'left' }}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          )}

          {step === 'equipment' && (
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '6px', marginTop: '4px' }}>
              {[
                { id: 'maquina', label: 'Mais Máquinas' },
                { id: 'misto', label: 'Misto (Ideal)' },
                { id: 'livre', label: 'Peso Livre' }
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => handleSelectEquipment(opt.id, opt.label)}
                  style={{ backgroundColor: '#141d26', border: '1px solid #22c55e', color: '#ffffff', fontWeight: '800', fontSize: '11px', padding: '10px 6px', borderRadius: '10px', cursor: 'pointer' }}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          )}

          {step === 'measures' && (
            <form onSubmit={handleSubmitMeasures} style={{ backgroundColor: '#141d26', border: '1px solid #222f3e', borderRadius: '12px', padding: '10px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '6px' }}>
                <div>
                  <span style={{ fontSize: '9px', color: '#9ca3af', display: 'block' }}>Altura (cm)</span>
                  <input type="number" required value={heightInput} onChange={(e) => setHeightInput(e.target.value)} style={{ width: '100%', backgroundColor: '#0b1118', border: '1px solid #222f3e', borderRadius: '8px', padding: '6px', color: '#fff', fontWeight: 'bold' }} />
                </div>
                <div>
                  <span style={{ fontSize: '9px', color: '#9ca3af', display: 'block' }}>Peso (kg)</span>
                  <input type="number" step="0.1" required value={weightInput} onChange={(e) => setWeightInput(e.target.value)} style={{ width: '100%', backgroundColor: '#0b1118', border: '1px solid #222f3e', borderRadius: '8px', padding: '6px', color: '#fff', fontWeight: 'bold' }} />
                </div>
                <div>
                  <span style={{ fontSize: '9px', color: '#22c55e', display: 'block' }}>Meta (kg)</span>
                  <input type="number" step="0.1" required value={targetInput} onChange={(e) => setTargetInput(e.target.value)} style={{ width: '100%', backgroundColor: '#0b1118', border: '1px solid #22c55e55', borderRadius: '8px', padding: '6px', color: '#22c55e', fontWeight: 'bold' }} />
                </div>
              </div>
              <button type="submit" style={{ backgroundColor: '#22c55e', color: '#000', fontWeight: '900', fontSize: '12px', padding: '9px', borderRadius: '10px', border: 'none', cursor: 'pointer' }}>
                Continuar
              </button>
            </form>
          )}

          {step === 'days' && (
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '8px', marginTop: '4px' }}>
              {[3, 4, 5].map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => handleSelectDays(d)}
                  style={{ backgroundColor: '#141d26', border: '1px solid #22c55e', color: '#ffffff', fontWeight: '900', fontSize: '12px', padding: '11px', borderRadius: '10px', cursor: 'pointer' }}
                >
                  {d}x / sem
                </button>
              ))}
            </div>
          )}

          <div ref={chatEndRef} />
        </div>

        {/* Botão de Aprovar Treino A / B / C */}
        {isWorkoutStep && pendingWorkout && (
          <div style={{ padding: '10px 14px', backgroundColor: 'rgba(34, 197, 94, 0.1)', borderTop: '1px solid rgba(34, 197, 94, 0.35)' }}>
            <button
              type="button"
              disabled={loading || saving}
              onClick={handleApproveCurrentWorkout}
              style={{ width: '100%', backgroundColor: '#22c55e', color: '#000000', fontWeight: '900', fontSize: '12px', padding: '12px', borderRadius: '12px', border: 'none', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px' }}
            >
              <CheckCircle2 style={{ width: '16px', height: '16px' }} />
              <span>
                {saving
                  ? 'SALVANDO NO SUPABASE...'
                  : step === 'workout_A'
                  ? 'APROVAR TREINO A → IR PARA B'
                  : step === 'workout_B'
                  ? 'APROVAR TREINO B → IR PARA C'
                  : 'APROVAR TUDO E SALVAR FICHA'}
              </span>
            </button>
          </div>
        )}

        {/* Campo de texto */}
        {isWorkoutStep && (
          <form onSubmit={handleSendText} style={{ padding: '10px 14px', borderTop: '1px solid #141d26', display: 'flex', gap: '8px', backgroundColor: '#0f1721' }}>
            <input
              type="text"
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              placeholder="Ex: Não tenho esse aparelho, troca..."
              style={{ flex: 1, backgroundColor: '#141d26', border: '1px solid #222f3e', borderRadius: '12px', padding: '10px 12px', color: '#ffffff', fontSize: '12px', outline: 'none' }}
            />
            <button
              type="submit"
              disabled={loading || !inputText.trim()}
              style={{ backgroundColor: '#22c55e', color: '#000000', border: 'none', borderRadius: '12px', width: '40px', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}
            >
              <Send style={{ width: '16px', height: '16px' }} />
            </button>
          </form>
        )}

        {/* Modal de troca manual / pedir para a IA */}
        {swapModalExercise && (
          <div
            style={{
              position: 'fixed',
              inset: 0,
              backgroundColor: 'rgba(0,0,0,0.8)',
              display: 'flex',
              justifyContent: 'center',
              alignItems: 'flex-end',
              zIndex: 50
            }}
          >
            <div
              style={{
                width: '100%',
                maxWidth: '420px',
                maxHeight: '82vh',
                backgroundColor: '#0f1721',
                borderTop: '1px solid #222f3e',
                borderRadius: '18px 18px 0 0',
                padding: '14px',
                display: 'flex',
                flexDirection: 'column',
                gap: '10px'
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                  <div style={{ fontSize: '14px', fontWeight: '900', color: '#fff' }}>
                    Trocar {swapModalExercise.name}
                  </div>
                  <div style={{ fontSize: '11px', color: '#9ca3af' }}>
                    Grupo: {swapModalExercise.target}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setSwapModalExercise(null)}
                  style={{ background: '#141d26', border: '1px solid #222f3e', color: '#fff', borderRadius: '8px', padding: '5px 10px', fontSize: '11px', cursor: 'pointer' }}
                >
                  Fechar
                </button>
              </div>

              <button
                type="button"
                onClick={() => {
                  const target = swapModalExercise;
                  setSwapModalExercise(null);
                  handleSwapExercise(target);
                }}
                style={{
                  backgroundColor: 'rgba(34,197,94,0.12)',
                  border: '1px solid #22c55e',
                  color: '#22c55e',
                  fontWeight: '800',
                  fontSize: '12px',
                  padding: '10px',
                  borderRadius: '10px',
                  cursor: 'pointer'
                }}
              >
                Pedir para a IA escolher outro automaticamente
              </button>

              {/* Abas de músculo dentro da categoria do treino atual */}
              <div style={{ display: 'flex', gap: '6px', overflowX: 'auto', paddingBottom: '2px' }}>
                <button
                  type="button"
                  onClick={() => setSwapTargetFilter('ALL')}
                  style={{
                    backgroundColor: swapTargetFilter === 'ALL' ? '#22c55e' : '#141d26',
                    color: swapTargetFilter === 'ALL' ? '#000' : '#d1d5db',
                    border: '1px solid #222f3e',
                    borderRadius: '999px',
                    padding: '5px 10px',
                    fontSize: '10px',
                    fontWeight: '800',
                    whiteSpace: 'nowrap',
                    cursor: 'pointer'
                  }}
                >
                  Todos
                </button>
                {stepAllowedTargets.map((targetName) => {
                  const active = swapTargetFilter.toLowerCase() === targetName.toLowerCase();
                  return (
                    <button
                      key={targetName}
                      type="button"
                      onClick={() => setSwapTargetFilter(targetName)}
                      style={{
                        backgroundColor: active ? '#22c55e' : '#141d26',
                        color: active ? '#000' : '#d1d5db',
                        border: '1px solid #222f3e',
                        borderRadius: '999px',
                        padding: '5px 10px',
                        fontSize: '10px',
                        fontWeight: '800',
                        whiteSpace: 'nowrap',
                        cursor: 'pointer'
                      }}
                    >
                      {targetName}
                    </button>
                  );
                })}
              </div>

              <input
                type="text"
                value={swapSearch}
                onChange={(e) => setSwapSearch(e.target.value)}
                placeholder="Buscar aparelho..."
                style={{
                  backgroundColor: '#141d26',
                  border: '1px solid #222f3e',
                  borderRadius: '10px',
                  padding: '8px 10px',
                  color: '#fff',
                  fontSize: '12px',
                  outline: 'none'
                }}
              />

              <div style={{ overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {swapCandidates.map((ex) => (
                  <button
                    key={ex.id}
                    type="button"
                    onClick={() => handleManualSwapSelect(ex)}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '10px',
                      backgroundColor: '#141d26',
                      border: '1px solid #222f3e',
                      borderRadius: '10px',
                      padding: '8px',
                      textAlign: 'left',
                      cursor: 'pointer'
                    }}
                  >
                    <img
                      src={ex.gifUrl}
                      alt={ex.name}
                      style={{ width: '50px', height: '50px', borderRadius: '8px', objectFit: 'cover', backgroundColor: '#fff', flexShrink: 0 }}
                    />
                    <div>
                      <div style={{ fontSize: '12px', fontWeight: '800', color: '#fff' }}>{ex.name}</div>
                      <div style={{ fontSize: '10px', color: '#9ca3af' }}>{ex.equipmentLabel}</div>
                    </div>
                  </button>
                ))}
                {swapCandidates.length === 0 && (
                  <div style={{ fontSize: '12px', color: '#9ca3af', textAlign: 'center', padding: '12px' }}>
                    Nenhum outro aparelho encontrado com esse filtro.
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
