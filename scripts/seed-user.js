require('dotenv/config');
const bcrypt = require('bcrypt');
const { createClient } = require('@supabase/supabase-js');

const supabaseUrl = process.env.SUPABASE_URL;
const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!supabaseUrl || !supabaseKey) {
  console.error('Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in .env');
  process.exit(1);
}

const supabase = createClient(supabaseUrl, supabaseKey);

async function seedUser() {
  const email = 'sathishideal11@gmail.com';
  const passwordHash = await bcrypt.hash('Sathish@123', 10);

  const { data: existing, error: lookupError } = await supabase
    .from('users')
    .select('id, email')
    .eq('email', email)
    .maybeSingle();

  if (lookupError) {
    console.error('Failed to query users table:', lookupError.message);
    process.exit(1);
  }

  if (existing) {
    const { error: updateError } = await supabase
      .from('users')
      .update({
        passwordHash,
        isActive: true,
        failedLoginAttempts: 0,
        lockedUntil: null,
        updatedAt: new Date().toISOString()
      })
      .eq('id', existing.id);

    if (updateError) {
      console.error('Failed to update user:', updateError.message);
      process.exit(1);
    }
    console.log('Updated existing user:', email);
  } else {
    const { error: insertError } = await supabase
      .from('users')
      .insert([{
        email,
        passwordHash,
        firstName: 'Sathishkumar',
        lastName: 'A',
        role: 'ADMIN',
        isActive: true,
        organizationId: 'default_org',
        failedLoginAttempts: 0,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      }]);

    if (insertError) {
      console.error('Failed to insert user:', insertError.message);
      process.exit(1);
    }
    console.log('Seeded user in Supabase:', email);
  }
}

seedUser();
