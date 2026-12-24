const MESSAGES_BY_GROUP = {
  A: [
    'Dia de Peito, Ombro e Tríceps! O Supino já perguntou se você vem hoje ou se vai inventar desculpa.',
    'O peitoral não vai crescer sozinho. Bora encher o Peck Deck de orgulho e bater aquele recorde!',
    'Hoje é dia de empurrar peso e sair da academia andando de lado. Foco no Treino A!'
  ],
  B: [
    'Dia de Costas e Bíceps! Bora ficar com as costas em V — ou pelo menos tentar subir essa carga na remada.',
    'A puxada mandou avisar que a barra está com saudade da sua mão. Bora pro Treino B!',
    'Rosca Scott e abdômen te esperando. Hoje a gravidade que lute!'
  ],
  C: [
    'O Leg Day mandou chamar! O Leg Press já avisou que hoje não tem moleza e quer ver peso novo.',
    'Pula o treino de perna não, hein! Bora encarar a Extensora e sair da academia tremendo.',
    'Dia de Pernas completas: amanhã vai doer pra sentar, mas hoje você vai agradecer!'
  ],
  default: [
    'Bora treinar! A evolução não tira férias — hoje é dia de superar o seu último registro.',
    'Seu eu do futuro agradece cada repetição feita hoje. Vamos nessa!'
  ]
};

const RESTING_MESSAGES = [
  'Músculo ainda em reconstrução! Aproveita para descansar, comer bem e bater a proteína.',
  'O corpo também cresce no descanso. Segura a ansiedade que já já o próximo treino libera!'
];

/**
 * Gera uma mensagem aleatória com humor contextualizada ao treino atual.
 * @param {Object} workout - Objeto do treino recomendado (A, B ou C)
 * @param {Object} circleStatus - Status retornado por evaluateWorkoutCircleStatus
 */
export function getCoachMessage(workout, circleStatus) {
  if (circleStatus?.level === 'red') {
    const idx = Math.floor(Math.random() * RESTING_MESSAGES.length);
    return RESTING_MESSAGES[idx];
  }

  const key = workout?.id || 'default';
  const pool = MESSAGES_BY_GROUP[key] || MESSAGES_BY_GROUP.default;
  const idx = Math.floor(Math.random() * pool.length);
  return pool[idx];
}
