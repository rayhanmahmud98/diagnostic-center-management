import { parseArgs } from 'node:util';
import readline from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';
import bcrypt from 'bcryptjs';
import { pool, withTransaction } from './pool';
import { seedSystemDefaults } from './seed';
import { isMainModule } from '../utils/cliEntry';

async function main() {
  const { values } = parseArgs({
    options: {
      username: { type: 'string' },
      email: { type: 'string' },
      'full-name': { type: 'string' },
      password: { type: 'string' },
    },
    strict: false,
  });

  const rlState: { instance: readline.Interface | null } = { instance: null };
  const promptIfNeeded = async (question: string): Promise<string> => {
    if (!input.isTTY) {
      throw new Error(`Missing required value in non-interactive mode (${question.trim()}). Supply CLI flags or ADMIN_* environment variables.`);
    }
    if (!rlState.instance) {
      rlState.instance = readline.createInterface({ input, output });
    }
    return rlState.instance.question(question);
  };

  try {
    const cliUsername = typeof values.username === 'string' ? values.username : '';
    const cliEmail = typeof values.email === 'string' ? values.email : '';
    const cliFullName = typeof values['full-name'] === 'string' ? values['full-name'] : '';
    const cliPassword = typeof values.password === 'string' ? values.password : '';

    const username = (cliUsername || process.env.ADMIN_USERNAME || (await promptIfNeeded('Super Admin username: '))).trim();
    const email = (
      cliEmail ||
      process.env.ADMIN_EMAIL ||
      (cliUsername && cliPassword ? '' : input.isTTY ? await promptIfNeeded('Super Admin email (optional): ') : '')
    ).trim();
    const fullName = (cliFullName || process.env.ADMIN_FULL_NAME || (await promptIfNeeded('Full name: '))).trim();
    const password = cliPassword || process.env.ADMIN_PASSWORD || (await promptIfNeeded('Password (min 10 chars): '));

    if (!username || username.length < 3) {
      throw new Error('Username must be at least 3 characters.');
    }
    if (!fullName) {
      throw new Error('Full name is required.');
    }
    if (!password || password.length < 10) {
      throw new Error('Password must be at least 10 characters.');
    }

    const passwordHash = await bcrypt.hash(password, 12);

    await withTransaction(async (client) => {
      await seedSystemDefaults(client);

      const superRoleRes = await client.query<{ id: string }>(
        'SELECT id FROM roles WHERE code = $1',
        ['super_admin']
      );
      if (superRoleRes.rows.length === 0) {
        throw new Error('super_admin role missing after seeding.');
      }

      const existing = await client.query<{ id: string }>(
        'SELECT id FROM users WHERE username = $1',
        [username]
      );
      if (existing.rows.length > 0) {
        throw new Error(`User "${username}" already exists.`);
      }

      const userRes = await client.query<{ id: string }>(
        `INSERT INTO users (username, email, password_hash, is_active, must_change_password)
         VALUES ($1, $2, $3, TRUE, FALSE)
         RETURNING id`,
        [username, email || null, passwordHash]
      );
      const userId = userRes.rows[0].id;

      await client.query(
        'INSERT INTO user_roles (user_id, role_id) VALUES ($1, $2)',
        [userId, superRoleRes.rows[0].id]
      );

      const empCode = `EMP-${Date.now().toString().slice(-6)}`;
      await client.query(
        `INSERT INTO staff_profiles (user_id, employee_id, full_name, email, department, designation, employment_status)
         VALUES ($1, $2, $3, $4, 'Administration', 'System Administrator', 'active')`,
        [userId, empCode, fullName, email || null]
      );

      await client.query(
        `INSERT INTO audit_logs (actor_user_id, actor_username, action, entity_type, entity_id, metadata)
         VALUES ($1, $2, 'admin.created_cli', 'user', $4::text, $3::jsonb)`,
        [userId, username, JSON.stringify({ method: 'cli' }), userId]
      );
    });

    console.log(`Super Admin "${username}" created successfully.`);
  } finally {
    rlState.instance?.close();
    await pool.end();
  }
}

if (isMainModule(import.meta.url)) {
  main().catch((err) => {
    console.error('Failed to create Super Admin:', err.message);
    process.exit(1);
  });
}
