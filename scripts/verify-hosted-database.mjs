import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { readdir, readFile } from 'node:fs/promises'
import { setTimeout as delay } from 'node:timers/promises'

const container = `skill-layer-db-${randomUUID()}`
const owner = '10000000-0000-4000-8000-000000000003'

function command(args, input) {
  const child = spawn('docker', args, { stdio: ['pipe', 'pipe', 'pipe'] })
  let stdout = ''
  let stderr = ''
  child.stdout.on('data', (chunk) => {
    stdout += chunk
  })
  child.stderr.on('data', (chunk) => {
    stderr += chunk
  })
  const done = new Promise((resolve, reject) => {
    child.on('error', reject)
    child.on('close', (code) => resolve({ code, stdout, stderr }))
  })
  if (input !== undefined) child.stdin.end(input)
  return { child, done, output: () => stdout }
}

async function run(args, input = '') {
  const result = await command(args, input).done
  assert.equal(result.code, 0, result.stderr || result.stdout)
  return result.stdout.trim()
}

const psql = (user = 'postgres') => [
  'exec',
  '-i',
  container,
  'psql',
  '-X',
  '-qAt',
  '-v',
  'ON_ERROR_STOP=1',
  '-v',
  'VERBOSITY=verbose',
  '-U',
  user,
  '-d',
  'skill_layer_test',
]

async function until(check, label) {
  const deadline = Date.now() + 10000
  while (Date.now() < deadline) {
    if (await check()) return
    await delay(50)
  }
  throw new Error(`Timed out waiting for ${label}`)
}

try {
  await run([
    'run',
    '--detach',
    '--rm',
    '--name',
    container,
    '--network',
    'none',
    '--tmpfs',
    '/var/lib/postgresql/data',
    '-e',
    'POSTGRES_USER=bootstrap',
    '-e',
    'POSTGRES_DB=skill_layer_test',
    '-e',
    'POSTGRES_HOST_AUTH_METHOD=trust',
    'postgres:17-alpine',
  ])
  await until(async () => {
    const result = await command(
      ['exec', container, 'pg_isready', '-h', '127.0.0.1', '-U', 'bootstrap'],
      '',
    ).done
    return result.code === 0
  }, 'PostgreSQL startup')
  await run(
    psql('bootstrap'),
    `
    create role postgres login createrole createdb;
    alter database skill_layer_test owner to postgres;
    create role anon nologin;
    create role authenticated nologin;
    create role service_role nologin bypassrls;
    grant anon, authenticated to postgres with inherit false, set true;
    create schema auth authorization bootstrap;
    create table auth.users (id uuid primary key, aud text, role text, email text, created_at timestamptz, updated_at timestamptz);
    grant all on auth.users to postgres;
    create function auth.uid() returns uuid language sql stable as $$select coalesce(nullif(current_setting('request.jwt.claim.sub', true), ''), nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')::uuid$$;
    grant usage on schema auth to postgres, anon, authenticated;
  `,
  )
  const migrations = new URL('../supabase/migrations/', import.meta.url)
  for (const name of (await readdir(migrations))
    .filter((name) => name.endsWith('.sql'))
    .sort()) {
    await run(
      [...psql(), '--single-transaction'],
      await readFile(new URL(name, migrations), 'utf8'),
    )
  }
  await run(
    psql(),
    await readFile(
      new URL('../supabase/tests/hosted_library.sql', import.meta.url),
      'utf8',
    ),
  )
  console.log(
    'Migration, document validation, permissions, and account isolation passed.',
  )

  await run(psql(), `insert into auth.users(id) values ('${owner}');`)
  for (const revision of [0, 1]) {
    const document = {
      version: 1,
      revision,
      skills: [],
      collections: [{ id: 'winner', name: `Writer A ${revision}` }],
    }
    const other = {
      ...document,
      collections: [{ id: 'loser', name: `Writer B ${revision}` }],
    }
    const claims =
      revision === 0
        ? `select set_config('request.jwt.claim.sub', '${owner}', true);`
        : `select set_config('request.jwt.claims', '{"sub":"${owner}","role":"authenticated"}', true);`
    const begin = `begin; set local role authenticated; ${claims}`
    const save = (value) =>
      `select public.save_library('${owner}', ${revision}, '${JSON.stringify(value)}'::jsonb, false);`
    const first = command(psql())
    first.child.stdin.write(
      `${begin}\n${save(document)}\n\\echo writer_locked\n`,
    )
    await until(
      () => first.output().includes('writer_locked'),
      'the first writer to hold the transaction open',
    )
    const second = command(
      psql(),
      `set application_name = 'skill-layer-competing-writer'; ${begin} ${save(other)} commit;`,
    )
    await until(
      async () =>
        (await run(
          psql('bootstrap'),
          "select count(*) from pg_stat_activity where application_name = 'skill-layer-competing-writer' and wait_event_type = 'Lock';",
        )) === '1',
      'the competing write to block on the database lock',
    )
    first.child.stdin.end('commit;\n')
    const [winner, loser] = await Promise.all([first.done, second.done])
    assert.equal(winner.code, 0, winner.stderr)
    assert.notEqual(loser.code, 0, 'The competing save must fail.')
    assert.match(loser.stderr, /P0001: Library changed in another session/)
    const saved = JSON.parse(
      await run(
        psql(),
        `select document from public.libraries where owner_id = '${owner}';`,
      ),
    )
    assert.deepEqual(saved, { ...document, revision: revision + 1 })
    console.log(
      `Concurrent ${revision === 0 ? 'first' : 'existing-library'} saves passed with one winner and one conflict.`,
    )
  }
} finally {
  await run(['rm', '--force', container])
}
