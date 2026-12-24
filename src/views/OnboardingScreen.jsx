import React, { useState, useRef, useEffect } from 'react';
import { Dumbbell, Flame, Activity, Sparkles, ArrowRight, Wrench, Ruler, Send, CheckCircle2, ArrowLeft } from 'lucide-react';
import { saveInitialPlan } from '../services/workoutService';

function extractWorkoutsJson(text) {
  const match = text.match(/```json\s*([\s\S]*?)```/i);
  if (!match) return null;
  try {
    const parsed = JSON.parse(match[1].trim());
    if (Array.isArray(parsed?.workouts) && parsed.workouts.length > 0) {
      return parsed.workouts;
    }
  } catch (e) {
    console.warn('JSON ainda inválido ou incompleto:', e);
  }
  return null;
}

function cleanMessageText(text) {
  return text.replace(/```json[\s\S]*?```/gi, '').trim();
}

export default function OnboardingScreen({ user, onComplete, onChooseManual }) {
  const [goal, setGoal] = useState('hipertrofia');
  const [equipmentPref, setEquipmentPref] = useState('misto');
  const [heightCm, setHeightCm] = useState('175');
  const [currentWeight, setCurrentWeight] = useState('65');
  const [targetWeight, setTargetWeight] = useState('80');
  const [daysPerWeek, setDaysPerWeek] = useState(3);
  const [loading, setLoading] = useState(false);

  // Estado do Chat IA
  const [chatMode, setChatMode] = useState(false);
  const [messages, setMessages] = useState([]);
  const [inputText, setInputText] = useState('');
  const [suggestedWorkouts, setSuggestedWorkouts] = useState(null);
  const [saving, setSaving] = useState(false);
  const chatEndRef = useRef(null);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, loading]);

  const goals = [
    { id: 'hipertrofia', title: 'Ganhar Massa (Hipertrofia)', desc: 'Foco em carga progressiva e volume muscular', icon: Dumbbell },
    { id: 'emagrecimento', title: 'Perder Peso / Definição', desc: 'Mais repetições, ritmo alto e gasto calórico', icon: Flame },
    { id: 'condicionamento', title: 'Condicionamento e Saúde', desc: 'Equilíbrio de força, resistência e mobilidade', icon: Activity }
  ];

  const calculateStatus = () => {
    const h = (parseFloat(heightCm) || 0) / 100;
    const w = parseFloat(currentWeight) || 0;
    if (h <= 0.5 || w <= 20) return null;

    const bmi = w / (h * h);
    const minIdeal = (18.5 * h * h).toFixed(1);
    const maxIdeal = (24.9 * h * h).toFixed(1);

    if (bmi < 18.5) return { bmi: bmi.toFixed(1), label: 'Abaixo do peso', color: '#38bdf8', range: `${minIdeal}kg - ${maxIdeal}kg` };
    if (bmi < 25) return { bmi: bmi.toFixed(1), label: 'Peso ideal', color: '#22c55e', range: `${minIdeal}kg - ${maxIdeal}kg` };
    if (bmi < 30) return { bmi: bmi.toFixed(1), label: 'Acima do peso', color: '#f59e0b', range: `${minIdeal}kg - ${maxIdeal}kg` };
    return { bmi: bmi.toFixed(1), label: 'Obesidade', color: '#ef4444', range: `${minIdeal}kg - ${maxIdeal}kg` };
  };

  const bodyStatus = calculateStatus();

  const getProfilePayload = () => ({
    goal,
    equipmentPref,
    heightCm: parseFloat(heightCm) || 175,
    currentWeight: parseFloat(currentWeight) || 70,
    targetWeight: parseFloat(targetWeight) || 75,
    bmi: bodyStatus ? parseFloat(bodyStatus.bmi) : null,
    bodyStatusLabel: bodyStatus ? bodyStatus.label : 'Não informado',
    daysPerWeek
  });

  const callAiCoach = async (conversationMessages) => {
    setLoading(true);
    try {
      const response = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: conversationMessages,
          profile: getProfilePayload()
        })
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || 'Erro ao conversar com o Coach IA');
      }

      const rawReply = data.reply || '';
      const extracted = extractWorkoutsJson(rawReply);
      if (extracted) {
        setSuggestedWorkouts(extracted);
      }

      setMessages([
        ...conversationMessages,
        { role: 'model', text: cleanMessageText(rawReply) || rawReply }
      ]);
    } catch (err) {
      setMessages([
        ...conversationMessages,
        {
          role: 'model',
          text: `Ops, não consegui conectar com a IA agora (${err.message}). Confere se a variável GEMINI_API_KEY está salva na Vercel.`
        }
      ]);
    } finally {
      setLoading(false);
    }
  };

  const handleStartAiChat = async (e) => {
    e.preventDefault();
    const profile = getProfilePayload();
    const initialUserMsg = {
      role: 'user',
      text: `Oi Coach! Quero montar uma ficha ABC (${profile.daysPerWeek}x/semana) para ${profile.goal}, preferência de aparelhos "${profile.equipmentPref}", ${profile.heightCm}cm, ${profile.currentWeight}kg (meta ${profile.targetWeight}kg). Me sugere o Treino A e um plano de cardio primeiro?`
    };
    setChatMode(true);
    setMessages([initialUserMsg]);
    setSuggestedWorkouts(null);
    await callAiCoach([initialUserMsg]);
  };

  const handleSendMessage = async (e) => {
    e.preventDefault();
    const trimmed = inputText.trim();
    if (!trimmed || loading) return;

    const updated = [...messages, { role: 'user', text: trimmed }];
    setMessages(updated);
    setInputText('');
    await callAiCoach(updated);
  };

  const handleApproveAndSave = async () => {
    if (!suggestedWorkouts) return;
    setSaving(true);
    try {
      const profile = getProfilePayload();
      const savedData = await saveInitialPlan(user.uid, profile, suggestedWorkouts);
      onComplete(savedData);
    } catch (error) {
      console.error('Erro ao salvar plano inicial:', error);
      alert('Erro ao salvar sua ficha no Supabase. Tente novamente.');
    } finally {
      setSaving(false);
    }
  };

  if (chatMode) {
    return (
      <div style={{ display: 'flex', justifyContent: 'center', minHeight: '100vh', backgroundColor: '#000000' }}>
        <div style={{ width: '100%', maxWidth: '420px', backgroundColor: '#0b1118', minHeight: '100vh', display: 'flex', flexDirection: 'column', borderLeft: '1px solid #141d26', borderRight: '1px solid #141d26' }}>
          {/* Cabeçalho do Chat */}
          <div style={{ padding: '14px 16px', borderBottom: '1px solid #141d26', display: 'flex', alignItems: 'center', gap: '10px', backgroundColor: '#0f1721' }}>
            <button
              type="button"
              onClick={() => setChatMode(false)}
              style={{ background: 'none', border: '1px solid #222f3e', color: '#d1d5db', borderRadius: '10px', width: '34px', height: '34px', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}
            >
              <ArrowLeft style={{ width: '16px', height: '16px' }} />
            </button>
            <div>
              <h2 style={{ fontSize: '15px', fontWeight: '900', color: '#ffffff', margin: 0, display: 'flex', alignItems: 'center', gap: '6px' }}>
                <Sparkles style={{ width: '15px', height: '15px', color: '#22c55e' }} />
                Coach FitFLOW (IA)
              </h2>
              <span style={{ fontSize: '10px', color: '#9ca3af' }}>Ajuste aparelhos, séries e cardio antes de salvar</span>
            </div>
          </div>

          {/* Lista de Mensagens */}
          <div style={{ flex: 1, overflowY: 'auto', padding: '16px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
            {messages.map((m, idx) => {
              const isUser = m.role === 'user';
              return (
                <div
                  key={idx}
                  style={{
                    alignSelf: isUser ? 'flex-end' : 'flex-start',
                    maxWidth: '88%',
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
              );
            })}
            {loading && (
              <div style={{ alignSelf: 'flex-start', backgroundColor: '#141d26', border: '1px solid #222f3e', borderRadius: '14px', padding: '10px 12px', fontSize: '12px', color: '#22c55e' }}>
                Coach está pensando no seu treino...
              </div>
            )}
            <div ref={chatEndRef} />
          </div>

          {/* Botão de Salvar quando a IA gerar o JSON aprovado */}
          {suggestedWorkouts && (
            <div style={{ padding: '10px 16px', backgroundColor: 'rgba(34, 197, 94, 0.1)', borderTop: '1px solid rgba(34, 197, 94, 0.35)' }}>
              <button
                type="button"
                disabled={saving}
                onClick={handleApproveAndSave}
                style={{ width: '100%', backgroundColor: '#22c55e', color: '#000000', fontWeight: '900', fontSize: '12px', padding: '12px', borderRadius: '12px', border: 'none', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px' }}
              >
                <CheckCircle2 style={{ width: '16px', height: '16px' }} />
                <span>{saving ? 'SALVANDO NO SUPABASE...' : `SALVAR FICHA (${suggestedWorkouts.length} TREINOS)`}</span>
              </button>
            </div>
          )}

          {/* Campo de Envio */}
          <form onSubmit={handleSendMessage} style={{ padding: '12px 16px', borderTop: '1px solid #141d26', display: 'flex', gap: '8px', backgroundColor: '#0f1721' }}>
            <input
              type="text"
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              placeholder="Ex: Não tenho Peck Deck, troca por..."
              style={{ flex: 1, backgroundColor: '#141d26', border: '1px solid #222f3e', borderRadius: '12px', padding: '11px 12px', color: '#ffffff', fontSize: '12px', outline: 'none' }}
            />
            <button
              type="submit"
              disabled={loading || !inputText.trim()}
              style={{ backgroundColor: '#22c55e', color: '#000000', border: 'none', borderRadius: '12px', width: '42px', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}
            >
              <Send style={{ width: '16px', height: '16px' }} />
            </button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', justifyContent: 'center', minHeight: '100vh', backgroundColor: '#000000' }}>
      <div style={{ width: '100%', maxWidth: '420px', backgroundColor: '#0b1118', minHeight: '100vh', padding: '18px 20px', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', borderLeft: '1px solid #141d26', borderRight: '1px solid #141d26' }}>
        <form onSubmit={handleStartAiChat} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          {/* Cabeçalho */}
          <div>
            <h1 style={{ fontSize: '20px', fontWeight: '900', color: '#ffffff', margin: '0 0 2px 0' }}>
              Bora montar seu plano, {user.displayName?.split(' ')[0] || 'Atleta'}!
            </h1>
            <p style={{ fontSize: '11px', color: '#9ca3af', margin: 0 }}>
              Personalize medidas, estilo de treino e converse com a IA (com cardio!).
            </p>
          </div>

          {/* 1. Objetivo */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            <label style={{ fontSize: '10px', fontWeight: 'bold', color: '#9ca3af', textTransform: 'uppercase' }}>1. Objetivo principal</label>
            {goals.map((item) => {
              const Icon = item.icon;
              const isSelected = goal === item.id;
              return (
                <div
                  key={item.id}
                  onClick={() => setGoal(item.id)}
                  style={{
                    display: 'flex', alignItems: 'center', gap: '10px', padding: '9px 12px',
                    backgroundColor: isSelected ? 'rgba(34, 197, 94, 0.12)' : '#141d26',
                    border: isSelected ? '1px solid #22c55e' : '1px solid #222f3e',
                    borderRadius: '12px', cursor: 'pointer'
                  }}
                >
                  <div style={{ width: '30px', height: '30px', borderRadius: '8px', backgroundColor: isSelected ? '#22c55e' : '#0b1118', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                    <Icon style={{ width: '15px', height: '15px', color: isSelected ? '#000000' : '#22c55e' }} />
                  </div>
                  <div>
                    <h4 style={{ fontSize: '12px', fontWeight: '800', color: '#ffffff', margin: 0 }}>{item.title}</h4>
                    <span style={{ fontSize: '10px', color: '#9ca3af' }}>{item.desc}</span>
                  </div>
                </div>
              );
            })}
          </div>

          {/* 2. Preferência de Equipamentos */}
          <div>
            <label style={{ fontSize: '10px', fontWeight: 'bold', color: '#9ca3af', textTransform: 'uppercase', display: 'block', marginBottom: '5px' }}>2. Preferência de aparelhos</label>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '6px' }}>
              {[
                { id: 'maquina', label: 'Mais Máquinas' },
                { id: 'misto', label: 'Misto (Ideal)' },
                { id: 'livre', label: 'Mais Peso Livre' }
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setEquipmentPref(opt.id)}
                  style={{
                    padding: '8px 6px', borderRadius: '10px', fontWeight: '800', fontSize: '11px', cursor: 'pointer',
                    backgroundColor: equipmentPref === opt.id ? '#22c55e' : '#141d26',
                    color: equipmentPref === opt.id ? '#000000' : '#ffffff',
                    border: equipmentPref === opt.id ? 'none' : '1px solid #222f3e'
                  }}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* 3. Medidas */}
          <div>
            <label style={{ fontSize: '10px', fontWeight: 'bold', color: '#9ca3af', textTransform: 'uppercase', display: 'block', marginBottom: '5px' }}>3. Suas Medidas</label>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '8px' }}>
              <div style={{ backgroundColor: '#141d26', border: '1px solid #222f3e', borderRadius: '10px', padding: '7px 10px' }}>
                <span style={{ fontSize: '8px', color: '#9ca3af', fontWeight: 'bold', textTransform: 'uppercase', display: 'flex', alignItems: 'center', gap: '3px' }}>
                  <Ruler style={{ width: '9px', height: '9px', color: '#22c55e' }} /> Altura (cm)
                </span>
                <input type="number" required min="100" max="250" value={heightCm} onChange={(e) => setHeightCm(e.target.value)} style={{ width: '100%', backgroundColor: 'transparent', border: 'none', color: '#ffffff', fontSize: '15px', fontWeight: '900', outline: 'none' }} />
              </div>

              <div style={{ backgroundColor: '#141d26', border: '1px solid #222f3e', borderRadius: '10px', padding: '7px 10px' }}>
                <span style={{ fontSize: '8px', color: '#9ca3af', fontWeight: 'bold', textTransform: 'uppercase', display: 'block' }}>Peso Atual</span>
                <input type="number" step="0.1" required value={currentWeight} onChange={(e) => setCurrentWeight(e.target.value)} style={{ width: '100%', backgroundColor: 'transparent', border: 'none', color: '#ffffff', fontSize: '15px', fontWeight: '900', outline: 'none' }} />
              </div>

              <div style={{ backgroundColor: '#141d26', border: '1px solid rgba(34, 197, 94, 0.4)', borderRadius: '10px', padding: '7px 10px' }}>
                <span style={{ fontSize: '8px', color: '#22c55e', fontWeight: 'bold', textTransform: 'uppercase', display: 'block' }}>Peso Meta</span>
                <input type="number" step="0.1" required value={targetWeight} onChange={(e) => setTargetWeight(e.target.value)} style={{ width: '100%', backgroundColor: 'transparent', border: 'none', color: '#22c55e', fontSize: '15px', fontWeight: '900', outline: 'none' }} />
              </div>
            </div>

            {bodyStatus && (
              <div style={{ marginTop: '6px', backgroundColor: '#141d26', border: `1px solid ${bodyStatus.color}44`, borderRadius: '10px', padding: '7px 10px', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <div>
                  <span style={{ fontSize: '8px', color: '#9ca3af', display: 'block' }}>Status Atual (IMC {bodyStatus.bmi})</span>
                  <span style={{ fontSize: '11px', fontWeight: '900', color: bodyStatus.color }}>{bodyStatus.label}</span>
                </div>
                <div style={{ textAlign: 'right' }}>
                  <span style={{ fontSize: '8px', color: '#9ca3af', display: 'block' }}>Faixa Ideal p/ {heightCm}cm</span>
                  <span style={{ fontSize: '11px', fontWeight: 'bold', color: '#ffffff' }}>{bodyStatus.range}</span>
                </div>
              </div>
            )}
          </div>

          {/* 4. Frequência Semanal */}
          <div>
            <label style={{ fontSize: '10px', fontWeight: 'bold', color: '#9ca3af', textTransform: 'uppercase', display: 'block', marginBottom: '5px' }}>4. Dias na semana (Rotação ABC)</label>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '8px' }}>
              {[3, 4, 5].map((num) => (
                <button
                  key={num}
                  type="button"
                  onClick={() => setDaysPerWeek(num)}
                  style={{
                    padding: '8px', borderRadius: '10px', fontWeight: '900', fontSize: '12px', cursor: 'pointer',
                    backgroundColor: daysPerWeek === num ? '#22c55e' : '#141d26',
                    color: daysPerWeek === num ? '#000000' : '#ffffff',
                    border: daysPerWeek === num ? 'none' : '1px solid #222f3e'
                  }}
                >
                  {num}x / sem
                </button>
              ))}
            </div>
          </div>

          {/* Botões Finais */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginTop: '4px' }}>
            <button
              type="submit"
              disabled={loading}
              style={{ width: '100%', backgroundColor: '#22c55e', color: '#000000', fontWeight: '900', fontSize: '13px', padding: '13px', borderRadius: '12px', border: 'none', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px', boxShadow: '0 4px 16px rgba(34, 197, 94, 0.35)' }}
            >
              <Sparkles style={{ width: '16px', height: '16px' }} />
              <span>CONVERSAR COM A IA E CRIAR</span>
              <ArrowRight style={{ width: '16px', height: '16px' }} />
            </button>

            <button
              type="button"
              disabled={loading}
              onClick={() => onChooseManual(getProfilePayload())}
              style={{ width: '100%', backgroundColor: '#141d26', color: '#ffffff', fontWeight: '800', fontSize: '12px', padding: '11px', borderRadius: '12px', border: '1px solid #222f3e', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px' }}
            >
              <Wrench style={{ width: '15px', height: '15px', color: '#22c55e' }} />
              <span>MONTAR MEU PRÓPRIO TREINO</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
