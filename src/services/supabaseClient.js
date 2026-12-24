import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = 'https://oivepefuwwtknzvqxgnj.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_hrSuDpt3Eeus09444JvSvQ_5IL9E9Hz';

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
