import React, { useState, useRef, useEffect, useMemo } from 'react';
import {
  Sparkles,
  Send,
  CheckCircle2,
  Wrench,
  RotateCcw,
  RefreshCw,
  Mic,
  MicOff,
  ArrowRight,
  Search,
  X,
  AlertCircle
} from 'lucide-react';
import { fetchFullExerciseCatalog } from '../data/exerciseCatalog';
import { saveInitialPlan } from '../services/workoutService';

const DRAFT_KEY = 'fitflow_onboarding_draft_v5';

const SUBTARGETS_BY_STEP = {
  workout_A: ['Peitoral', 'Ombros', 'Tríceps'],
  workout_B: ['Costas', 'Trapézio / Lombar', 'Bíceps', 'Antebraço', 'Core / Abdômen'],
  workout_C: [
    'Quadríceps',
    'Posterior',
    'Glúteos',
    'Panturrilha',
    'Adutores / Abdutores',
    'Core / Abdômen'
  ]
};


const SUBTARGET_COLORS = {
  Peitoral: { bg: 'rgba(59, 130, 246, 0.16)', text: '#93c5fd', border: 'rgba(59, 130, 246, 0.35)' },
  Ombros: { bg: 'rgba(168, 85, 247, 0.16)', text: '#d8b4fe', border: 'rgba(168, 85, 247, 0.35)' },
  Tríceps: { bg: 'rgba(245, 158, 11, 0.16)', text: '#fcd34d', border: 'rgba(245, 158, 11, 0.35)' },
  Costas: { bg: 'rgba(16, 185, 129, 0.16)', text: '#6ee7b7', border: 'rgba(16, 185, 129, 0.35)' },
  'Trapézio / Lombar': { bg: 'rgba(20, 184, 166, 0.16)', text: '#5eead4', border: 'rgba(20, 184, 166, 0.35)' },
  Bíceps: { bg: 'rgba(236, 72, 153, 0.16)', text: '#f9a8d4', border: 'rgba(236, 72, 153, 0.35)' },
  Antebraço: { bg: 'rgba(148, 163, 184, 0.16)', text: '#cbd5e1', border: 'rgba(148, 163, 184, 0.35)' },
  Quadríceps: { bg: 'rgba(34, 197, 94, 0.16)', text: '#86efac', border: 'rgba(34, 197, 94, 0.35)' },
  Posterior: { bg: 'rgba(249, 115, 22, 0.16)', text: '#fdba74', border: 'rgba(249, 115, 22, 0.35)' },
  Glúteos: { bg: 'rgba(244, 63, 94, 0.16)', text: '#fda4af', border: 'rgba(244, 63, 94, 0.35)' },
  Panturrilha: { bg: 'rgba(6, 182, 212, 0.16)', text: '#67e8f9', border: 'rgba(6, 182, 212, 0.35)' },
  'Adutores / Abdutores': { bg: 'rgba(139, 92, 246, 0.16)', text: '#c4b5fd', border: 'rgba(139, 92, 246, 0.35)' },
  'Core / Abdômen': { bg: 'rgba(234, 179, 8, 0.16)', text: '#fde047', border: 'rgba(234, 179, 8, 0.35)' }
};

const STOP_WORDS = new Set([
  'para', 'como', 'mais', 'menos', 'quero', 'queria', 'tenho', 'pode', 'troca', 'trocar',
  'troque', 'coloca', 'colocar', 'coloque', 'muda', 'mudar', 'mude', 'exercicio', 'exercicios',
  'treino', 'treinos', 'aparelho', 'aparelhos', 'academia', 'fazer', 'faco', 'gosto', 'muito',
  'pouco', 'todos', 'tudo', 'mesmo', 'agora', 'tambem', 'ainda', 'porque', 'sobre', 'minha',
  'meus', 'seus', 'essa', 'esse', 'esta', 'este', 'isso', 'aqui', 'entre', 'depois', 'antes',
  'vezes', 'semana', 'hora', 'horas', 'dias', 'lesao', 'lesoes', 'dores', 'nenhum', 'nenhuma',
  'gracas', 'deus', 'tento', 'pelo', 'pela', 'umas', 'além', 'outro', 'outra', 'outros', 'lugar',
  'ordem', 'serie', 'series', 'carga', 'peso', 'acha', 'acho', 'ficar', 'ficou', 'foca', 'focar'
]);

