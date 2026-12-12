import { createClient } from '@supabase/supabase-js';

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const supabaseKey =
  process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

if (!supabaseUrl || !supabaseKey) {
  console.error('❌ Defina NEXT_PUBLIC_SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY (ou NEXT_PUBLIC_SUPABASE_ANON_KEY).');
  process.exit(1);
}

const supabase = createClient(supabaseUrl, supabaseKey);

async function keepAlive() {
  console.log(`📡 Enviando ping de keep-alive para o Supabase em ${supabaseUrl}...`);
  try {
    const { data, error } = await supabase.from('sessions').select('id').limit(1);
    if (error) {
      console.error('❌ Erro no ping do Supabase:', error.message);
      process.exit(1);
    }
    console.log('✅ Supabase ativo e respondendo com sucesso! Registrado atividade no banco.');
  } catch (e: any) {
    console.error('❌ Exceção ao conectar ao Supabase:', e.message || e);
    process.exit(1);
  }
}

keepAlive();
