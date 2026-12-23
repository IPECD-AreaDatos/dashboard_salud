export const REGION_2_RANK = 'coordinador-region-2';
export const REGION_2_ROLE = 'Coordinador Región 2';

export function region2PatientScope(role: string | null | undefined, offset = 0) {
  if (role !== REGION_2_ROLE) return { sql: 'TRUE', params: [] };

  // Departamentos de Región Sanitaria II en el catálogo provincial de efectores.
  return {
    sql: `EXISTS (
      SELECT 1 FROM public.efectores_sisa region_efector
      WHERE region_efector.codigo_sisa = p.sisa_centro_salud
        AND p.sisa_centro_salud <> ''
        AND region_efector.codigo_indec_departamento::text = ANY($${offset + 1}::text[])
    )`,
    params: [['7', '28', '98', '126', '161']],
  };
}

/** Genera restricciones para la cuenta de salud; los valores nunca se interpolan. */
export function patientScope(user: { role?: string | null; sisa_code?: string | null; cuie_code?: string | null; maternidad_id?: string | number | null } | undefined, offset = 1) {
  if (!user) return { sql: 'FALSE', params: [] as unknown[] };
  const role=user.role;
  if (role === REGION_2_ROLE) return region2PatientScope(role, offset);
  if (role !== 'Centro de Salud' && role !== 'Maternidad') return { sql: 'TRUE', params: [] as unknown[] };
  const params: unknown[]=[]; const parts: string[]=[];
  if (user.sisa_code) { params.push(user.sisa_code); const n=params.length+offset; parts.push(`(p.sisa_centro_salud = $${n} OR p.sisa_centro_derivado = $${n})`); }
  else if (user.cuie_code) { params.push(user.cuie_code); const n=params.length+offset; parts.push(`(p.sisa_centro_salud = $${n} OR p.sisa_centro_salud IN (SELECT codigo_sisa FROM efectores_sisa WHERE cuie = $${n}) OR p.cuie_seguimiento = $${n})`); }
  if (role === 'Maternidad' && user.maternidad_id) { params.push(user.maternidad_id); parts.push(`p.derivacion_maternidad_id = $${params.length+offset}`); }
  return { sql: parts.length ? `(${parts.join(' OR ')})` : 'FALSE', params };
}