function normalizeText(str) {
  return String(str || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

function extractKeywords(text) {
  const tokens = normalizeText(text).split(/[^a-z0-9]+/);
  return Array.from(new Set(tokens.filter((t) => t.length >= 4 && !STOP_WORDS.has(t))));
}

function detectEquipCategory(ex) {
  if (ex.equipmentType === 'maquina' || ex.equipmentType === 'livre' || ex.equipmentType === 'polia') {
    return ex.equipmentType;
  }
  const txt = normalizeText(`${ex.equipmentLabel || ''} ${ex.name || ''}`);
  if (/polia|cabo|cable|pulley/.test(txt)) return 'polia';
  if (/maquina|machine|smith|peck|articulad|alavanca|leg press|cadeira|mesa/.test(txt)) return 'maquina';
  return 'livre';
}

function equipShortCode(equipCat) {
  if (equipCat === 'maquina') return 'M';
  if (equipCat === 'polia') return 'P';
  return 'L';
}

// Classificador único e rigoroso: impede bíceps no A, tríceps no B e pernas/glúteos em ombros
function classifyExercise(ex) {
  const name = normalizeText(ex.name);
  const target = normalizeText(ex.target);
  const group = normalizeText(ex.muscleGroup);

  // 1) Ignora cardio puro na musculação
  if (
    /cardio|aerob/.test(target) ||
    /esteira|eliptico|bicicleta ergom|treadmill|elliptical|jumping jack|polichinelo|burpee|corrida/.test(
      name
    )
  ) {
    return { workouts: [], subTarget: 'Cardio' };
  }

  // 2) Core / Abdômen ANTES de Tríceps (evita "barras paralelas" da elevação de joelhos cair em Tríceps)
  if (
    /abdom|obliqu|prancha|plank|crunch|\bcore\b|elevacao de pernas?|elevacao de joelhos?|infra|supra/.test(
      `${target} ${name}`
    )
  ) {
    return { workouts: ['B', 'C'], subTarget: 'Core / Abdômen' };
  }

  // 3) Antebraço
  if (/antebrac|forearm|punho|wrist/.test(`${target} ${name}`)) {
    return { workouts: ['B'], subTarget: 'Antebraço' };
  }

  // 4) Bíceps (apenas Treino B)
  if (
    /bicep|braquial|brachialis/.test(target) ||
    /rosca|scott|concentrad|martelo|\bcurl\b/.test(name) ||
    (/enrolamento/.test(name) &&
      /polia|cabo|barra|halter|maquina/.test(name) &&
      !/abdom|lombar|quadril/.test(name))
  ) {
    return { workouts: ['B'], subTarget: 'Bíceps' };
  }

  // 5) Tríceps (apenas Treino A)
  if (
    /tricep/.test(target) ||
    /tricep|testa|frances|coice|pushdown|kickback|skull\s?crush|mergulho|paralela|\bdip\b/.test(
      name
    ) ||
    /empurrao.*(polia|cabo|corda|barra|maquina)/.test(name)
  ) {
    return { workouts: ['A'], subTarget: 'Tríceps' };
  }

  // 6) Pernas (Treino C)
  if (/panturrilh|gemeos|soleo|calves|\bcalf\b/.test(`${target} ${name}`)) {
    return { workouts: ['C'], subTarget: 'Panturrilha' };
  }
  if (/adut|abdut|adductor|abductor/.test(`${target} ${name}`)) {
    return { workouts: ['C'], subTarget: 'Adutores / Abdutores' };
  }
  if (/glute|hip thrust|elevacao pelvica|ponte glutea|coice.*gluteo/.test(`${target} ${name}`)) {
    return { workouts: ['C'], subTarget: 'Glúteos' };
  }
  if (/posterior|isquiot|hamstring|flexora|stiff|romeno|rdl/.test(`${target} ${name}`)) {
    return { workouts: ['C'], subTarget: 'Posterior' };
  }
  if (
    /quadric|quads|agach|squat|leg press|extensora|afundo|avanco|passada|bulgaro|hack|sissy/.test(
      `${target} ${name}`
    )
  ) {
    return { workouts: ['C'], subTarget: 'Quadríceps' };
  }

  // 7) Ombros (Treino A)
  if (
    /deltoid|ombro|shoulder|\bdelt\b|manguito|rotator/.test(target) ||
    /crucifixo inverso|voador inverso|peck deck inverso|rear delt/.test(name) ||
    /desenvolvimento|elevacao lateral|elevacao frontal|arnold|militar|shoulder press|lateral raise|front raise|face pull/.test(
      name
    )
  ) {
    return { workouts: ['A'], subTarget: 'Ombros' };
  }

  // 8) Peitoral (Treino A)
  if (
    /peit|pectoral|chest/.test(target) ||
    /supino|crucifixo|voador|peck deck|crossover|flexao de braco|push[- ]?up|bench press|chest press|\bfly\b/.test(
      name
    )
  ) {
    return { workouts: ['A'], subTarget: 'Peitoral' };
  }

  // 9) Trapézio e Lombar (Treino B)
  if (
    /trapez|lombar|erector|lower back|\btrap/.test(target) ||
    /encolhimento|shrug|hiperextens|extensao lombar|bom dia|good morning/.test(name)
  ) {
    return { workouts: ['B'], subTarget: 'Trapézio / Lombar' };
  }

  // 10) Costas / Dorsais (inclui traduções literais "suspensa frontal" e "fileira sentada")
  if (
    /dorsal|costa|\blats?\b|\bback\b|upper back/.test(target) ||
    /suspensa\s+frontal|fileira\s+sentada|fileira.*(polia|cabo|maquina|barra|halter)/.test(
      name
    ) ||
    /puxada|remada|barra fixa|pull[- ]?up|chin[- ]?up|pulldown|pullover|serrote|\brow\b|levantamento terra/.test(
      name
    )
  ) {
    return { workouts: ['B'], subTarget: 'Costas' };
  }

  // 11) Fallbacks seguros (sem usar "Braços" genérico)
  if (/peit|chest/.test(group)) return { workouts: ['A'], subTarget: 'Peitoral' };
  if (/ombro|deltoid|shoulder/.test(group)) return { workouts: ['A'], subTarget: 'Ombros' };
  if (/costa|dorsal|back/.test(group)) return { workouts: ['B'], subTarget: 'Costas' };
  if (/perna|leg|glute|coxa/.test(group)) return { workouts: ['C'], subTarget: 'Quadríceps' };
  if (/core|abdom/.test(group)) return { workouts: ['B', 'C'], subTarget: 'Core / Abdômen' };

  return { workouts: [], subTarget: 'Outro' };
}

function shuffleArray(list) {
  const arr = [...list];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}
function buildSmartSplitSample({
  catalog,
  step,
  mode,
  equipmentPref,
  pausedExercises = [],
  currentWorkout = null,
  hintText = ''
}) {
  const splitLetter = step === 'workout_B' ? 'B' : step === 'workout_C' ? 'C' : 'A';
  const maxTotal = mode === 'edit_workout' ? 55 : 80;
  const pausedIds = new Set(pausedExercises.map((e) => String(e.id).trim()));
  const activeIds = new Set(
    (currentWorkout?.exercises || []).map((e) => String(e.catalogId || e.id).trim())
  );

  const normHint = normalizeText(hintText);
  const keywords = extractKeywords(hintText);
  const boostPolia = /polia|cabo|corda|pulley/.test(normHint);
  const boostLivre = /halter|barra|livre|corporal|anil/.test(normHint);
  const boostMaquina = /maquina|smith|articulad/.test(normHint);
  const wantsDesenv = /desenvolvimento|shoulder press/.test(normHint);

  const preferClassics =
    /\b([1-9]|1[01])\s*mes|meio ano|iniciante|comecand|voltand|pouco tempo|basico|tradicion|acostumad|simples/.test(
      normHint
    );

  // Exercícios tradicionais reais de academia (incluindo traduções literais do catálogo)
  // "desenvolvimento" fica de fora daqui de propósito para não dominar sempre o Treino A
  const STAPLE_REGEX =
    /supino reto|supino inclinado|supino declinado|supino.*maquina|crucifixo|voador|peck deck|crossover|flexao de braco|elevacao lateral|elevacao frontal|crucifixo inverso|mergulho assentado|mergulho.*maquina|paralela|triceps.*(maquina|polia|corda|barra|testa|frances)|suspensa frontal|puxada.*(frontal|alta|aberta|fechada|triangulo|polia|maquina)|fileira sentada|remada.*(sentada|baixa|curvada|maquina|unilateral|serrote|cavalinho)|barra fixa|encolhimento|rosca.*(scott|direta|alternada|martelo|concentrada|inclinada|barra|polia|maquina|w)|elevacao de joelhos?|abdominal|prancha|leg press horizontal|leg press|cadeira extensora|extensora|cadeira flexora|flexora sentada|cadeira abdutora|abdutora|cadeira adutora|adutora|panturrilha sentad|panturrilha.*maquina|panturrilha em pe|agachamento|elevacao pelvica|afundo|passada|stiff/;

  // Variações exóticas ou traduções ruins que raramente fazem sentido no dia a dia
  const EXOTIC_REGEX =
    /arrasto|drag curl|reverse grip|pegada invertida|revers[ao]\b|zotman|sissy|jefferson|atras da nuca|behind the neck|bom dia|good morning|linha da barra|maquina t\b|t-bar/;

  const activeItems = [];
  const keywordMatches = [];
  const bySubStaple = new Map();
  const bySubOther = new Map();

  for (const ex of catalog) {
    const exId = String(ex.id).trim();
    const cls = classifyExercise(ex);
    if (!cls.workouts.includes(splitLetter)) continue;

    const eqCat = detectEquipCategory(ex);
    const compactItem = {
      id: exId,
      name: ex.name,
      subTarget: cls.subTarget,
      eq: equipShortCode(eqCat)
    };

    if (activeIds.has(exId)) {
      activeItems.push(compactItem);
      continue;
    }
    if (pausedIds.has(exId)) continue;

    const exSearchable = normalizeText(`${ex.name} ${ex.equipmentLabel || ''}`);
    const hasKeywordHit = keywords.some((kw) => exSearchable.includes(kw));
    const isStaple = STAPLE_REGEX.test(exSearchable);
    const isExotic = EXOTIC_REGEX.test(exSearchable);
    const isMesaFlexora = /mesa flexora/.test(exSearchable);

    if (hasKeywordHit && (!isExotic || normHint.includes('arrasto') || normHint.includes('revers'))) {
      keywordMatches.push({ ...compactItem, score: isStaple ? 2 : 1 });
    }

    if (isExotic && !hasKeywordHit) continue;
    // Se for menos de 1 ano e não pediu mesa flexora, prioriza cadeira flexora sentada
    if (preferClassics && isMesaFlexora && !hasKeywordHit) continue;
    // Em modo geração sem pedido explícito, segura Desenvolvimento na Máquina para variar melhor
    if (
      mode === 'generate_workout' &&
      /desenvolvimento.*maquina/.test(exSearchable) &&
      !wantsDesenv &&
      !hasKeywordHit
    ) {
      continue;
    }

    // Em "Mais Máquinas", trata polia como equipamento igualmente bem-vindo (ex.: Fileira sentada no Polia / Tríceps corda)
    const isPreferredEquip =
      equipmentPref === 'misto' ||
      eqCat === equipmentPref ||
      (equipmentPref === 'maquina' && eqCat === 'polia') ||
      (boostPolia && eqCat === 'polia') ||
      (boostLivre && eqCat === 'livre') ||
      (boostMaquina && eqCat === 'maquina');

    const targetMap = isStaple && isPreferredEquip ? bySubStaple : bySubOther;
    if (!targetMap.has(cls.subTarget)) targetMap.set(cls.subTarget, []);
    targetMap.get(cls.subTarget).push({
      ...compactItem,
      rank: (isStaple ? 2 : 0) + (isPreferredEquip ? 1 : 0)
    });
  }

  const chosen = [...activeItems];
  const seen = new Set(activeItems.map((i) => i.id));

  const sortedKw = shuffleArray(keywordMatches).sort((a, b) => b.score - a.score);
  for (const item of sortedKw.slice(0, 20)) {
    if (chosen.length >= maxTotal) break;
    if (!seen.has(item.id)) {
      seen.add(item.id);
      chosen.push({ id: item.id, name: item.name, subTarget: item.subTarget, eq: item.eq });
    }
  }

  const subKeys = Array.from(new Set([...bySubStaple.keys(), ...bySubOther.keys()]));
  const buckets = subKeys.map((k) => {
    const staples = shuffleArray(bySubStaple.get(k) || []);
    const others = shuffleArray(bySubOther.get(k) || []).sort((a, b) => b.rank - a.rank);
    return [...staples, ...others];
  });

  let cursor = 0;
  let added = true;
  while (chosen.length < maxTotal && added) {
    added = false;
    for (const bucket of buckets) {
      if (cursor < bucket.length && chosen.length < maxTotal) {
        const item = bucket[cursor];
        if (!seen.has(item.id)) {
          seen.add(item.id);
          chosen.push({ id: item.id, name: item.name, subTarget: item.subTarget, eq: item.eq });
        }
        added = true;
      }
    }
    cursor++;
  }

  return shuffleArray(chosen);
}


// Hidratação ESTRITA: traduz somente os IDs decididos pela IA — zero fallback automático
function hydrateWorkoutStrict(rawWorkout, catalog) {
  const byId = new Map(catalog.map((ex) => [String(ex.id).trim(), ex]));
  const seenIds = new Set();
  const exercises = [];

  (rawWorkout.exercises || []).forEach((item, idx) => {
    const cleanId = String(item.id || '').trim();
    const found = byId.get(cleanId);
    if (!found) return;
    if (seenIds.has(cleanId)) return;
    seenIds.add(cleanId);

    const cls = classifyExercise(found);
    exercises.push({
      id: `${found.id}-${Date.now()}-${idx}`,
      catalogId: found.id,
      name: found.name,
      target: found.target,
      subTarget: cls.subTarget,
      equipmentLabel: found.equipmentLabel,
      gifUrl: found.gifUrl,
      images: found.images,
      plannedSets: Number(item.plannedSets) || 4,
      historicalRecord: Number(item.currentWeight) || 20,
      currentWeight: String(item.currentWeight || '20'),
      currentReps: String(item.currentReps || '10'),
      reason: String(item.reason || '').trim()
    });
  });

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
  const [interviewSummary, setInterviewSummary] = useState(saved?.interviewSummary || '');
  const [messages, setMessages] = useState(
    saved?.messages || [
      {
        role: 'model',
        text: `Fala, ${firstName}! Sou seu Coach FitFLOW. Vamos montar uma ficha feita para você. Qual é o seu objetivo principal?`
      }
    ]
  );
  const [savedWorkouts, setSavedWorkouts] = useState(saved?.savedWorkouts || []);
  const [pendingWorkout, setPendingWorkout] = useState(saved?.pendingWorkout || null);
  const [pausedExercises, setPausedExercises] = useState(saved?.pausedExercises || []);

  const [swapModalExercise, setSwapModalExercise] = useState(null);
  const [swapSearch, setSwapSearch] = useState('');
  const [swapTargetFilter, setSwapTargetFilter] = useState('');
  const [swapEquipFilter, setSwapEquipFilter] = useState('ALL');

  const [heightInput, setHeightInput] = useState(String(profile.heightCm || 175));
  const [weightInput, setWeightInput] = useState(String(profile.currentWeight || 65));
  const [targetInput, setTargetInput] = useState(String(profile.targetWeight || 80));

  const [catalog, setCatalog] = useState([]);
  const [catalogError, setCatalogError] = useState('');
  const [inputText, setInputText] = useState('');
  const [loading, setLoading] = useState(false);
  const [loadingText, setLoadingText] = useState('Coach está analisando...');
  const [saving, setSaving] = useState(false);

  const [isListening, setIsListening] = useState(false);
  const [voiceError, setVoiceError] = useState('');
  const recognitionRef = useRef(null);
  const chatEndRef = useRef(null);
  const inputRef = useRef(null);

  useEffect(() => {
    fetchFullExerciseCatalog()
      .then((list) => {
        if (Array.isArray(list) && list.length > 0) {
          setCatalog(list);
          setCatalogError('');
        } else {
          setCatalogError('O catálogo carregou vazio.');
        }
      })
      .catch((err) => {
        console.warn('Erro ao carregar catálogo:', err);
        setCatalogError('Falha ao carregar o catálogo de exercícios.');
      });

    return () => {
      try {
        recognitionRef.current?.stop();
      } catch (e) {}
    };
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(
        DRAFT_KEY,
        JSON.stringify({
          step,
          profile,
          interviewSummary,
          messages,
          savedWorkouts,
          pendingWorkout,
          pausedExercises
        })
      );
    } catch (e) {}
  }, [step, profile, interviewSummary, messages, savedWorkouts, pendingWorkout, pausedExercises]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, loading, pendingWorkout, step]);

  const toggleMicrophone = () => {
    setVoiceError('');
    const SpeechRecognition =
      typeof window !== 'undefined' &&
      (window.SpeechRecognition || window.webkitSpeechRecognition);

    if (!SpeechRecognition) {
      setVoiceError('Seu navegador não suporta ditado por voz. Use o Chrome no celular.');
      return;
    }

    if (isListening && recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch (e) {}
      setIsListening(false);
      return;
    }

    const recognition = new SpeechRecognition();
    recognition.lang = 'pt-BR';
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;

    recognition.onstart = () => setIsListening(true);
    recognition.onend = () => setIsListening(false);
    recognition.onerror = (event) => {
      setIsListening(false);
      if (event.error === 'not-allowed') {
        setVoiceError('Permissão do microfone negada no navegador.');
      } else if (event.error === 'no-speech') {
        setVoiceError('Não ouvi sua fala. Tente novamente.');
      } else {
        setVoiceError('Não foi possível captar o áudio agora.');
      }
    };

    recognition.onresult = (event) => {
      const transcript = event.results?.[0]?.[0]?.transcript || '';
      if (transcript.trim()) {
        setInputText((prev) => (prev ? `${prev} ${transcript.trim()}` : transcript.trim()));
        inputRef.current?.focus();
      }
    };

    recognitionRef.current = recognition;
    try {
      recognition.start();
    } catch (e) {
      setIsListening(false);
      setVoiceError('Erro ao iniciar o microfone.');
    }
  };

  const resetDraft = () => {
    try {
      recognitionRef.current?.stop();
    } catch (e) {}
    localStorage.removeItem(DRAFT_KEY);
    setStep('goal');
    setInterviewSummary('');
    setSavedWorkouts([]);
    setPendingWorkout(null);
    setPausedExercises([]);
    setSwapModalExercise(null);
    setSwapTargetFilter('');
    setSwapEquipFilter('ALL');
    setInputText('');
    setVoiceError('');
    setMessages([
      {
        role: 'model',
        text: `Fala, ${firstName}! Recomeçamos do zero. Qual é o seu objetivo principal?`
      }
    ]);
  };

  const ensureCatalog = async () => {
    if (catalog.length > 0) return catalog;
    const loaded = await fetchFullExerciseCatalog();
    if (!Array.isArray(loaded) || loaded.length === 0) {
      throw new Error('Não foi possível carregar o catálogo de exercícios.');
    }
    setCatalog(loaded);
    setCatalogError('');
    return loaded;
  };

  const callAi = async ({
    mode,
    targetStep,
    currentProfile = profile,
    convoMessages = messages,
    activePaused = pausedExercises,
    activeCurrentWorkout = pendingWorkout,
    activeInterviewSummary = interviewSummary,
    activeSavedWorkouts = savedWorkouts,
    hintText = ''
  }) => {
    setLoading(true);
    setLoadingText(
      mode === 'interview'
        ? 'Coach está lendo suas respostas...'
        : mode === 'edit_workout'
        ? 'Coach está ajustando exatamente o que você pediu...'
        : 'Coach está escolhendo os exercícios ideais para você...'
    );

    try {
      let compactSample = [];
      let fullCatalog = catalog;

      if (mode !== 'interview') {
        fullCatalog = await ensureCatalog();
        const combinedHint = `${activeInterviewSummary || ''} ${hintText || ''}`.trim();
        compactSample = buildSmartSplitSample({
          catalog: fullCatalog,
          step: targetStep,
          mode,
          equipmentPref: currentProfile.equipmentPref,
          pausedExercises: activePaused,
          currentWorkout: activeCurrentWorkout,
          hintText: combinedHint
        });
        if (compactSample.length === 0) {
          throw new Error('Nenhum exercício válido foi classificado para este treino.');
        }
      }

      const savedWorkoutsSummary = activeSavedWorkouts.map((w) => ({
        name: w.name,
        exercises: (w.exercises || []).map((e) => e.name)
      }));

      const messagesToSend =
        mode === 'interview' ? convoMessages.slice(-8) : convoMessages.slice(-4);

      const response = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode,
          step: targetStep,
          profile: currentProfile,
          messages: messagesToSend,
          catalogSample: compactSample,
          currentWorkout: activeCurrentWorkout,
          pausedExercises: activePaused,
          savedWorkoutsSummary,
          interviewSummary: activeInterviewSummary
        })
      });

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || 'Erro ao conectar com a IA.');
      }

      if (mode === 'interview') {
        const replyText = data.reply || 'Me conta suas dificuldades e preferências na academia.';
        const nextSummary = data.interviewSummary || activeInterviewSummary;
        setInterviewSummary(nextSummary);

        const nextMsgs = [...convoMessages, { role: 'model', text: replyText }];
        setMessages(nextMsgs);

        if (data.readyToGenerate) {
          setStep('workout_A');
          setPendingWorkout(null);
          await callAi({
            mode: 'generate_workout',
            targetStep: 'workout_A',
            currentProfile,
            convoMessages: nextMsgs,
            activePaused,
            activeCurrentWorkout: null,
            activeInterviewSummary: nextSummary,
            activeSavedWorkouts,
            hintText: nextSummary
          });
          return;
        }
        return;
      }

      const replyText = data.reply || 'Pronto! Dá uma olhada como ficou.';
      const warnings = Array.isArray(data.warnings) ? data.warnings : [];
      const hydrated = data.workout
        ? hydrateWorkoutStrict(data.workout, fullCatalog)
        : null;

      if (hydrated && hydrated.exercises.length > 0) {
        setPendingWorkout(hydrated);
      }

      setMessages((prev) => [
        ...prev,
        {
          role: 'model',
          text: replyText,
          warnings,
          workoutPreview: hydrated && hydrated.exercises.length > 0 ? hydrated : null
        }
      ]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          role: 'model',
          text: `Ops, deu erro (${err.message})`
        }
      ]);
    } finally {
      setLoading(false);
    }
  };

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
    const nextMsgs = [...messages, { role: 'user', text: `${days}x por semana` }];
    setMessages(nextMsgs);
    setStep('interview');
    setPendingWorkout(null);

    await callAi({
      mode: 'interview',
      targetStep: 'interview',
      currentProfile: nextProfile,
      convoMessages: nextMsgs,
      activeInterviewSummary: ''
    });
  };

  const handleStartWorkoutAFromInterview = async () => {
    if (loading) return;
    const summaryFallback =
      interviewSummary ||
      messages
        .filter((m) => m.role === 'user')
        .slice(-4)
        .map((m) => m.text)
        .join(' | ');

    setInterviewSummary(summaryFallback);
    const nextMsgs = [
      ...messages,
      { role: 'user', text: 'Já pode montar meu Treino A analisando tudo que conversamos.' }
    ];
    setMessages(nextMsgs);
    setStep('workout_A');
    setPendingWorkout(null);

    await callAi({
      mode: 'generate_workout',
      targetStep: 'workout_A',
      convoMessages: nextMsgs,
      activeCurrentWorkout: null,
      activeInterviewSummary: summaryFallback,
      hintText: summaryFallback
    });
  };

  const handleRetryGenerateCurrentWorkout = async () => {
    if (loading || !step.startsWith('workout_')) return;
    await callAi({
      mode: 'generate_workout',
      targetStep: step,
      activeCurrentWorkout: null,
      hintText: interviewSummary
    });
  };

  const handleSwapExerciseWithAi = async (exercise) => {
    if (loading || !step.startsWith('workout_')) return;

    const exId = String(exercise.catalogId || exercise.id);
    const nextPaused = pausedExercises.some((p) => String(p.id) === exId)
      ? pausedExercises
      : [...pausedExercises, { id: exId, name: exercise.name }];
    setPausedExercises(nextPaused);

    const requestText = `Troque "${exercise.name}" (${exercise.subTarget || exercise.target}) por outro diferente que faça sentido para meu perfil, mantendo todos os outros exercícios e a ordem exatamente iguais.`;
    const nextMsgs = [...messages, { role: 'user', text: requestText }];
    setMessages(nextMsgs);

    await callAi({
      mode: 'edit_workout',
      targetStep: step,
      convoMessages: nextMsgs,
      activePaused: nextPaused,
      activeCurrentWorkout: pendingWorkout,
      hintText: `${exercise.subTarget || ''} ${exercise.target || ''}`
    });
  };

  const handleManualSwapSelect = (newEx) => {
    if (!swapModalExercise || !pendingWorkout) return;

    const oldId = String(swapModalExercise.catalogId || swapModalExercise.id);
    const nextPaused = pausedExercises.some((p) => String(p.id) === oldId)
      ? pausedExercises
      : [...pausedExercises, { id: oldId, name: swapModalExercise.name }];
    setPausedExercises(nextPaused);

    const cls = classifyExercise(newEx);
    const replacement = {
      id: `${newEx.id}-${Date.now()}`,
      catalogId: newEx.id,
      name: newEx.name,
      target: newEx.target,
      subTarget: cls.subTarget,
      equipmentLabel: newEx.equipmentLabel,
      gifUrl: newEx.gifUrl,
      images: newEx.images,
      plannedSets: swapModalExercise.plannedSets || 4,
      historicalRecord: Number(swapModalExercise.currentWeight) || 20,
      currentWeight: String(swapModalExercise.currentWeight || '20'),
      currentReps: String(swapModalExercise.currentReps || '10'),
      reason: 'Escolhido manualmente por você'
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
      copy.push({
        role: 'user',
        text: `Troquei manualmente "${swapModalExercise.name}" por "${newEx.name}".`
      });
      return copy;
    });

    setSwapModalExercise(null);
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
      const nextMsgs = [
        ...messages,
        { role: 'user', text: 'Aprovado o Treino A! Agora monte o Treino B personalizado.' }
      ];
      setMessages(nextMsgs);
      setStep('workout_B');
      await callAi({
        mode: 'generate_workout',
        targetStep: 'workout_B',
        convoMessages: nextMsgs,
        activeCurrentWorkout: null,
        activeSavedWorkouts: updatedWorkouts,
        hintText: interviewSummary
      });
      return;
    }

    if (step === 'workout_B') {
      const nextMsgs = [
        ...messages,
        { role: 'user', text: 'Aprovado o Treino B! Agora monte o Treino C personalizado com cardio.' }
      ];
      setMessages(nextMsgs);
      setStep('workout_C');
      await callAi({
        mode: 'generate_workout',
        targetStep: 'workout_C',
        convoMessages: nextMsgs,
        activeCurrentWorkout: null,
        activeSavedWorkouts: updatedWorkouts,
        hintText: interviewSummary
      });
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
    if (!trimmed || loading) return;

    setVoiceError('');
    const nextMsgs = [...messages, { role: 'user', text: trimmed }];
    setMessages(nextMsgs);
    setInputText('');

    if (step === 'interview') {
      await callAi({
        mode: 'interview',
        targetStep: 'interview',
        convoMessages: nextMsgs
      });
      return;
    }

    if (step.startsWith('workout_')) {
      await callAi({
        mode: pendingWorkout ? 'edit_workout' : 'generate_workout',
        targetStep: step,
        convoMessages: nextMsgs,
        activeCurrentWorkout: pendingWorkout,
        hintText: trimmed
      });
    }
  };

  const isWorkoutStep = step.startsWith('workout_');
  const isChatInputVisible = step === 'interview' || isWorkoutStep;
  const stepSubTargets = SUBTARGETS_BY_STEP[step] || SUBTARGETS_BY_STEP.workout_A;
  const currentSplitLetter = step === 'workout_B' ? 'B' : step === 'workout_C' ? 'C' : 'A';

  const swapCandidates = useMemo(() => {
    if (!swapModalExercise || !isWorkoutStep) return [];
    const workoutIds = new Set(
      (pendingWorkout?.exercises || []).map((w) => String(w.catalogId || w.id).trim())
    );
    const searchNorm = normalizeText(swapSearch);

    return catalog
      .map((ex) => ({ ex, cls: classifyExercise(ex), equip: detectEquipCategory(ex) }))
      .filter(({ ex, cls, equip }) => {
      if (!cls.workouts.includes(currentSplitLetter)) return false;
        if (workoutIds.has(String(ex.id).trim())) return false;
        if (swapTargetFilter !== 'ALL' && cls.subTarget !== swapTargetFilter) return false;
        if (swapEquipFilter !== 'ALL' && equip !== swapEquipFilter) return false;
        if (searchNorm && !normalizeText(`${ex.name} ${ex.equipmentLabel}`).includes(searchNorm)) {
          return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (profile.equipmentPref !== 'misto') {
          const aMatch = a.equip === profile.equipmentPref ? 0 : 1;
          const bMatch = b.equip === profile.equipmentPref ? 0 : 1;
          if (aMatch !== bMatch) return aMatch - bMatch;
        }
        return String(a.ex.name || '').localeCompare(String(b.ex.name || ''), 'pt-BR');
      });
  }, [
    swapModalExercise,
    isWorkoutStep,
    currentSplitLetter,
    pendingWorkout,
    catalog,
    swapTargetFilter,
    swapEquipFilter,
    swapSearch,
    profile.equipmentPref
  ]);

  return (
    <div
      style={{
        display: 'flex',
        justifyContent: 'center',
        height: '100dvh',
        width: '100%',
        overflow: 'hidden',
        backgroundColor: '#000000'
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: '420px',
          height: '100%',
          backgroundColor: '#0b1118',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          borderLeft: '1px solid #141d26',
          borderRight: '1px solid #141d26'
        }}
      >
        {/* Header */}
        <div
          style={{
            padding: '12px 14px',
            borderBottom: '1px solid #141d26',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            backgroundColor: '#0f1721',
            flexShrink: 0
          }}
        >
          <div>
            <h2
              style={{
                fontSize: '15px',
                fontWeight: '900',
                color: '#ffffff',
                margin: 0,
                display: 'flex',
                alignItems: 'center',
                gap: '6px'
              }}
            >
              <Sparkles style={{ width: '15px', height: '15px', color: '#22c55e' }} />
              Coach FitFLOW
            </h2>
            <span style={{ fontSize: '10px', color: '#9ca3af' }}>
              {step === 'interview'
                ? 'Entrevista rápida • Personalizando sua ficha'
                : step === 'workout_A'
                ? 'Passo 1/3 • Treino A (Peito, Ombro, Tríceps)'
                : step === 'workout_B'
                ? 'Passo 2/3 • Treino B (Costas, Bíceps)'
                : step === 'workout_C'
                ? 'Passo 3/3 • Treino C (Pernas, Core, Cardio)'
                : 'Configurando seu perfil'}
            </span>
          </div>

          <div style={{ display: 'flex', gap: '6px' }}>
            <button
              type="button"
              onClick={() => onChooseManual(profile)}
              title="Montar manualmente"
              style={{
                background: '#141d26',
                border: '1px solid #222f3e',
                color: '#22c55e',
                borderRadius: '10px',
                padding: '6px 8px',
                fontSize: '10px',
                fontWeight: 'bold',
                display: 'flex',
                alignItems: 'center',
                gap: '4px',
                cursor: 'pointer'
              }}
            >
              <Wrench style={{ width: '12px', height: '12px' }} />
              Manual
            </button>
            <button
              type="button"
              onClick={resetDraft}
              title="Recomeçar"
              style={{
                background: '#141d26',
                border: '1px solid #222f3e',
                color: '#9ca3af',
                borderRadius: '10px',
                width: '30px',
                height: '30px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer'
              }}
            >
              <RotateCcw style={{ width: '13px', height: '13px' }} />
            </button>
          </div>
        </div>

        {catalogError && (
          <div
            style={{
              backgroundColor: 'rgba(239, 68, 68, 0.14)',
              borderBottom: '1px solid rgba(239, 68, 68, 0.35)',
              color: '#fca5a5',
              padding: '6px 12px',
              fontSize: '11px',
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              flexShrink: 0
            }}
          >
            <AlertCircle style={{ width: '13px', height: '13px', flexShrink: 0 }} />
            <span>{catalogError}</span>
          </div>
        )}

        {/* Área de conversa rolável */}
        <div
          style={{
            flex: 1,
            minHeight: 0,
            overflowY: 'auto',
            WebkitOverflowScrolling: 'touch',
            padding: '14px',
            display: 'flex',
            flexDirection: 'column',
            gap: '10px'
          }}
        >
          {messages.map((m, idx) => {
            const isUser = m.role === 'user';
            return (
              <div
                key={idx}
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '8px',
                  alignSelf: isUser ? 'flex-end' : 'flex-start',
                  maxWidth: '94%'
                }}
              >
                <div
                  style={{
                    backgroundColor: isUser ? '#22c55e' : '#141d26',
                    color: isUser ? '#000000' : '#f3f4f6',
                    border: isUser ? 'none' : '1px solid #222f3e',
                    borderRadius: isUser ? '14px 14px 4px 14px' : '14px 14px 14px 4px',
                    padding: '10px 12px',
                    fontSize: '12px',
                    lineHeight: '1.45',
                    whiteSpace: 'pre-wrap'
                  }}
                >
                  {m.text}
                </div>

                {Array.isArray(m.warnings) && m.warnings.length > 0 && (
                  <div
                    style={{
                      backgroundColor: 'rgba(245, 158, 11, 0.12)',
                      border: '1px solid rgba(245, 158, 11, 0.35)',
                      borderRadius: '10px',
                      padding: '6px 9px',
                      fontSize: '10px',
                      color: '#fcd34d'
                    }}
                  >
                    {m.warnings.join(' ')}
                  </div>
                )}

                {m.workoutPreview && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                    {m.workoutPreview.cardio && (
                      <div
                        style={{
                          backgroundColor: 'rgba(249, 115, 22, 0.12)',
                          border: '1px solid rgba(249, 115, 22, 0.35)',
                          borderRadius: '10px',
                          padding: '7px 10px',
                          fontSize: '11px',
                          color: '#fdba74'
                        }}
                      >
                        <strong>Cardio:</strong> {m.workoutPreview.cardio}
                      </div>
                    )}

                    {(m.workoutPreview.exercises || []).map((ex, eIdx) => {
                      const badge =
                        SUBTARGET_COLORS[ex.subTarget] || {
                          bg: 'rgba(148, 163, 184, 0.16)',
                          text: '#cbd5e1',
                          border: 'rgba(148, 163, 184, 0.35)'
                        };
                      return (
                        <div
                          key={ex.id || eIdx}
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
                              onError={(e) => {
                                e.currentTarget.style.visibility = 'hidden';
                              }}
                              style={{
                                width: '56px',
                                height: '56px',
                                borderRadius: '8px',
                                objectFit: 'cover',
                                backgroundColor: '#ffffff',
                                flexShrink: 0
                              }}
                            />
                          ) : (
                            <div
                              style={{
                                width: '56px',
                                height: '56px',
                                borderRadius: '8px',
                                backgroundColor: '#0b1118',
                                flexShrink: 0
                              }}
                            />
                          )}

                          <div style={{ flex: 1, minWidth: 0 }}>
                            <div
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: '5px',
                                marginBottom: '3px',
                                flexWrap: 'wrap'
                              }}
                            >
                              <span
                                style={{
                                  fontSize: '9px',
                                  fontWeight: '800',
                                  backgroundColor: badge.bg,
                                  color: badge.text,
                                  border: `1px solid ${badge.border}`,
                                  borderRadius: '999px',
                                  padding: '1px 6px'
                                }}
                              >
                                {ex.subTarget || ex.target}
                              </span>
                              <span style={{ fontSize: '9px', color: '#64748b' }}>
                                #{eIdx + 1}
                              </span>
                            </div>

                            <div
                              style={{
                                fontSize: '12px',
                                fontWeight: '800',
                                color: '#ffffff',
                                lineHeight: '1.2'
                              }}
                            >
                              {ex.name}
                            </div>

                            <div style={{ fontSize: '10px', color: '#9ca3af', marginTop: '2px' }}>
                              {ex.equipmentLabel} • {ex.plannedSets}x{ex.currentReps}
                            </div>

                            {ex.reason && (
                              <div
                                style={{
                                  fontSize: '10px',
                                  color: '#86efac',
                                  marginTop: '3px',
                                  lineHeight: '1.25'
                                }}
                              >
                                {ex.reason}
                              </div>
                            )}
                          </div>

                          {isWorkoutStep && (
                            <button
                              type="button"
                              disabled={loading}
                              onClick={() => {
                                setSwapSearch('');
                                setSwapEquipFilter('ALL');
                                setSwapTargetFilter(
                                  stepSubTargets.includes(ex.subTarget)
                                    ? ex.subTarget
                                    : 'ALL'
                                );
                                setSwapModalExercise(ex);
                              }}
                              style={{
                                backgroundColor: '#0b1118',
                                border: '1px solid #222f3e',
                                color: '#d1d5db',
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
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}

          {loading && (
            <div
              style={{
                alignSelf: 'flex-start',
                backgroundColor: '#141d26',
                border: '1px solid #22c55e55',
                borderRadius: '14px',
                padding: '10px 12px',
                fontSize: '12px',
                color: '#22c55e',
                maxWidth: '90%'
              }}
            >
              {loadingText}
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
                  style={{
                    backgroundColor: '#141d26',
                    border: '1px solid #22c55e',
                    color: '#ffffff',
                    fontWeight: '800',
                    fontSize: '12px',
                    padding: '11px',
                    borderRadius: '12px',
                    cursor: 'pointer',
                    textAlign: 'left'
                  }}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          )}

          {step === 'equipment' && (
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: '1fr 1fr 1fr',
                gap: '6px',
                marginTop: '4px'
              }}
            >
              {[
                { id: 'maquina', label: 'Mais Máquinas' },
                { id: 'misto', label: 'Misto (Ideal)' },
                { id: 'livre', label: 'Peso Livre' }
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => handleSelectEquipment(opt.id, opt.label)}
                  style={{
                    backgroundColor: '#141d26',
                    border: '1px solid #22c55e',
                    color: '#ffffff',
                    fontWeight: '800',
                    fontSize: '11px',
                    padding: '10px 6px',
                    borderRadius: '10px',
                    cursor: 'pointer'
                  }}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          )}

          {step === 'measures' && (
            <form
              onSubmit={handleSubmitMeasures}
              style={{
                backgroundColor: '#141d26',
                border: '1px solid #222f3e',
                borderRadius: '12px',
                padding: '10px',
                display: 'flex',
                flexDirection: 'column',
                gap: '8px'
              }}
            >
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '6px' }}>
                <div>
                  <span style={{ fontSize: '9px', color: '#9ca3af', display: 'block' }}>
                    Altura (cm)
                  </span>
                  <input
                    type="number"
                    required
                    value={heightInput}
                    onChange={(e) => setHeightInput(e.target.value)}
                    style={{
                      width: '100%',
                      backgroundColor: '#0b1118',
                      border: '1px solid #222f3e',
                      borderRadius: '8px',
                      padding: '6px',
                      color: '#fff',
                      fontWeight: 'bold'
                    }}
                  />
                </div>
                <div>
                  <span style={{ fontSize: '9px', color: '#9ca3af', display: 'block' }}>
                    Peso (kg)
                  </span>
                  <input
                    type="number"
                    step="0.1"
                    required
                    value={weightInput}
                    onChange={(e) => setWeightInput(e.target.value)}
                    style={{
                      width: '100%',
                      backgroundColor: '#0b1118',
                      border: '1px solid #222f3e',
                      borderRadius: '8px',
                      padding: '6px',
                      color: '#fff',
                      fontWeight: 'bold'
                    }}
                  />
                </div>
                <div>
                  <span style={{ fontSize: '9px', color: '#22c55e', display: 'block' }}>
                    Meta (kg)
                  </span>
                  <input
                    type="number"
                    step="0.1"
                    required
                    value={targetInput}
                    onChange={(e) => setTargetInput(e.target.value)}
                    style={{
                      width: '100%',
                      backgroundColor: '#0b1118',
                      border: '1px solid #22c55e55',
                      borderRadius: '8px',
                      padding: '6px',
                      color: '#22c55e',
                      fontWeight: 'bold'
                    }}
                  />
                </div>
              </div>
              <button
                type="submit"
                style={{
                  backgroundColor: '#22c55e',
                  color: '#000',
                  fontWeight: '900',
                  fontSize: '12px',
                  padding: '9px',
                  borderRadius: '10px',
                  border: 'none',
                  cursor: 'pointer'
                }}
              >
                Continuar
              </button>
            </form>
          )}

          {step === 'days' && (
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: '1fr 1fr 1fr',
                gap: '8px',
                marginTop: '4px'
              }}
            >
              {[3, 4, 5].map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => handleSelectDays(d)}
                  style={{
                    backgroundColor: '#141d26',
                    border: '1px solid #22c55e',
                    color: '#ffffff',
                    fontWeight: '900',
                    fontSize: '12px',
                    padding: '11px',
                    borderRadius: '10px',
                    cursor: 'pointer'
                  }}
                >
                  {d}x / sem
                </button>
              ))}
            </div>
          )}

          <div ref={chatEndRef} />
        </div>

        {/* Atalho para gerar Treino A quando quiser encerrar a entrevista */}
        {step === 'interview' && !loading && (
          <div
            style={{
              padding: '8px 14px',
              backgroundColor: 'rgba(34, 197, 94, 0.08)',
              borderTop: '1px solid rgba(34, 197, 94, 0.28)',
              flexShrink: 0
            }}
          >
            <button
              type="button"
              onClick={handleStartWorkoutAFromInterview}
              style={{
                width: '100%',
                backgroundColor: '#141d26',
                color: '#22c55e',
                border: '1px solid #22c55e',
                fontWeight: '800',
                fontSize: '11px',
                padding: '9px 12px',
                borderRadius: '10px',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '6px'
              }}
            >
              <span>Já respondi tudo — montar Treino A agora</span>
              <ArrowRight style={{ width: '14px', height: '14px' }} />
            </button>
          </div>
        )}

        {/* Botão de tentar novamente caso a geração do treino falhe */}
        {isWorkoutStep && !pendingWorkout && !loading && (
          <div
            style={{
              padding: '8px 14px',
              backgroundColor: 'rgba(245, 158, 11, 0.1)',
              borderTop: '1px solid rgba(245, 158, 11, 0.3)',
              flexShrink: 0
            }}
          >
            <button
              type="button"
              onClick={handleRetryGenerateCurrentWorkout}
              style={{
                width: '100%',
                backgroundColor: '#22c55e',
                color: '#000000',
                fontWeight: '900',
                fontSize: '12px',
                padding: '10px 12px',
                borderRadius: '10px',
                border: 'none',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '6px'
              }}
            >
              <RefreshCw style={{ width: '14px', height: '14px' }} />
              <span>Tentar gerar Treino {currentSplitLetter} agora</span>
            </button>
          </div>
        )}

        {/* Botão de aprovar treino */}
        {isWorkoutStep && pendingWorkout && (
          <div
            style={{
              padding: '9px 14px',
              backgroundColor: 'rgba(34, 197, 94, 0.1)',
              borderTop: '1px solid rgba(34, 197, 94, 0.35)',
              flexShrink: 0
            }}
          >
            <button
              type="button"
              disabled={loading || saving}
              onClick={handleApproveCurrentWorkout}
              style={{
                width: '100%',
                backgroundColor: '#22c55e',
                color: '#000000',
                fontWeight: '900',
                fontSize: '12px',
                padding: '11px',
                borderRadius: '12px',
                border: 'none',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '6px'
              }}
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

        {voiceError && (
          <div
            style={{
              padding: '5px 14px',
              fontSize: '10px',
              color: '#fca5a5',
              backgroundColor: 'rgba(239, 68, 68, 0.12)',
              borderTop: '1px solid rgba(239, 68, 68, 0.3)',
              flexShrink: 0
            }}
          >
            {voiceError}
          </div>
        )}

        {/* Campo de texto + Microfone */}
        {isChatInputVisible && (
          <form
            onSubmit={handleSendText}
            style={{
              padding: '10px 14px calc(10px + env(safe-area-inset-bottom)) 14px',
              borderTop: '1px solid #141d26',
              display: 'flex',
              gap: '8px',
              backgroundColor: '#0f1721',
              flexShrink: 0
            }}
          >
            <button
              type="button"
              onClick={toggleMicrophone}
              title={isListening ? 'Parar gravação' : 'Falar por voz'}
              style={{
                backgroundColor: isListening ? '#ef4444' : '#141d26',
                color: '#ffffff',
                border: isListening ? '1px solid #f87171' : '1px solid #222f3e',
                borderRadius: '12px',
                width: '40px',
                flexShrink: 0,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer'
              }}
            >
              {isListening ? (
                <MicOff style={{ width: '16px', height: '16px' }} />
              ) : (
                <Mic style={{ width: '16px', height: '16px' }} />
              )}
            </button>
            <input
              ref={inputRef}
              type="text"
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              onFocus={() =>
                setTimeout(() => chatEndRef.current?.scrollIntoView({ behavior: 'smooth' }), 300)
              }
              placeholder={
                isListening
                  ? 'Ouvindo você...'
                  : step === 'interview'
                  ? 'Conte seu nível, dores ou preferências...'
                  : 'Peça trocas, nova ordem, mais séries...'
              }
              style={{
                flex: 1,
                minWidth: 0,
                backgroundColor: '#141d26',
                border: '1px solid #222f3e',
                borderRadius: '12px',
                padding: '10px 12px',
                color: '#ffffff',
                fontSize: '13px',
                outline: 'none'
              }}
            />
            <button
              type="submit"
              disabled={loading || !inputText.trim()}
              style={{
                backgroundColor: loading || !inputText.trim() ? '#1f2937' : '#22c55e',
                color: loading || !inputText.trim() ? '#6b7280' : '#000000',
                border: 'none',
                borderRadius: '12px',
                width: '40px',
                flexShrink: 0,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: loading || !inputText.trim() ? 'default' : 'pointer'
              }}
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
              backgroundColor: 'rgba(0,0,0,0.82)',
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
                maxHeight: '85dvh',
                backgroundColor: '#0f1721',
                borderTop: '1px solid #222f3e',
                borderRadius: '18px 18px 0 0',
                padding: '14px 14px calc(14px + env(safe-area-inset-bottom)) 14px',
                display: 'flex',
                flexDirection: 'column',
                gap: '10px'
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px' }}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: '14px', fontWeight: '900', color: '#fff' }}>
                    Trocar {swapModalExercise.name}
                  </div>
                  <div style={{ fontSize: '11px', color: '#9ca3af' }}>
                    {swapCandidates.length} opções disponíveis neste treino
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setSwapModalExercise(null)}
                  style={{
                    background: '#141d26',
                    border: '1px solid #222f3e',
                    color: '#fff',
                    borderRadius: '8px',
                    width: '32px',
                    height: '32px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    cursor: 'pointer',
                    flexShrink: 0
                  }}
                >
                  <X style={{ width: '16px', height: '16px' }} />
                </button>
              </div>

              <button
                type="button"
                onClick={() => {
                  const target = swapModalExercise;
                  setSwapModalExercise(null);
                  handleSwapExerciseWithAi(target);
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
                {stepSubTargets.map((subName) => {
                  const active = swapTargetFilter === subName;
                  return (
                    <button
                      key={subName}
                      type="button"
                      onClick={() => setSwapTargetFilter(subName)}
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
                      {subName}
                    </button>
                  );
                })}
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '6px' }}>
                {[
                  { id: 'ALL', label: 'Todos' },
                  { id: 'maquina', label: 'Máquina' },
                  { id: 'polia', label: 'Polia' },
                  { id: 'livre', label: 'Livre' }
                ].map((eq) => {
                  const active = swapEquipFilter === eq.id;
                  return (
                    <button
                      key={eq.id}
                      type="button"
                      onClick={() => setSwapEquipFilter(eq.id)}
                      style={{
                        backgroundColor: active ? 'rgba(34,197,94,0.18)' : '#141d26',
                        color: active ? '#86efac' : '#9ca3af',
                        border: active ? '1px solid #22c55e' : '1px solid #222f3e',
                        borderRadius: '8px',
                        padding: '6px 4px',
                        fontSize: '10px',
                        fontWeight: '800',
                        cursor: 'pointer'
                      }}
                    >
                      {eq.label}
                    </button>
                  );
                })}
              </div>

              <div style={{ position: 'relative' }}>
                <Search
                  style={{
                    width: '14px',
                    height: '14px',
                    color: '#6b7280',
                    position: 'absolute',
                    left: '10px',
                    top: '50%',
                    transform: 'translateY(-50%)'
                  }}
                />
                <input
                  type="text"
                  value={swapSearch}
                  onChange={(e) => setSwapSearch(e.target.value)}
                  placeholder="Buscar exercício ou aparelho..."
                  style={{
                    width: '100%',
                    boxSizing: 'border-box',
                    backgroundColor: '#141d26',
                    border: '1px solid #222f3e',
                    borderRadius: '10px',
                    padding: '8px 10px 8px 30px',
                    color: '#fff',
                    fontSize: '12px',
                    outline: 'none'
                  }}
                />
              </div>

              <div
                style={{
                  overflowY: 'auto',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '8px',
                  minHeight: '120px'
                }}
              >
                {swapCandidates.map(({ ex, cls }) => (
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
                      onError={(e) => {
                        e.currentTarget.style.visibility = 'hidden';
                      }}
                      style={{
                        width: '50px',
                        height: '50px',
                        borderRadius: '8px',
                        objectFit: 'cover',
                        backgroundColor: '#fff',
                        flexShrink: 0
                      }}
                    />
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: '12px', fontWeight: '800', color: '#fff' }}>
                        {ex.name}
                      </div>
                      <div style={{ fontSize: '10px', color: '#9ca3af', marginTop: '2px' }}>
                        {cls.subTarget} • {ex.equipmentLabel}
                      </div>
                    </div>
                  </button>
                ))}
                {swapCandidates.length === 0 && (
                  <div
                    style={{
                      fontSize: '12px',
                      color: '#9ca3af',
                      textAlign: 'center',
                      padding: '16px'
                    }}
                  >
                    Nenhum outro exercício encontrado com esse filtro.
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
