const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const { spawn, execFileSync } = require('node:child_process');
const { createServer } = require('node:http');
const { setTimeout: delay } = require('node:timers/promises');

const tag = randomBytes(5).toString('hex');
const container = `segem-region2-test-${tag}`;
const password = randomBytes(24).toString('hex');
const ssoToken = randomBytes(32).toString('base64url');
const base = 'http://127.0.0.1:38993/salud-dashboard';
const docker = (args, input) => execFileSync('docker', args, { input, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).trim();

const fixtures = `
CREATE TABLE efectores_sisa(codigo_sisa text, cuie text, nombre text, localidad text, departamento text, codigo_indec_departamento text);
INSERT INTO efectores_sisa VALUES ('111', 'W1', 'Centro regional', 'Saladas', 'SALADAS', '126'), ('222', 'W2', 'Centro provincial', 'Capital', 'CAPITAL', '21');
CREATE TABLE pacientes_gold(
 id int PRIMARY KEY, dni text, nombre text, apellido text, telefono text, fecha_probable_parto date,
 fecha_ultimo_control date, fecha_nacimiento date, riesgo text, embarazo_en_curso bool,
 en_red_perinatal_msp bool, sisa_centro_salud text, sisa_centro_derivado text, cuie_seguimiento text,
 derivacion_maternidad_id int, ultimo_contacto_at timestamp, ingestion_at timestamp, cobertura_salud text,
 calle_domicilio text, nro_puerta_domicilio text, localidad_domicilio text, departamento_domicilio text,
 fuente_principal text, eg_actual int, nombre_centro_derivado text, observaciones_riesgo text, nombre_establecimiento text,
 fecha_derivacion date, motivo_diagnostico_derivacion text, medico_deriva text, medico_recibe text, proxima_cita date,
 edad_actual int, controles_1er_trim int, cantidad_controles int
);
INSERT INTO pacientes_gold(id, dni, nombre, apellido, fecha_probable_parto, fecha_nacimiento, riesgo, embarazo_en_curso, en_red_perinatal_msp, sisa_centro_salud, sisa_centro_derivado, cuie_seguimiento)
VALUES (1,'12345671','Dentro','Prueba',CURRENT_DATE+15,CURRENT_DATE-10000,'moderado',true,true,'111',null,'W1'),
       (2,'12345672','Fuera','Prueba',CURRENT_DATE+15,CURRENT_DATE-10000,'moderado',true,true,'222','111','W1'),
       (3,'12345673','Sin efector','Prueba',CURRENT_DATE+15,CURRENT_DATE-10000,'moderado',true,true,null,null,null);
CREATE TABLE seguimientos(id serial PRIMARY KEY, paciente_id int, fecha_contacto timestamp, contacto_logrado bool,
 medio_contacto text, persona_contactada text, telefono_contactado text, observaciones text, proxima_cita date,
 personal_salud text, usuario_central text, created_at timestamp, updated_at timestamp);
INSERT INTO seguimientos(paciente_id, fecha_contacto) VALUES (1, now()), (2, now());
CREATE TABLE logs_actividad_dashboard(usuario_id int, usuario_name text, usuario_role text, establecimiento_name text,
 codigo_sisa text, modulo text, accion text, detalles text, paciente_dni text, contacto_exitoso bool,
 fecha_turno_asignado date, ip_address text);
`;

async function run() {
  let app;
  let databaseStarted = false;
  const identity = createServer((req, res) => {
    if (req.headers.cookie !== `imi_sso=${ssoToken}`) return res.writeHead(401).end();
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ usuario: 'coordinacion.prueba', tableros: [{ codigo: 'salud', rango: 'coordinador-region-2' }] }));
  });
  try {
    docker(['run', '--rm', '-d', '--name', container, '-p', '127.0.0.1::5432', '-e', `POSTGRES_PASSWORD=${password}`, '-e', 'POSTGRES_DB=salud_sso_test', 'postgres:16']);
    databaseStarted = true;
    const db = ['exec', '-i', '-u', 'postgres', container, 'psql', '-X', '-v', 'ON_ERROR_STOP=1', '-d', 'salud_sso_test'];
    for (let attempt = 0; ; attempt++) {
      try { docker([...db, '-c', 'SELECT 1']); break; }
      catch (error) { if (attempt === 39) throw error; await delay(250); }
    }
    docker(db, fixtures);
    await new Promise(resolve => identity.listen(0, '127.0.0.1', resolve));
    app = spawn(process.execPath, [require.resolve('next/dist/bin/next'), 'start', '-p', '38993', '-H', '127.0.0.1'], {
      stdio: 'inherit',
      env: { ...process.env, DB_HOST: '127.0.0.1', DB_PORT: docker(['port', container, '5432/tcp']).split(':').at(-1),
        DB_USER: 'postgres', DB_PASSWORD: password, DB_NAME: 'salud_sso_test', IMI_SSO_TEST_MODE: 'si',
        IMI_SSO_BASE_URL: `http://127.0.0.1:${identity.address().port}`, NEXTAUTH_SECRET: randomBytes(32).toString('hex'),
        NEXTAUTH_URL: `${base}/api/auth` },
    });
    let csrf;
    for (let attempt = 0; ; attempt++) {
      try { csrf = await fetch(`${base}/api/auth/csrf`); break; }
      catch (error) { if (attempt === 39) throw error; await delay(250); }
    }
    const cookiePairs = res => res.headers.getSetCookie().map(cookie => cookie.split(';')[0]);
    const initial = `imi_sso=${ssoToken}; ${cookiePairs(csrf).join('; ')}`;
    const signIn = await fetch(`${base}/api/auth/callback/imi-central`, { method: 'POST', redirect: 'manual',
      headers: { cookie: initial, 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ csrfToken: (await csrf.json()).csrfToken, callbackUrl: base, json: 'true' }) });
    const session = cookiePairs(signIn).find(cookie => cookie.includes('session-token='));
    assert.ok(session, 'Se debe emitir una sesión de Salud');
    const cookie = `imi_sso=${ssoToken}; ${session}`;
    const request = (path, body) => fetch(`${base}/api${path}`, {
      ...(body && { method: 'POST', body: JSON.stringify(body) }), headers: { cookie, 'content-type': 'application/json' },
    });
    assert.equal((await (await request('/auth/session')).json()).user.role, 'Coordinador Región 2');
    for (const path of ['/pacientes', '/pacientes?dni=1234567', '/pacientes?dni=12345671&exact=true']) {
      const response = await request(path);
      assert.equal(response.status, 200, path);
      assert.deepEqual((await response.json()).data.map(row => row.dni), ['12345671'], path);
    }
    assert.deepEqual((await (await request('/pacientes?dni=12345672&exact=true')).json()).data, []);
    assert.deepEqual(await (await request('/pacientes/sugerencias?q=12345672')).json(), []);
    assert.equal((await (await request('/pacientes/sugerencias?q=12345671')).json()).length, 1);
    assert.deepEqual((await (await request('/filtros')).json()).map(center => center.value), ['Todos', '111']);
    assert.deepEqual(await (await request('/seguimientos?dni=12345672')).json(), []);
    assert.equal((await (await request('/seguimientos?dni=12345671')).json()).length, 1);
    const contact = { contacto_logrado: false, medio_contacto: 'llamada', persona_contactada: 'paciente', telefono_contactado: '', observaciones: '' };
    assert.equal((await request('/seguimientos', { ...contact, paciente_dni: '12345672' })).status, 404);
    assert.equal((await request('/seguimientos', { ...contact, paciente_dni: '12345671' })).status, 200);
    assert.equal(docker([...db, '-Atc', 'SELECT count(*) FROM seguimientos WHERE paciente_id=2']), '1');
    const stats = await request('/stats');
    assert.equal(stats.status, 200);
    const summary = await stats.json();
    assert.equal(summary.general.total, 1);
    assert.deepEqual(summary.resumenCaps, []);
    assert.equal((await (await request('/stats?establecimiento=W2')).json()).general.total, 0);
    for (const path of ['/stats-v2', '/auditoria', '/auditoria/red-perinatal', '/primeros-latidos']) {
      assert.equal((await request(path)).status, 403, path);
    }
    console.log('OK: Región 2 en listado, búsquedas, filtros, estadísticas, historial y contactos. Módulos provinciales bloqueados.');
  } finally {
    if (app && app.exitCode === null) { app.kill(); await new Promise(resolve => app.once('exit', resolve)); }
    identity.close();
    if (databaseStarted) docker(['rm', '-f', container]);
  }
}

run().catch(error => { console.error(error.message); process.exitCode = 1; });
