import { supabase } from './supabaseClient';

// Converte o usuário do Supabase para o mesmo formato que o FitFLOW já espera
function mapSupabaseUser(sessionUser) {
  if (!sessionUser) return null;
  return {
    uid: sessionUser.id,
    email: sessionUser.email,
    displayName:
      sessionUser.user_metadata?.full_name ||
      sessionUser.user_metadata?.name ||
      sessionUser.email?.split('@')[0] ||
      'Atleta FitFLOW',
    photoURL: sessionUser.user_metadata?.avatar_url || null
  };
}

export function subscribeToAuthChanges(callback) {
  supabase.auth.getSession().then(({ data }) => {
    callback(mapSupabaseUser(data?.session?.user || null));
  });

  const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
    callback(mapSupabaseUser(session?.user || null));
  });

  return () => {
    listener?.subscription?.unsubscribe();
  };
}

export async function loginWithGoogle() {
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo: window.location.origin
    }
  });
  if (error) throw error;
  return data;
}

export async function loginWithApple() {
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: 'apple',
    options: {
      redirectTo: window.location.origin
    }
  });
  if (error) throw error;
  return data;
}

export async function loginWithEmail(email, password) {
  const { data, error } = await supabase.auth.signInWithPassword({
    email,
    password
  });
  if (error) throw error;
  return mapSupabaseUser(data.user);
}

export async function registerWithEmail(email, password, name = '') {
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: {
      data: {
        full_name: name || email.split('@')[0]
      }
    }
  });
  if (error) throw error;
  return mapSupabaseUser(data.user);
}

export async function logoutUser() {
  const { error } = await supabase.auth.signOut();
  if (error) throw error;
}
