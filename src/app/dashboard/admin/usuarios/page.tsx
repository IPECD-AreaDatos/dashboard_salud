"use client";

import React, { useState, useEffect, useMemo } from "react";
import { useSession } from "next-auth/react";
import { useRouter } from "next/navigation";
import Navbar from "@/components/Navbar";
import { UserPlus, Loader2 } from "lucide-react";
import styles from "./Usuarios.module.css";

type Usuario = {
  id: number;
  username: string;
  role: string;
  sisa_code: string | null;
  cuie_code: string | null;
  maternidad_id: number | null;
  created_at: string | null;
  activo: boolean;
  efector_nombre: string | null;
  efector_depto: string | null;
  efector_localidad: string | null;
  maternidad_nombre: string | null;
};

type Efector = {
  codigo_sisa: string;
  cuie: string;
  nombre: string;
  departamento: string;
  localidad: string;
};

type Maternidad = {
  id: number;
  nombre: string;
  codigo_sisa: string;
  cuie: string;
};

export default function AdminUsuariosPage() {
  const { data: session, status } = useSession();
  const router = useRouter();
  const isSuperAdmin = session?.user?.role === "SuperAdmin";

  useEffect(() => {
    if (status === "authenticated" && !isSuperAdmin) {
      const basePath = window.location.pathname.startsWith("/salud-dashboard") ? "/salud-dashboard" : "";
      router.replace(`${basePath}/dashboard`);
    }
  }, [status, isSuperAdmin, router]);

  const [usuarios, setUsuarios] = useState<Usuario[]>([]);
  const [efectores, setEfectores] = useState<Efector[]>([]);
  const [maternidades, setMaternidades] = useState<Maternidad[]>([]);
  const [roles, setRoles] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);

  const [busqueda, setBusqueda] = useState("");
  const [filtroRol, setFiltroRol] = useState("TODOS");
  const [filtroEstado, setFiltroEstado] = useState("ACTIVOS");

  // Estado del Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editando, setEditando] = useState<Usuario | null>(null);
  const [formUsername, setFormUsername] = useState("");
  const [formRole, setFormRole] = useState("Centro de Salud");
  const [formSisa, setFormSisa] = useState("");
  const [formCuie, setFormCuie] = useState("");
  const [formMaternidadId, setFormMaternidadId] = useState("");
  const [formError, setFormError] = useState("");
  const [saving, setSaving] = useState(false);

  const getBasePath = () =>
    typeof window !== "undefined" && window.location.pathname.startsWith("/salud-dashboard")
      ? "/salud-dashboard"
      : "";

  const cargarDatos = async () => {
    setLoading(true);
    try {
      const res = await fetch(`${getBasePath()}/api/admin/usuarios`);
      if (res.ok) {
        const json = await res.json();
        setUsuarios(json.usuarios || []);
        setEfectores(json.efectores || []);
        setMaternidades(json.maternidades || []);
        setRoles(json.roles || []);
      }
    } catch (err) {
      console.error("Error cargando usuarios:", err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (status === "authenticated" && isSuperAdmin) {
      cargarDatos();
    }
  }, [status, isSuperAdmin]);

  const usuariosFiltrados = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    return usuarios.filter((u) => {
      if (filtroEstado === "ACTIVOS" && !u.activo) return false;
      if (filtroEstado === "INACTIVOS" && u.activo) return false;
      if (filtroRol !== "TODOS" && u.role !== filtroRol) return false;
      if (q) {
        const hit =
          u.username.toLowerCase().includes(q) ||
          u.role.toLowerCase().includes(q) ||
          (u.sisa_code || "").toLowerCase().includes(q) ||
          (u.efector_nombre || "").toLowerCase().includes(q) ||
          (u.maternidad_nombre || "").toLowerCase().includes(q);
        if (!hit) return false;
      }
      return true;
    });
  }, [usuarios, busqueda, filtroRol, filtroEstado]);

  const abrirNuevo = () => {
    setEditando(null);
    setFormUsername("");
    setFormRole("Centro de Salud");
    setFormSisa("");
    setFormCuie("");
    setFormMaternidadId("");
    setFormError("");
    setModalOpen(true);
  };

  const abrirEditar = (u: Usuario) => {
    setEditando(u);
    setFormUsername(u.username);
    setFormRole(u.role);
    setFormSisa(u.sisa_code || "");
    setFormCuie(u.cuie_code || "");
    setFormMaternidadId(u.maternidad_id ? String(u.maternidad_id) : "");
    setFormError("");
    setModalOpen(true);
  };

  const handleSeleccionarEfector = (sisa: string) => {
    setFormSisa(sisa);
    const encontrado = efectores.find((e) => e.codigo_sisa === sisa);
    setFormCuie(encontrado?.cuie || "");
  };

  const handleSeleccionarMaternidad = (matId: string) => {
    setFormMaternidadId(matId);
    const mat = maternidades.find((m) => String(m.id) === matId);
    if (mat) {
      setFormSisa(mat.codigo_sisa || "");
      setFormCuie(mat.cuie || "");
    }
  };

  const handleGuardar = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError("");
    setSaving(true);

    try {
      const payload = {
        id: editando?.id,
        username: formUsername.trim().toLowerCase(),
        role: formRole,
        sisa_code: formRole === "Centro de Salud" || formRole === "Maternidad" ? formSisa || null : null,
        cuie_code: formRole === "Centro de Salud" || formRole === "Maternidad" ? formCuie || null : null,
        maternidad_id: formRole === "Maternidad" && formMaternidadId ? Number(formMaternidadId) : null,
      };

      const res = await fetch(`${getBasePath()}/api/admin/usuarios`, {
        method: editando ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const json = await res.json();
      if (!res.ok) {
        setFormError(json.error || "No se pudo guardar el usuario");
        return;
      }

      setModalOpen(false);
      await cargarDatos();
    } catch {
      setFormError("Error de red al guardar");
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActivo = async (u: Usuario) => {
    const accion = u.activo ? "dar de baja" : "reactivar";
    if (!window.confirm(`¿Querés ${accion} al usuario "${u.username}"?`)) return;

    try {
      const res = await fetch(`${getBasePath()}/api/admin/usuarios`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: u.id, activo: !u.activo }),
      });
      if (res.ok) {
        await cargarDatos();
      }
    } catch (err) {
      console.error("Error cambiando estado:", err);
    }
  };

  if (status === "loading" || !isSuperAdmin) return null;

  return (
    <div className={styles.container}>
      <Navbar />
      <main className={styles.contentWrapper}>
        <div className={styles.header}>
          <div>
            <h1 className={styles.title}>Gestión de Usuarios</h1>
            <p className={styles.subtitle}>
              Alta, edición y baja lógica de accesos para centros de salud, hospitales y coordinadores.
            </p>
          </div>
          <button type="button" onClick={abrirNuevo} className={styles.primaryBtn}>
            <UserPlus size={16} />
            Nuevo usuario
          </button>
        </div>

        <section className={styles.card}>
          <div className={styles.filtersBar}>
            <input
              type="text"
              placeholder="Buscar por usuario, rol, SISA o efector..."
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              className={styles.input}
            />
            <select
              value={filtroRol}
              onChange={(e) => setFiltroRol(e.target.value)}
              className={styles.select}
            >
              <option value="TODOS">Todos los roles</option>
              {roles.map((r) => (
                <option key={r} value={r}>{r}</option>
              ))}
            </select>
            <select
              value={filtroEstado}
              onChange={(e) => setFiltroEstado(e.target.value)}
              className={styles.select}
            >
              <option value="ACTIVOS">Solo activos</option>
              <option value="INACTIVOS">Dados de baja</option>
              <option value="TODOS">Todos</option>
            </select>
          </div>

          <div className={styles.tableWrapper}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>Usuario</th>
                  <th>Rol</th>
                  <th>Efector / Maternidad</th>
                  <th>SISA / CUIE</th>
                  <th>Estado</th>
                  <th>Acciones</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr>
                    <td colSpan={6}>
                      <Loader2 size={20} className="animate-spin" /> Cargando usuarios...
                    </td>
                  </tr>
                ) : usuariosFiltrados.length === 0 ? (
                  <tr>
                    <td colSpan={6} className={styles.muted}>No hay usuarios que coincidan con el filtro.</td>
                  </tr>
                ) : (
                  usuariosFiltrados.map((u) => (
                    <tr key={u.id}>
                      <td><strong>{u.username}</strong></td>
                      <td><span className={styles.badgeRole}>{u.role}</span></td>
                      <td>
                        {u.maternidad_nombre
                          ? u.maternidad_nombre
                          : u.efector_nombre
                          ? (
                            <>
                              <div>{u.efector_nombre}</div>
                              <div className={styles.muted}>{u.efector_depto} · {u.efector_localidad}</div>
                            </>
                          )
                          : <span className={styles.muted}>—</span>}
                      </td>
                      <td>
                        {u.sisa_code || u.cuie_code ? (
                          <>
                            <div>{u.sisa_code || "—"}</div>
                            <div className={styles.muted}>{u.cuie_code || "—"}</div>
                          </>
                        ) : <span className={styles.muted}>—</span>}
                      </td>
                      <td>
                        <span className={u.activo ? styles.badgeActivo : styles.badgeInactivo}>
                          {u.activo ? "Activo" : "Baja"}
                        </span>
                      </td>
                      <td>
                        <div className={styles.actionsCell}>
                          <button type="button" onClick={() => abrirEditar(u)} className={styles.secondaryBtn}>
                            Editar
                          </button>
                          <button
                            type="button"
                            onClick={() => handleToggleActivo(u)}
                            className={u.activo ? styles.dangerBtn : styles.secondaryBtn}
                          >
                            {u.activo ? "Dar de baja" : "Reactivar"}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>

        {modalOpen && (
          <div className={styles.modalOverlay}>
            <div className={styles.modalCard}>
              <h2 className={styles.modalTitle}>
                {editando ? `Editar usuario: ${editando.username}` : "Nuevo usuario"}
              </h2>

              {formError && <div className={styles.errorBox}>{formError}</div>}

              <form onSubmit={handleGuardar}>
                {!editando && (
                  <div className={styles.formGroup}>
                    <label className={styles.formLabel}>Username</label>
                    <input
                      type="text"
                      required
                      value={formUsername}
                      onChange={(e) => setFormUsername(e.target.value)}
                      placeholder="ej: jp.caps3.cap"
                      className={styles.input}
                    />
                  </div>
                )}

                <div className={styles.formGroup}>
                  <label className={styles.formLabel}>Rol</label>
                  <select
                    value={formRole}
                    onChange={(e) => setFormRole(e.target.value)}
                    className={styles.select}
                  >
                    {roles.map((r) => (
                      <option key={r} value={r}>{r}</option>
                    ))}
                  </select>
                </div>

                {formRole === "Centro de Salud" && (
                  <div className={styles.formGroup}>
                    <label className={styles.formLabel}>Efector (SISA / CUIE)</label>
                    <select
                      value={formSisa}
                      onChange={(e) => handleSeleccionarEfector(e.target.value)}
                      className={styles.select}
                    >
                      <option value="">Seleccionar centro...</option>
                      {efectores.map((ef) => (
                        <option key={ef.codigo_sisa} value={ef.codigo_sisa}>
                          {ef.nombre} ({ef.departamento}) — {ef.codigo_sisa}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {formRole === "Maternidad" && (
                  <div className={styles.formGroup}>
                    <label className={styles.formLabel}>Maternidad</label>
                    <select
                      value={formMaternidadId}
                      onChange={(e) => handleSeleccionarMaternidad(e.target.value)}
                      className={styles.select}
                    >
                      <option value="">Seleccionar maternidad...</option>
                      {maternidades.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.nombre} — {m.codigo_sisa}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div className={styles.modalFooter}>
                  <button type="button" onClick={() => setModalOpen(false)} className={styles.secondaryBtn}>
                    Cancelar
                  </button>
                  <button type="submit" disabled={saving} className={styles.primaryBtn}>
                    {saving ? "Guardando..." : "Guardar"}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}