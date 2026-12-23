import { NextResponse } from "next/server";
import { query } from "@/lib/db";
import { requireHealthSession } from "@/lib/healthAuth";

export const dynamic = "force-dynamic";

const ROLES_VALIDOS = [
  "SuperAdmin",
  "Administrador",
  "Coordinador",
  "Centro de Salud",
  "Maternidad",
  "Primeros Latidos",
  "Lectura",
];

async function requireSuperAdmin() {
  const auth = await requireHealthSession();
  if (!auth.ok) return { ok: false as const, response: auth.response };

  const role = auth.session.user?.role;
  if (role !== "SuperAdmin") {
    return {
      ok: false as const,
      response: NextResponse.json(
        { error: "No autorizado: se requiere rol SuperAdmin" },
        { status: 403 }
      ),
    };
  }
  return { ok: true as const, session: auth.session };
}

export async function GET() {
  const auth = await requireSuperAdmin();
  if (!auth.ok) return auth.response;

  try {
    const [usuariosRes, efectoresRes, maternidadesRes] = await Promise.all([
      query(`
        SELECT
          u.id,
          u.username,
          u.role,
          u.sisa_code,
          u.cuie_code,
          u.maternidad_id,
          u.created_at,
          COALESCE(u.activo, true) AS activo,
          e.nombre AS efector_nombre,
          e.departamento AS efector_depto,
          e.localidad AS efector_localidad,
          m.nombre AS maternidad_nombre
        FROM public.usuarios u
        LEFT JOIN public.efectores_sisa e ON TRIM(e.codigo_sisa) = TRIM(u.sisa_code)
        LEFT JOIN public.maternidades m ON m.id = u.maternidad_id
        ORDER BY COALESCE(u.activo, true) DESC, u.created_at DESC, u.username ASC;
      `),
      query(`
        SELECT DISTINCT ON (TRIM(codigo_sisa))
          TRIM(codigo_sisa) AS codigo_sisa,
          TRIM(COALESCE(cuie, '')) AS cuie,
          TRIM(nombre) AS nombre,
          UPPER(TRIM(COALESCE(departamento, ''))) AS departamento,
          UPPER(TRIM(COALESCE(NULLIF(TRIM(ciudad), ''), localidad, ''))) AS localidad
        FROM public.efectores_sisa
        WHERE NULLIF(TRIM(codigo_sisa), '') IS NOT NULL
        ORDER BY TRIM(codigo_sisa), nombre ASC;
      `),
      query(`
        SELECT id, TRIM(nombre) AS nombre, COALESCE(TRIM(codigo_sisa), '') AS codigo_sisa, COALESCE(TRIM(cuie), '') AS cuie
        FROM public.maternidades
        ORDER BY nombre ASC;
      `),
    ]);

    return NextResponse.json({
      usuarios: usuariosRes.rows,
      efectores: efectoresRes.rows,
      maternidades: maternidadesRes.rows,
      roles: ROLES_VALIDOS,
    });
  } catch (error) {
    console.error("Error en GET /api/admin/usuarios:", error);
    return NextResponse.json({ error: "Error consultando usuarios" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const auth = await requireSuperAdmin();
  if (!auth.ok) return auth.response;

  try {
    const body = await request.json();
    const username = String(body.username || "").trim().toLowerCase();
    const role = String(body.role || "").trim();
    const sisaCode = body.sisa_code ? String(body.sisa_code).trim() : null;
    const cuieCode = body.cuie_code ? String(body.cuie_code).trim() : null;
    const maternidadId = body.maternidad_id ? Number(body.maternidad_id) : null;

    if (!username || !ROLES_VALIDOS.includes(role)) {
      return NextResponse.json(
        { error: "Username y rol válido son obligatorios" },
        { status: 400 }
      );
    }

    const existe = await query(
      "SELECT id FROM public.usuarios WHERE LOWER(TRIM(username)) = $1 LIMIT 1",
      [username]
    );
    if (existe.rows.length > 0) {
      return NextResponse.json(
        { error: `El usuario "${username}" ya existe` },
        { status: 409 }
      );
    }

    // Por defecto mantiene el patrón 'central-auth-only' hasta que definan si guarda clave local
    const passwordHash = body.password_hash ? String(body.password_hash) : "central-auth-only";

    const insertRes = await query(
      `
        INSERT INTO public.usuarios (username, password_hash, role, sisa_code, maternidad_id, cuie_code, activo)
        VALUES ($1, $2, $3, $4, $5, $6, true)
        RETURNING id, username, role, sisa_code, cuie_code, maternidad_id, created_at, activo;
      `,
      [username, passwordHash, role, sisaCode, maternidadId, cuieCode]
    );

    return NextResponse.json({ usuario: insertRes.rows[0] }, { status: 201 });
  } catch (error) {
    console.error("Error en POST /api/admin/usuarios:", error);
    return NextResponse.json({ error: "Error creando usuario" }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  const auth = await requireSuperAdmin();
  if (!auth.ok) return auth.response;

  try {
    const body = await request.json();
    const id = Number(body.id);
    if (!Number.isFinite(id)) {
      return NextResponse.json({ error: "ID de usuario inválido" }, { status: 400 });
    }

    // Solo cambio de estado (baja lógica / reactivación)
    if (typeof body.activo === "boolean" && !body.role) {
      const res = await query(
        `
          UPDATE public.usuarios
          SET activo = $1
          WHERE id = $2
          RETURNING id, username, role, sisa_code, cuie_code, maternidad_id, created_at, activo;
        `,
        [body.activo, id]
      );
      if (res.rows.length === 0) {
        return NextResponse.json({ error: "Usuario no encontrado" }, { status: 404 });
      }
      return NextResponse.json({ usuario: res.rows[0] });
    }

    const role = String(body.role || "").trim();
    if (!ROLES_VALIDOS.includes(role)) {
      return NextResponse.json({ error: "Rol inválido" }, { status: 400 });
    }

    const sisaCode = body.sisa_code ? String(body.sisa_code).trim() : null;
    const cuieCode = body.cuie_code ? String(body.cuie_code).trim() : null;
    const maternidadId = body.maternidad_id ? Number(body.maternidad_id) : null;

    const updateRes = await query(
      `
        UPDATE public.usuarios
        SET role = $1,
            sisa_code = $2,
            cuie_code = $3,
            maternidad_id = $4
        WHERE id = $5
        RETURNING id, username, role, sisa_code, cuie_code, maternidad_id, created_at, activo;
      `,
      [role, sisaCode, cuieCode, maternidadId, id]
    );

    if (updateRes.rows.length === 0) {
      return NextResponse.json({ error: "Usuario no encontrado" }, { status: 404 });
    }

    return NextResponse.json({ usuario: updateRes.rows[0] });
  } catch (error) {
    console.error("Error en PATCH /api/admin/usuarios:", error);
    return NextResponse.json({ error: "Error actualizando usuario" }, { status: 500 });
  }
}