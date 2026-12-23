import { NextResponse } from "next/server";
import { query } from "@/lib/db";
import { PATIENT_MANAGEMENT_ROLES, requireHealthSession } from "@/lib/healthAuth";
import { REGION_2_ROLE } from '@/lib/patientScope';
import { dashboardScope } from "@/lib/dashboardScope";

/**
 * Maneja las peticiones GET para obtener la lista de pacientes con riesgo.
 * Si no se encuentran resultados con los filtros estrictos, aplica un fallback automático.
 */
export async function GET(request: Request) {
  const auth = await requireHealthSession(PATIENT_MANAGEMENT_ROLES);
  if (!auth.ok) return auth.response;
  const session = auth.session;
  if (session?.user?.role === 'Centro de Salud' && !session.user.sisa_code && !session.user.cuie_code) return NextResponse.json({ error: 'La cuenta no tiene centro asignado' }, { status: 403 });
  if (session?.user?.role === 'Maternidad' && !session.user.sisa_code && !session.user.cuie_code && !session.user.maternidad_id) return NextResponse.json({ error: 'La cuenta no tiene maternidad asignada' }, { status: 403 });

  const { searchParams } = new URL(request.url);
  const exact = searchParams.get("exact") === "true"; 
  const dni = searchParams.get("dni");
  const establecimiento = searchParams.get("establecimiento");
  const riesgo = searchParams.get("riesgo") || "Todas";
  
  const tipoGrupo = searchParams.get("tipoGrupo");
  const porVencer = searchParams.get("porVencer") === "true";
  const trimestre = searchParams.get("trimestre") || "Todos"; 

  
  const excluirDerivadas = searchParams.get("excluirDerivadas") === "true";
  const permitirFallback = searchParams.get("permitirFallback") !== "false";
  const cobertura = searchParams.get("cobertura") || "todas";

  try {
    const userRole = session.user?.role;
    const fppCumplida = searchParams.get("fppCumplida") === "true";

    const scope = dashboardScope(session.user, 0, true);
    const isRegional = userRole === REGION_2_ROLE;
    const hasScope = isRegional || userRole === 'Centro de Salud' || userRole === 'Maternidad';
    const securityClause = hasScope ? ` AND ${scope.sql}` : '';

    // 2. Obtener totales para las tarjetas del Dashboard
    let totalGlobal = 0;
    let fppCumplidaStats: { total30d: number; ultimaSemana: number; ultimoDia: number } | null = null;

    if (fppCumplida) {
      const statsParams: any[] = hasScope ? [...scope.params] : [];
      let estFilterSql = "";
      const botonesEspeciales = ["Todos", "Capital", "Interior", "CAPS", "SAPS", "undefined"];

      if (!hasScope && establecimiento && !botonesEspeciales.includes(establecimiento)) {
        statsParams.push(establecimiento);
        if (/^\d+$/.test(establecimiento.trim()) && establecimiento.trim().length >= 10) {
          estFilterSql = ` AND (p.sisa_centro_salud = $${statsParams.length} OR p.sisa_centro_derivado = $${statsParams.length})`;
        } else {
          estFilterSql = ` AND (
            p.sisa_centro_salud IN (SELECT codigo_sisa FROM efectores_sisa WHERE cuie = $${statsParams.length})
            OR p.sisa_centro_derivado IN (SELECT codigo_sisa FROM efectores_sisa WHERE cuie = $${statsParams.length})
            OR p.cuie_seguimiento = $${statsParams.length}
          )`;
        }
      }

      const fppStatsQuery = `
        SELECT
          COUNT(*)::int AS total_30d,
          COUNT(*) FILTER (WHERE p.fecha_probable_parto >= (CURRENT_DATE - INTERVAL '7 days'))::int AS ultima_semana,
          COUNT(*) FILTER (WHERE p.fecha_probable_parto >= (CURRENT_DATE - INTERVAL '1 day'))::int AS ultimo_dia
        FROM pacientes_gold p
        WHERE p.fecha_nacimiento IS NOT NULL
          AND p.fecha_probable_parto >= (CURRENT_DATE - INTERVAL '30 days')
          AND p.fecha_probable_parto < CURRENT_DATE
          AND p.en_red_perinatal_msp = true
          ${securityClause}
          ${estFilterSql}
      `;
      const fppStatsRes = await query(fppStatsQuery, statsParams);
      const row = fppStatsRes.rows[0] || {};
      totalGlobal = row.total_30d || 0;
      fppCumplidaStats = {
        total30d: row.total_30d || 0,
        ultimaSemana: row.ultima_semana || 0,
        ultimoDia: row.ultimo_dia || 0,
      };
    } else {
      const countQuery = `
        SELECT COUNT(*) 
        FROM pacientes_gold p
        WHERE fecha_probable_parto >= CURRENT_DATE 
          AND embarazo_en_curso = true
          AND p.en_red_perinatal_msp = true ${securityClause}
      `;
      const totalRes = await query(countQuery, hasScope ? scope.params : []);
      totalGlobal = parseInt(totalRes.rows[0].count, 10);
    }

    // Función auxiliar para armar la query y sus parámetros
    const ejecutarConsultaPacientes = async (aplicarRestriccionesGestión: boolean) => {
      const params: any[] = hasScope && (!dni || isRegional) ? [...scope.params] : [];
      const fppCondition = dni
        ? `AND p.fecha_probable_parto >= (CURRENT_DATE - INTERVAL '30 days')`
        : fppCumplida
          ? `AND p.fecha_probable_parto >= (CURRENT_DATE - INTERVAL '30 days') AND p.fecha_probable_parto < CURRENT_DATE`
          : `AND embarazo_en_curso = true AND p.fecha_probable_parto >= CURRENT_DATE`;

      let whereClause = `WHERE p.fecha_nacimiento IS NOT NULL
        ${fppCondition}
        AND p.en_red_perinatal_msp = true`;
      
      if (isRegional) whereClause += securityClause;
      if (dni) {
        if (exact) {
          params.push(dni.trim());
          whereClause += ` AND dni = $${params.length}`;
        } else {
          params.push(`${dni}%`);
          whereClause += ` AND dni LIKE $${params.length}`;
        }
      } else {
        // Si NO busca por DNI, aplicamos el scope estricto del centro de salud
        if (!isRegional) whereClause += securityClause;

        if (excluirDerivadas) {
          whereClause += ` AND (nombre_centro_derivado IS NULL OR nombre_centro_derivado = '')`;
        }

        if (cobertura === "sin_obra_social") {
          whereClause += ` AND (p.fuente_principal = 'sumar' OR (p.fuente_principal IN ('pof', 'v_embarazosdw') AND (p.cobertura_salud ILIKE '%plan nacer%' OR p.cobertura_salud ILIKE '%sumar%')))`;
        } else if (cobertura === "con_obra_social") {
          whereClause += ` AND (p.fuente_principal NOT IN ('sumar') AND p.fuente_principal IN ('pof', 'v_embarazosdw') AND p.cobertura_salud NOT ILIKE '%plan nacer%' AND p.cobertura_salud NOT ILIKE '%sumar%' AND p.cobertura_salud IS NOT NULL)`;
        }

        // --- APLICACIÓN CONDICIONAL DE FILTROS DE GESTIÓN (FALLBACK) ---
        if (aplicarRestriccionesGestión) {
          if (riesgo !== "Todas") {
            whereClause += ` AND LOWER(riesgo) IN ('si', 's', 'alto', 'moderado')`;
          }

          const controlesAtrasadosParam = searchParams.get("controlesAtrasados");
          
          if (!porVencer) {
            if (controlesAtrasadosParam === "true") {
              whereClause += ` AND (p.fecha_ultimo_control IS NULL OR (CURRENT_DATE - p.fecha_ultimo_control) > 40)`;
            } else if (controlesAtrasadosParam === "false") {
              whereClause += ` AND p.fecha_ultimo_control IS NOT NULL AND (CURRENT_DATE - p.fecha_ultimo_control) <= 40`;
            }
          }
        }

        // Filtro por semanas de edad gestacional (Trimestres)
        if (trimestre === "1") {
          whereClause += ` AND p.eg_actual < 14`;
        } else if (trimestre === "2") {
          whereClause += ` AND p.eg_actual >= 14 AND p.eg_actual < 28`;
        } else if (trimestre === "3") {
          whereClause += ` AND p.eg_actual >= 28`;
        } 

        // 🌟 FILTRO POR GRUPO (CAPS / SAPS) CIRCUNSCRIPTO A CAPITAL
        const grupoObjetivo = tipoGrupo || (establecimiento === "CAPS" || establecimiento === "SAPS" ? establecimiento : null);

        if (grupoObjetivo === "CAPS") {
          whereClause += ` AND (
            p.sisa_centro_salud IN (
              SELECT codigo_sisa FROM public.efectores_sisa 
              WHERE (coordinador ILIKE '%caps%' OR LOWER(nombre) LIKE '%caps%' OR LOWER(nombre) LIKE '%c.a.p.s.%')
                AND LOWER(TRIM(COALESCE(departamento, 'CAPITAL'))) = 'capital'
            )
            OR (
              (LOWER(p.nombre_establecimiento) LIKE '%caps%' OR LOWER(p.nombre_establecimiento) LIKE '%c.a.p.s.%')
              AND UPPER(TRIM(p.departamento_domicilio)) = 'CAPITAL'
            )
          )`;
        } else if (grupoObjetivo === "SAPS") {
          whereClause += ` AND (
            p.sisa_centro_salud IN (
              SELECT codigo_sisa FROM public.efectores_sisa 
              WHERE (coordinador ILIKE '%saps%' OR LOWER(nombre) LIKE '%saps%' OR LOWER(nombre) LIKE '%s.a.p.s.%')
                AND LOWER(TRIM(COALESCE(departamento, 'CAPITAL'))) = 'capital'
            )
            OR (
              (LOWER(p.nombre_establecimiento) LIKE '%saps%' OR LOWER(p.nombre_establecimiento) LIKE '%s.a.p.s.%')
              AND UPPER(TRIM(p.departamento_domicilio)) = 'CAPITAL'
            )
          )`;
        }

        // 🌟 FILTRO PARA "POR VENCER SIN TURNO"
        if (porVencer) {
          whereClause += ` 
            AND p.fecha_ultimo_control IS NOT NULL 
            AND (CURRENT_DATE - p.fecha_ultimo_control) BETWEEN 31 AND 40
            AND (p.proxima_cita IS NULL OR p.proxima_cita < CURRENT_DATE)
            AND NOT EXISTS (
              SELECT 1 FROM public.seguimientos sec 
              WHERE sec.paciente_id = p.id 
                AND sec.proxima_cita >= CURRENT_DATE
            )
          `;
        }

        // 🌟 3. Filtro por establecimiento individual
        const botonesEspeciales = ["Todos", "Capital", "Interior", "CAPS", "SAPS", "undefined"];
        if (establecimiento && !botonesEspeciales.includes(establecimiento)) {
          params.push(establecimiento);
          if (/^\d+$/.test(establecimiento.trim()) && establecimiento.trim().length >= 10) {
            whereClause += ` AND (p.sisa_centro_salud = $${params.length} OR p.sisa_centro_derivado = $${params.length})`;
          } else {
            whereClause += ` AND (
              p.sisa_centro_salud IN (SELECT codigo_sisa FROM efectores_sisa WHERE cuie = $${params.length}) 
              OR p.sisa_centro_derivado IN (SELECT codigo_sisa FROM efectores_sisa WHERE cuie = $${params.length}) 
              OR p.cuie_seguimiento = $${params.length}
            )`;
          }
        }
      }

      const sql = `
        SELECT DISTINCT ON (p.id)
          p.id, p.dni, p.nombre, p.apellido, p.telefono, p.fecha_probable_parto, p.fecha_ultimo_control, p.riesgo,
          p.cobertura_salud,
          s.nombre as nombre_establecimiento_oficial,
          (CURRENT_DATE - p.fecha_ultimo_control) as dias_atraso,
          (SELECT MAX(sec.fecha_contacto) 
             FROM seguimientos sec 
             WHERE sec.paciente_id = p.id 
               AND sec.contacto_logrado = true) as fecha_ultimo_contacto,
          (SELECT MIN(sec.proxima_cita)
             FROM seguimientos sec
             WHERE sec.paciente_id = p.id 
               AND sec.proxima_cita >= CURRENT_DATE) as fecha_proximo_turno,
          p.calle_domicilio, p.nro_puerta_domicilio, p.localidad_domicilio, p.fuente_principal, p.eg_actual,
          p.nombre_centro_derivado,
          p.derivacion_maternidad_id,
          p.cuie_seguimiento,
          p.observaciones_riesgo,
          p.nombre_establecimiento,
          p.fecha_derivacion,
          p.motivo_diagnostico_derivacion,
          p.medico_deriva,
          p.medico_recibe
        FROM pacientes_gold p
        LEFT JOIN efectores_sisa s ON (p.sisa_centro_salud = s.codigo_sisa OR p.cuie_seguimiento = s.cuie)
        ${whereClause}
        ORDER BY p.id, (CURRENT_DATE - p.fecha_ultimo_control) DESC NULLS FIRST
      `;

      return await query(sql, params);
    };

    let result = await ejecutarConsultaPacientes(true);
    let fallbackActivo = false;

    if (result.rows.length === 0 && !dni && permitirFallback) {
      result = await ejecutarConsultaPacientes(false);
      fallbackActivo = true;
    }

    const pacientes = result.rows.map(p => {
      let dom = "";
      if (p.calle_domicilio) {
        dom = `${p.calle_domicilio} ${p.nro_puerta_domicilio || ''}`.trim();
      }

      const hoy = new Date();
      hoy.setHours(0, 0, 0, 0);
      
      const ultContacto = p.fecha_ultimo_contacto ? new Date(p.fecha_ultimo_contacto) : null;
      if (ultContacto) {
        ultContacto.setHours(0, 0, 0, 0);
      }

      const diasSContacto = ultContacto
        ? Math.floor((hoy.getTime() - ultContacto.getTime()) / (1000 * 60 * 60 * 24))
        : 999;
      
      const proxTurno = p.fecha_proximo_turno ? new Date(p.fecha_proximo_turno) : null;
      if (proxTurno) proxTurno.setHours(0, 0, 0, 0);
      
      const diasParaTurno = proxTurno
        ? Math.floor((proxTurno.getTime() - hoy.getTime()) / (1000 * 60 * 60 * 24))
        : 999;

      const fppDate = p.fecha_probable_parto ? new Date(p.fecha_probable_parto) : null;
      if (fppDate) fppDate.setHours(0, 0, 0, 0);

      const diasFppCumplida = fppDate
        ? Math.max(0, Math.floor((hoy.getTime() - fppDate.getTime()) / (1000 * 60 * 60 * 24)))
        : 0;

      return {
        id: p.id,
        dni: p.dni,
        nombre: `${p.apellido}, ${p.nombre}`,
        telefono: p.telefono || "-",
        fpp: p.fecha_probable_parto,
        dias_fpp_cumplida: diasFppCumplida,
        domicilio: dom || "No registrado",
        localidad: p.localidad_domicilio || "No especificada",
        ult_control: p.fecha_ultimo_control,
        establecimiento: p.nombre_establecimiento_oficial || "No asignado",
        cuie_seguimiento: p.cuie_seguimiento,
        nombre_centro_derivado: p.nombre_centro_derivado,
        derivacion_maternidad_id: p.derivacion_maternidad_id,
        dias: p.dias_atraso !== null ? p.dias_atraso : 999,
        fecha_ultimo_contacto: p.fecha_ultimo_contacto,
        dias_sin_contacto: diasSContacto,
        fecha_proximo_turno: p.fecha_proximo_turno,
        dias_para_turno: diasParaTurno,
        fuente_principal: p.fuente_principal === 'sumar' 
          ? 'SUMAR' 
          : (p.fuente_principal === 'v_embarazosdw' ? 'POF' : p.fuente_principal || 'S/D'),
        eg_actual: p.eg_actual ?? null,
        observaciones_riesgo: p.observaciones_riesgo || "-",
        nombre_establecimiento: p.nombre_establecimiento || "-",
        fecha_derivacion: p.fecha_derivacion ? new Date(p.fecha_derivacion).toLocaleDateString('es-AR') : "-",
        motivo_diagnostico_derivacion: p.motivo_diagnostico_derivacion || "-",
        medico_deriva: p.medico_deriva || "-",
        medico_recibe: p.medico_recibe || "-",
        cobertura: (p.fuente_principal === 'sumar' || (p.fuente_principal && ['pof', 'v_embarazosdw'].includes(p.fuente_principal) && p.cobertura_salud && (p.cobertura_salud.toLowerCase().includes('plan nacer') || p.cobertura_salud.toLowerCase().includes('sumar'))))
          ? 'Pública Exclusiva'
          : (p.cobertura_salud || 'S/D')
      };
    });

    const fechaRes = isRegional
      ? await query(`SELECT MAX(p.ingestion_at) as ultima_actualizacion FROM pacientes_gold p WHERE ${scope.sql}`, scope.params)
      : await query("SELECT MAX(ingestion_at) as ultima_actualizacion FROM pacientes_gold");
    
    return NextResponse.json({
      data: pacientes,
      totalGlobal,
      fppCumplidaStats,
      fallbackActivo,
      ultimaActualizacion: fechaRes.rows[0].ultima_actualizacion ?? null
    });

  } catch (error) {
    console.error("Error en API Pacientes:", error);
    return NextResponse.json({ error: "Error en la base de datos" }, { status: 500 });
  }
}
