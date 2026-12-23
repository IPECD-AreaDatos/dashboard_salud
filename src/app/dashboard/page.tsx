/*src/app/dashboard/page.tsx*/
"use client";

import { REGION_2_ROLE } from '@/lib/patientScope';
import { Suspense, useState, useEffect, useMemo } from "react";
import { registrarLog } from "@/lib/analytics";
import styles from "./Dashboard.module.css";
import Navbar from "@/components/Navbar";
import { generarReporteSeguimientoPDF } from "@/lib/pdfSeguimiento";
import { Info, Filter, Search, Phone, CheckCircle2, AlertCircle, RefreshCcw, X, Download, ChevronDown, FileText, Sheet} from "lucide-react";
import RegistroContactoModal from "@/components/RegistroContactoModal";
import { useSession } from "next-auth/react";
import { useRouter } from "next/navigation";
import { apiFetch } from "@/lib/api";
import { useSearchParams } from "next/navigation";
import Image from "next/image";
import logoColorImg from "../../../public/logo_nuevo.png";

import * as XLSX from 'xlsx';
import { classesForStyle, mergeClassNames } from "@/lib/cspStyles";

interface Paciente {
  id: number;
  dni: string;
  nombre: string;
  telefono: string;
  fpp: string;
  dias_fpp_cumplida?: number;
  ult_control: string;
  dias: number;
  // Cambiamos 'contactada' por el dato real que traeremos de la tabla seguimientos
  fecha_ultimo_contacto: string | null;
  dias_sin_contacto: number;
  fuente_principal: string;
  eg_actual: number | null;
  cobertura: string;
  establecimiento: string;
  nombre_centro_derivado?: string | null;
  derivacion_maternidad_id?: string | null;
  cuie_seguimiento?: string | null;
  fecha_proximo_turno: string | null;
  dias_para_turno: number;

  /* 🌟 NUEVOS CAMPOS ADAPTADOS DE LA API DE MATERNIDAD */
  observaciones_riesgo: string;
  nombre_establecimiento: string;
  fecha_derivacion: string;
  motivo_diagnostico_derivacion: string;
  medico_deriva: string;
  medico_recibe: string;
}

// Función helper para calcular la diferencia de días
const calcularDiasSinContacto = (fechaContacto: string) => {
  if (!fechaContacto || fechaContacto === "null") return 999; // Caso nunca contactada
  const inicio = new Date(fechaContacto);
  const hoy = new Date();
  const diferencia = hoy.getTime() - inicio.getTime();
  return Math.floor(diferencia / (1000 * 60 * 60 * 24));
};



const getSemaforoControlClass = (dias: number) => {
  if (dias === 999) return styles.semaforoGris;
  if (dias > 60) return styles.semaforoRojo;
  if (dias > 40) return styles.semaforoAmarillo;
  return styles.semaforoVerde; // <= 40 días
};

const getSemaforoContactoClass = (dias: number) => {
  if (dias === 999) return styles.semaforoGris;
  if (dias > 45) return styles.semaforoRojo;
  if (dias > 30) return styles.semaforoAmarillo;
  return styles.semaforoVerde; // <= 30 días
};

// 👈 NUEVA FUNCIÓN: Semáforo invertido para alertas de proximidad de turnos
const getSemaforoTurnoClass = (dias: number) => {
  if (dias === 999) return styles.semaforoGris;
  if (dias < 3) return styles.semaforoRojo;       // Menos de 3 días: ¡Crítico / Inminente!
  if (dias <= 7) return styles.semaforoAmarillo;  // Entre 3 y 7 días: Próximo
  return styles.semaforoVerde;                    // Más de 7 días: Programado con tiempo
};

const romanToArabic = (text: string) => {
  const map: { [key: string]: string } = {
    ' XVII': ' 17', ' XVI': ' 16', ' XV': ' 15', ' XIV': ' 14', ' XIII': ' 13',
    ' XII': ' 12', ' XI': ' 11', ' IX': ' 9', ' VIII': ' 8', ' VII': ' 7',
    ' VI': ' 6', ' IV': ' 4', ' V': ' 5', ' III': ' 3', ' II': ' 2', ' I': ' 1',
    ' Nº ': ' Nº ', ' No ': ' Nº ' // Normaliza el símbolo de número
  };

  let newText = text;
  // Reemplazamos cada ocurrencia romana por su número
  Object.keys(map).forEach(key => {
    // Usamos regex para asegurar que el número romano esté aislado (evita errores en palabras)
    const regex = new RegExp(`${key}(\\b|\\s|$)`, 'g');
    newText = newText.replace(regex, `${map[key]}$1`);
  });

  return newText;
};

function SeguimientoPageContent() {
  const { data: session, status } = useSession();
  const router = useRouter();
  const userRole = session?.user?.role;
  const isRegional = userRole === REGION_2_ROLE;

  useEffect(() => {
    if (status === "authenticated" && userRole === "Primeros Latidos") {
      router.replace("/dashboard/primeros-latidos");
    }
  }, [userRole, status, router]);

  const isRestrictedRole = userRole === 'Centro de Salud' || userRole === 'Maternidad';
  const isSupervisora = userRole === 'Supervisora';

  const puedeVerFppCumplida =
    userRole === 'Centro de Salud' ||
    userRole === 'Maternidad' ||
    userRole === 'Coordinador' || isRegional ||
    userRole === 'Administrador';
  const [vistaFppCumplida, setVistaFppCumplida] = useState(false);

  const verColumnasAmpliadas = !isSupervisora && (userRole === 'Administrador' || userRole === 'Coordinador' || isRegional || userRole?.toLowerCase() === 'lectura' || userRole === 'Maternidad');
  const tableColumnCount = verColumnasAmpliadas ? 18 : 9;



  const [pacientes, setPacientes] = useState<Paciente[]>([]);
  const [establecimientos, setEstablecimientos] = useState<{
    value: string;
    label: string;
    sisa?: string;
    nombre?: string;
    localidad?: string;
  }[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<{ message: string; sessionExpired: boolean } | null>(null);

  const [sortConfig, setSortConfig] = useState<{ key: keyof Paciente | null; direction: 'asc' | 'desc' }>({ key: null, direction: 'asc' });

  const handleSort = (key: keyof Paciente) => {
    let direction: 'asc' | 'desc' = 'asc';
    if (sortConfig.key === key && sortConfig.direction === 'asc') {
      direction = 'desc';
    }
    setSortConfig({ key, direction });
  };



  const [menuDescargaAbierto, setMenuDescargaAbierto] = useState(false);

  const handleDescargar = async (formato: "pdf" | "xlsx") => {
    setMenuDescargaAbierto(false);

    if (formato === "xlsx") {
      exportarAExcel();
      return;
    }

    // Armamos el detalle exacto de todos los filtros aplicados en el servidor
    const partesFiltro = [];

    if (vistaFppCumplida) { // 👈 1. Aclara en el PDF que es la nómina de FPP cumplida
      partesFiltro.push("FPP Cumplida (últimos 30 días — control preventivo)");
    }

    if (soloPorVencer) {
      partesFiltro.push("Por Vencer sin Turno (≤ 10 días)");
    } else if (aplicadoAtrasados === "Si") {
      partesFiltro.push("Controles Atrasados (> 40 días)");
    } else if (aplicadoAtrasados === "No") {
      partesFiltro.push("Controles al Día (≤ 40 días)");
    } else {
      partesFiltro.push("Todos los controles");
    }

    if (aplicadoRiesgo === "Si") {
      partesFiltro.push("Solo Alto Riesgo");
    }

    if (aplicadoTrimestre && aplicadoTrimestre !== "Todos") {
      partesFiltro.push(`${aplicadoTrimestre}° Trimestre`);
    }

    // Refleja correctamente el estado de Derivadas
    if (excluirDerivadas) {
      partesFiltro.push("Excluyendo Derivadas");
    } else {
      partesFiltro.push("Incluyendo Derivadas");
    }

    if (filterEst !== "Todos") {
      const estNombre = establecimientos.find((e) => e.value === filterEst)?.label;
      if (estNombre) partesFiltro.push(estNombre.replace(/\s*\(\d+\s*riesgo\)/gi, ""));
    }

    const propsPDF = {
      institucion: nombreInstitucionReal,
      filtrosTexto: partesFiltro.join(" · "),
      pacientes: sortedPacientes, // 👈 Usa exactamente lo que ves en la tabla (10)
      totalEncontradas: sortedPacientes.length,
      totalRegistradas: vistaFppCumplida ? sortedPacientes.length : (totalGlobal || sortedPacientes.length),
      usuarioGenerador: `${session?.user?.username || session?.user?.name} (${userRole || ""})`,
    };

    await generarReporteSeguimientoPDF(propsPDF);
  };

  const [ultimaActualizacion, setUltimaActualizacion] = useState<string | null>(null);
  // Estados para los filtros (Como Tony)
  const [filterDni, setFilterDni] = useState("");
  const [filterEst, setFilterEst] = useState("Todos");
  const [filterRiesgo, setFilterRiesgo] = useState("Todas");
  const [filterTrimestre, setFilterTrimestre] = useState("Todos");
  const [aplicadoTrimestre, setAplicadoTrimestre] = useState("Todos");

  const [filterAtrasados, setFilterAtrasados] = useState("Si");
  const [aplicadoAtrasados, setAplicadoAtrasados] = useState("Si");

  // Estados que reflejan lo que REALMENTE está aplicado (se actualizan solo al presionar Aplicar)
  const [aplicadoRiesgo, setAplicadoRiesgo] = useState("Todas");

  const [totalGlobal, setTotalGlobal] = useState(0);

  const [fppCumplidaStats, setFppCumplidaStats] = useState({
    total30d: 0,
    ultimaSemana: 0,
    ultimoDia: 0,
  });

  const [searchTerm, setSearchTerm] = useState("");
  const [isOpen, setIsOpen] = useState(false);

  // 🌟 Mapeo automático del nombre real del efector o nivel central
  const nombreInstitucionReal = useMemo(() => {
    let nombreCrudo = "";

    // Si es Administrador o Coordinador
    if (!isRestrictedRole) {
      if (filterEst !== "Todos") {
        const estSeleccionado = establecimientos.find((e) => e.value === filterEst);
        if (estSeleccionado) nombreCrudo = estSeleccionado.label;
      }
      // Si está viendo todo (sin filtrar un centro puntual), es Nivel Central / Provincia
      if (!nombreCrudo || filterEst === "Todos") {
        return "Nivel Central — Provincia de Corrientes";
      }
    } else {
      // Si es Centro de Salud o Maternidad
      const userCode = session?.user?.name?.toLowerCase().trim();
      const encontradoPorLista = establecimientos.find(
        (e) =>
          e.value?.toLowerCase() === userCode ||
          e.sisa?.toLowerCase() === userCode ||
          e.label?.toLowerCase().includes(userCode || "")
      );
      if (encontradoPorLista && encontradoPorLista.value !== "Todos") {
        nombreCrudo = encontradoPorLista.label;
      } else if (pacientes.length > 0) {
        const primerEst = pacientes.find((p) => p.nombre_establecimiento || p.establecimiento);
        nombreCrudo = primerEst?.nombre_establecimiento || primerEst?.establecimiento || "";
      }
      nombreCrudo = nombreCrudo || session?.user?.name || "Centro de Salud";
    }

    // 🌟 Limpia cualquier sufijo tipo "(29 riesgo)" y normaliza romanos
    return romanToArabic(nombreCrudo.replace(/\s*\(\d+\s*riesgo\)/gi, "").trim());
  }, [isRestrictedRole, filterEst, establecimientos, session?.user?.name, pacientes]);

  // Filtramos la lista de establecimientos según lo que el usuario escribe
  const filteredEsts = establecimientos.filter(est => {
    const searchLower = searchTerm.toLowerCase();
    return (
      est.label.toLowerCase().includes(searchLower) ||
      (est.value && est.value.toLowerCase().includes(searchLower)) ||
      (est.sisa && est.sisa.toLowerCase().includes(searchLower))
    );
  });

  // Modal de Contacto
  const [selectedPaciente, setSelectedPaciente] = useState<Paciente | null>(null);

  // Por defecto incluye derivadas (se ven en rosa y pueden ocultarse con el botón)
  const [excluirDerivadas, setExcluirDerivadas] = useState(false);

  const searchParams = useSearchParams();
  const [filterTipoGrupo, setFilterTipoGrupo] = useState<string | null>(null);
  const [soloPorVencer, setSoloPorVencer] = useState(false);

  // 1. Carga inicial de filtros y logs del sistema
  useEffect(() => {
    fetchFiltros();
    registrarLog({ modulo: "Seguimiento", accion: "VISUALIZAR_LISTADO" });
  }, []);

  // 2. Sincronización con los parámetros de la URL (cuando venís de Estadísticas V2)
  // 2. Sincronización con los parámetros de la URL (cuando venís de Estadísticas V2)
  useEffect(() => {
    const grupoParam = searchParams.get("tipoGrupo") || (
      searchParams.get("establecimiento") === "CAPS" || searchParams.get("establecimiento") === "SAPS"
        ? searchParams.get("establecimiento")
        : null
    );
    const estParam = searchParams.get("establecimiento");
    const atrasadasParam = searchParams.get("controlesAtrasados");
    const porVencerParam = searchParams.get("porVencer");

    const esDesdeV2 = Boolean(grupoParam || atrasadasParam !== null || porVencerParam !== null);

    if (esDesdeV2) {
      if (grupoParam) {
        setFilterTipoGrupo(grupoParam);
        setFilterEst(grupoParam);
        setSearchTerm(grupoParam);
      }

      const esPorVencer = porVencerParam === "true";
      setSoloPorVencer(esPorVencer);

      let atrasadosVal: string | undefined = undefined;

      if (esPorVencer) {
        setFilterAtrasados("Todas");
        setAplicadoAtrasados("Todas");
        atrasadosVal = "Todas"; // 👈 Forzar explícitamente "Todas" (no dejar undefined)
      } else if (atrasadasParam === "true") {
        setFilterAtrasados("Si");
        setAplicadoAtrasados("Si");
        atrasadosVal = "Si";
      } else if (atrasadasParam === "false") {
        setFilterAtrasados("No");
        setAplicadoAtrasados("No");
        atrasadosVal = "No";
      }

      fetchPacientes(
        undefined,                                     // dni
        false,                                         // exacto
        grupoParam ? "Todos" : (estParam || "Todos"),  // establecimiento
        undefined,                                     // trimestre
        undefined,                                     // riesgo
        atrasadosVal,                                  // atrasados
        undefined,                                     // excluirDerivadas
        false,                                         // esCargaInicial
        grupoParam || undefined,                       // tipoGrupo
        esPorVencer                                    // porVencer
      );
    } else {
      setFilterTipoGrupo(null);
      setSoloPorVencer(false);
      fetchPacientes(undefined, false, "Todos", "Todos", "Todas", "Si", undefined, true);
    }
  }, [searchParams]);

  // Nuevos estados para el Autocomplete
  const [sugerencias, setSugerencias] = useState<any[]>([]);
  const [mostrarSugerencias, setMostrarSugerencias] = useState(false);

  // Buscar únicamente una coincidencia provincial por DNI completo.
  const fetchSugerencias = async (busqueda: string) => {
    const dni = busqueda.trim().replace(/[\s.-]/g, "");
    if (!/^\d{6,12}$/.test(dni)) {
      setSugerencias([]);
      setMostrarSugerencias(false);
      return;
    }

    try {
      const res = await apiFetch(`/pacientes/sugerencias?q=${encodeURIComponent(dni)}`);

      // Si la API responde bien (200), procesamos
      if (res.ok) {
        const data = await res.json();
        setSugerencias(data);
        setMostrarSugerencias(true);
      } else {
        setMostrarSugerencias(false);
      }
    } catch (error) {
      console.error("Error en sugerencias");
      setMostrarSugerencias(false);
    }
  };

  const seleccionarPaciente = (dni: string) => {
    setFilterDni(dni);
    setMostrarSugerencias(false);

    // Reseteamos el formulario de filtros
    setFilterRiesgo("Todas");
    setFilterAtrasados("Todas");

    // Reseteamos las etiquetas del resumen
    setAplicadoRiesgo("Todas");
    setAplicadoAtrasados("Todas");

    fetchPacientes(dni, true);
  };

  // Limpia el campo DNI, cierra el dropdown de sugerencias y relanza la búsqueda
  const limpiarDni = () => {
    setFilterDni("");
    setSugerencias([]);
    setMostrarSugerencias(false);

    const atrasadosDefault = vistaFppCumplida ? "Todas" : "Si";

    // Restauramos estado del formulario
    setFilterRiesgo("Todas");
    setFilterAtrasados(atrasadosDefault);
    setFilterTrimestre("Todos");

    // Restauramos etiquetas del resumen
    setAplicadoRiesgo("Todas");
    setAplicadoAtrasados(atrasadosDefault);
    setAplicadoTrimestre("Todos");

    // Pasamos los valores directo para no depender del estado que aún no se actualizó
    fetchPacientes("", false, undefined, "Todos", "Todas", atrasadosDefault, undefined, !vistaFppCumplida, undefined, false,  vistaFppCumplida);
  };

  // Limpia el filtro de establecimiento y relanza la búsqueda con todos los centros
  const limpiarEst = () => {
    setFilterEst("Todos");
    setSearchTerm("");
    setIsOpen(false);
    fetchPacientes(
      undefined,
      false,
      "Todos",
      filterTrimestre,
      filterRiesgo,
      filterAtrasados,
      undefined,
      !vistaFppCumplida,
      undefined,
      false,
      vistaFppCumplida
    );
  };


  const fetchFiltros = async () => {
    try {
      const res = await apiFetch("/filtros");
      if (!res.ok) {
        const sessionExpired = res.status === 401;
        setLoadError({
          message: sessionExpired
            ? 'Tu sesión de Salud venció o dejó de estar habilitada. Volvé al ingreso para iniciar sesión.'
            : 'No se pudo verificar tu sesión con Salud. Los datos permanecen ocultos; reintentá en unos minutos.',
          sessionExpired,
        });
        return;
      }
      const data = await res.json();

      // Mapeamos los establecimientos para unificar sus nombres
      const estsUnificados = data.map((est: { value: string, label: string, sisa?: string }) => ({
        ...est,
        label: romanToArabic(est.label) // <--- Aplicamos la limpieza aquí
      }));

      setEstablecimientos(estsUnificados);
    } catch (error) {
      console.error("Error cargando establecimientos");
    }
  };

  const fetchPacientes = async (
    dniDirecto?: string,
    esExacto: boolean = false,
    estDirecto?: string,
    trimestreDirecto?: string,
    riesgoDirecto?: string,
    atrasadosDirecto?: string,
    excluirDerivadasDirecto?: boolean,
    esCargaInicial: boolean = false,
    tipoGrupoDirecto?: string,
    porVencerDirecto?: boolean,
    fppCumplidaDirecto?: boolean
  ) => {
    setLoading(true);
    try {
      const dniABuscar = dniDirecto !== undefined ? dniDirecto : filterDni;
      const estABuscar = estDirecto !== undefined ? estDirecto : filterEst;
      const trimestreABuscar = trimestreDirecto !== undefined ? trimestreDirecto : filterTrimestre;
      const riesgoABuscar = riesgoDirecto !== undefined ? riesgoDirecto : filterRiesgo;
      const atrasadosABuscar = atrasadosDirecto !== undefined ? atrasadosDirecto : filterAtrasados;
      const excluirDerivadasABuscar = excluirDerivadasDirecto !== undefined
        ? excluirDerivadasDirecto
        : excluirDerivadas;

      const grupoABuscar = tipoGrupoDirecto !== undefined ? tipoGrupoDirecto : filterTipoGrupo;
      const fppCumplidaABuscar = fppCumplidaDirecto !== undefined ? fppCumplidaDirecto : vistaFppCumplida;

      const queryParams: any = {
        dni: dniABuscar,
        establecimiento: estABuscar,
        riesgo: riesgoABuscar,
        controlesAtrasados: atrasadosABuscar === "Si" ? "true" : (atrasadosABuscar === "No" ? "false" : "todos"),
        trimestre: trimestreABuscar,
        excluirDerivadas: excluirDerivadasABuscar ? "true" : "false"
      };

      if (fppCumplidaABuscar && !dniABuscar) {
        queryParams.fppCumplida = "true";
      }

      if (grupoABuscar) {
        queryParams.tipoGrupo = grupoABuscar;
      }

      if (porVencerDirecto) {
        queryParams.porVencer = "true";
      }

      if (esCargaInicial) {
        queryParams.permitirFallback = "true";
      } else {
        queryParams.permitirFallback = "false";
      }

      if (esExacto || (dniABuscar && dniABuscar.length > 7)) {
        queryParams.exact = "true";
      }

      const query = new URLSearchParams(queryParams);
      const res = await apiFetch(`/pacientes?${query}`);
      if (!res.ok) {
        const sessionExpired = res.status === 401;
        setPacientes([]);
        setTotalGlobal(0);
        setUltimaActualizacion(null);
        setLoadError({
          message: sessionExpired
            ? 'Tu sesión de Salud venció o dejó de estar habilitada. Volvé al ingreso para iniciar sesión.'
            : res.status === 503
              ? 'No se pudo verificar tu sesión con Salud. Los datos permanecen ocultos; reintentá en unos minutos.'
              : 'No se pudo cargar el seguimiento. Reintentá la consulta.',
          sessionExpired,
        });
        return;
      }
      const data = await res.json();

      const pacientesObtenidos = data.data || [];

      setLoadError(null);
      setUltimaActualizacion(data.ultimaActualizacion || null);
      setPacientes(pacientesObtenidos);
      setTotalGlobal(data.totalGlobal || 0);
      setFppCumplidaStats(
        data.fppCumplidaStats || { total30d: 0, ultimaSemana: 0, ultimoDia: 0 }
      );

    } catch (error) {
      console.error("Error al obtener pacientes:", error);
      setPacientes([]);
      setTotalGlobal(0);
      setUltimaActualizacion(null);
      setLoadError({ message: 'No se pudo conectar con Salud. Reintentá la consulta.', sessionExpired: false });
    } finally {
      setLoading(false);
    }
  };

  const pacientesFiltrados = pacientes.filter(p => {
    if (aplicadoAtrasados === "Si") {
      const clase = getSemaforoControlClass(p.dias);
      // Gris (dias===999 = sin fecha de control) ES atrasada, la más crítica
      return clase === styles.semaforoRojo ||
            clase === styles.semaforoAmarillo ||
            clase === styles.semaforoGris;
    }
    return true;
  });

  const sortedPacientes = [...pacientesFiltrados].sort((a, b) => {
    if (!sortConfig.key) return 0;

    const aValue = a[sortConfig.key];
    const bValue = b[sortConfig.key];

    // 👈 REGRESA LOS NULOS O "SIN REGISTRO" AL FINAL SIEMPRE
    if (aValue === null || aValue === undefined || aValue === "null") return 1;
    if (bValue === null || bValue === undefined || bValue === "null") return -1;

    // 👈 TRATAMIENTO ESPECÍFICO PARA LAS COLUMNAS DE FECHA
    if (sortConfig.key === 'fpp' || sortConfig.key === 'ult_control' || sortConfig.key === 'fecha_ultimo_contacto' || sortConfig.key === 'fecha_derivacion') {
      const timeA = new Date(aValue).getTime();
      const timeB = new Date(bValue).getTime();

      // Si el parseo de fecha falla por algún string corrupto, lo mandamos al fondo
      if (isNaN(timeA)) return 1;
      if (isNaN(timeB)) return -1;

      return sortConfig.direction === 'asc' ? timeA - timeB : timeB - timeA;
    }

    // Lógica para manejar fechas o números
    if (aValue < bValue) return sortConfig.direction === 'asc' ? -1 : 1;
    if (aValue > bValue) return sortConfig.direction === 'asc' ? 1 : -1;
    return 0;
  });

  const resumenFppCumplida = useMemo(() => {
    if (!vistaFppCumplida) return { total30d: 0, ultimaSemana: 0, ultimoDia: 0 };

    const validas = pacientes.filter(
      (p) => typeof p.dias_fpp_cumplida === "number" && p.dias_fpp_cumplida >= 0
    );

    const ultimaSemana = validas.filter((p) => p.dias_fpp_cumplida! <= 7).length;
    const ultimoDia = validas.filter((p) => p.dias_fpp_cumplida! <= 1).length;

    return {
      total30d: validas.length,
      ultimaSemana,
      ultimoDia,
    };
  }, [vistaFppCumplida, pacientes]);

  const getFiltrosAplicadosTexto = () => {
    const partes = [];

    if (vistaFppCumplida) {
      partes.push("FPP Cumplida (últimos 30 días)");
    }

    if (filterTipoGrupo) {
      partes.push(`Centros: ${filterTipoGrupo}`);
    }

    if (aplicadoRiesgo === "Si") {
      partes.push("Embarazadas de Riesgo");
    }

    if (soloPorVencer) {
      partes.push("Por Vencer (sin turno)");
    } else if (aplicadoAtrasados === "Si") {
      partes.push("Controles Atrasados");
    } else if (aplicadoAtrasados === "No") {
      partes.push("Controles al día");
    }

    if (filterEst !== "Todos" && filterEst !== "CAPS" && filterEst !== "SAPS") {
      const estNombre = establecimientos.find(e => e.value === filterEst)?.label;
      if (estNombre) partes.push(estNombre);
    }

    if (aplicadoTrimestre !== "Todos") {
      partes.push(`${aplicadoTrimestre}° Trimestre`);
    }

    if (!excluirDerivadas) {
      partes.push("Incluyendo Derivadas");
    }

    if (partes.length === 0) return "";

    return ` — ${partes.join(" — ")}`;
  };

  const exportarAExcel = () => {
    if (!pacientesFiltrados || pacientesFiltrados.length === 0) {
      alert("No hay datos en la tabla para exportar con los filtros actuales.");
      return;
    }

    // Estructuramos las columnas del reporte con nombres claros y profesionales
    const datosFormateados = pacientesFiltrados.map((p: any) => ({
      "Paciente / Embarazada": p.nombre,
      "DNI": p.dni,
      "Fecha Probable Parto (FPP)": p.fpp ? new Date(p.fpp).toLocaleDateString('es-AR') : 'Sin Registro',
      "Edad Gestacional Actual": vistaFppCumplida || (p.dias_fpp_cumplida && p.dias_fpp_cumplida > 0)
        ? "> 40 semanas"
        : p.eg_actual
          ? `${p.eg_actual} semanas`
          : 'S/D',
      "Último Control Médico": p.ult_control ? new Date(p.ult_control).toLocaleDateString('es-AR') : 'Sin Registro',
      "Días desde Último Control": p.dias === 999 ? 'Sin controles' : `${p.dias} días`,
      "Último Contacto Logrado": p.fecha_ultimo_contacto ? new Date(p.fecha_ultimo_contacto).toLocaleDateString('es-AR') : 'S/D',
      "Fecha Próximo Turno": p.fecha_proximo_turno ? new Date(p.fecha_proximo_turno).toLocaleDateString('es-AR') : 'Sin Turno',
      "Teléfono": p.telefono,
      "Domicilio Declarado": p.domicilio,
      "Cobertura": p.cobertura || 'S/D',
      "Fuente de Sincronización": p.fuente_principal || 'S/D'
    }));

    // Creación del libro de Excel mediante SheetJS
    const hoja = XLSX.utils.json_to_sheet(datosFormateados);

    // 🌟 3. INYECCIÓN DE LOS FILTROS APLICADOS AL FINAL DE LA PLANILLA
    // Obtenemos el texto limpio de los filtros (Ej: " — Embarazadas de Riesgo — +40 días sin control")
    const textoFiltros = getFiltrosAplicadosTexto();
    const filtrosLimpios = textoFiltros ? textoFiltros.replace(/^ — /, "") : "Ninguno (Listado Total)";

    // Calculamos dónde termina la tabla para dejar un renglón en blanco y escribir abajo
    const filaVacia = datosFormateados.length + 2; // +1 por el encabezado, +1 para dejar libre
    const filaMetadatos = filaVacia + 1;

    // Escribimos los metadatos de control directo en las celdas de la hoja
    XLSX.utils.sheet_add_aoa(hoja, [
      [`📌 FILTROS APLICADOS EN EL SISTEMA: ${filtrosLimpios}`],
      [`📅 Fecha de generación del reporte: ${new Date().toLocaleDateString('es-AR')} a las ${new Date().toLocaleTimeString('es-AR')}`]
    ], { origin: `A${filaVacia}` }); // 👈 Arranca a escribir en la columna A abajo de la tabla

    const libro = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(libro, hoja, "Listado de Seguimiento");

    // Autoajuste dinámico de los anchos de columna para evitar textos solapados
    const anchosColumnas = Object.keys(datosFormateados[0]).map(key => ({
      wch: Math.max(key.length + 3, 16)
    }));
    hoja['!cols'] = anchosColumnas;

    // Nombre dinámico con la fecha de la descarga y el nombre del CAPS/Maternidad
    const nombreEfector = session?.user?.name?.replace(/\s+/g, '_') || 'Efector';
    const fechaDescarga = new Date().toISOString().split('T')[0];

    XLSX.writeFile(libro, `Listado_Seguimiento_${nombreEfector}_${fechaDescarga}.xlsx`);

    // Inyección automática a tu capa de Logs de Auditoría
    registrarLog({
      modulo: "Seguimiento",
      accion: "EXPORTAR_EXCEL",
      detalles: `Exportó planilla Excel con ${pacientesFiltrados.length} registros usando filtros activos.`
    }).catch(err => console.error("Error al registrar log de exportación:", err));
  };

  // 🛡️ Si es rol de Primeros Latidos, no dibuja nada porque el useEffect ya lo está redirigiendo
  if (userRole === "Primeros Latidos") {
    return null;
  }

  return (
    <>
      <Navbar />
      <div className={styles.container}>
        <div className={styles.mainGrid}>
          {/* Panel Lateral de Filtros */}
          <aside className={styles.filterCard}>
            <div className={styles.filterHeader}>
              <Filter className="w-4 h-4" />
              <span>Filtros de Búsqueda</span>
            </div>

            <div className={styles.filterGroup}>
              <label className={styles.filterLabel}>Buscar por DNI</label>
              <div className={styles.autocompleteWrapper}>
                <div className={styles.searchWrapper}>
                  <Search className={styles.searchIcon} />
                  <input
                    type="text"
                    placeholder="DNI de la embarazada..."
                    className={mergeClassNames(styles.searchInput, classesForStyle(filterDni ? { paddingRight: '2.2rem' } : undefined))}
                    value={filterDni}
                    onChange={(e) => {
                      setFilterDni(e.target.value);
                      fetchSugerencias(e.target.value);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && filterDni.trim()) {
                        seleccionarPaciente(filterDni.trim());
                      }
                    }}
                  />
                  {filterDni && (
                    <button
                      className={styles.clearBtn}
                      onClick={limpiarDni}
                      title="Limpiar búsqueda de DNI"
                    >
                      <X size={13} />
                    </button>
                  )}
                </div>

                {/* Lista Desplegable de Sugerencias */}
                {mostrarSugerencias && sugerencias.length > 0 && (
                  <ul className={styles.suggestionList}>
                    {sugerencias.map((s) => (
                      <li key={s.dni} onClick={() => seleccionarPaciente(s.dni)}>
                        <span className={styles.suggestDni}>{s.dni}</span>
                        <span className={styles.suggestNombre}>{s.nombre}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>

            {!isRestrictedRole && (
              <div className={mergeClassNames(styles.filterGroup, classesForStyle({ position: 'relative' }))} >
                <label className={styles.filterLabel}>Establecimiento</label>

                <div className={styles.selectWrapper}>
                  <input
                    type="text"
                    className={mergeClassNames(styles.selectInput, classesForStyle(filterEst !== "Todos" ? { paddingRight: '2.2rem' } : undefined))}
                    placeholder="Buscar establecimiento..."

                    value={
                      isOpen
                        ? searchTerm
                        : (() => {
                            if (filterTipoGrupo === "CAPS") return "Todos los CAPS";
                            if (filterTipoGrupo === "SAPS") return "Todos los SAPS";
                            const est = establecimientos.find((e: any) => e.value === filterEst);
                            if (!est || est.value === "Todos") return "Todos los establecimientos";
                            const loc = est.localidad ? ` (${est.localidad})` : '';
                            return romanToArabic(`${est.nombre || est.label}${loc}`);
                          })()
                    }
                    onFocus={() => { setIsOpen(true); setSearchTerm(""); }}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    onBlur={() => setTimeout(() => setIsOpen(false), 250)}
                  />
                  {filterEst !== "Todos" && !isOpen && (
                    <button
                      className={styles.clearBtn}
                      onClick={limpiarEst}
                      title="Ver todos los centros"
                    >
                      <X size={13} />
                    </button>
                  )}
                </div>

                {isOpen && (
                  <div className={styles.customDropdown}>
                    {filteredEsts.map((est: any) => {
                      if (est.value === "Todos") {
                        return (
                          <div
                            key="Todos"
                            className={mergeClassNames(styles.dropdownOption, classesForStyle({ padding: '8px 12px', fontWeight: 500 }))}

                            onClick={() => {
                              setFilterEst("Todos");
                              setSearchTerm("");
                              setIsOpen(false);
                              fetchPacientes(
                                undefined,
                                false,
                                "Todos",
                                filterTrimestre,
                                filterRiesgo,
                                filterAtrasados,
                                undefined,
                                !vistaFppCumplida,
                                undefined,
                                false,
                                vistaFppCumplida
                              );
                            }}
                          >
                            Todos los establecimientos
                          </div>
                        );
                      }

                      return (
                        <div
                          key={est.value}
                          className={mergeClassNames(styles.dropdownOption, classesForStyle({
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            gap: '8px',
                            padding: '8px 12px'
                          }))}

                          onClick={() => {
                            const selectedValue = est.value || "Todos";
                            setFilterEst(selectedValue);
                            setSearchTerm(romanToArabic(est.nombre || est.label));
                            setIsOpen(false);
                            fetchPacientes(
                              undefined,
                              false,
                              selectedValue,
                              filterTrimestre,
                              filterRiesgo,
                              filterAtrasados,
                              undefined,
                              !vistaFppCumplida,
                              undefined,
                              false,
                              vistaFppCumplida
                            );
                          }}
                        >
                          <div className={classesForStyle({ display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', gap: '5px' })}>
                            <span className={classesForStyle({ fontWeight: 550, color: '#1e293b' })}>
                              {romanToArabic(est.nombre || est.label.replace(/\s*\(\d+\s*riesgo\)/i, ''))}
                            </span>
                            {est.localidad && (
                              <span className={classesForStyle({ fontSize: '0.78rem', color: '#64748b', fontWeight: 400 })}>
                                • {est.localidad}
                              </span>
                            )}
                          </div>
                          <span className={classesForStyle({ fontSize: '0.78rem', color: '#dc2626', fontWeight: 600, whiteSpace: 'nowrap' })}>
                            ({est.totalRiesgo ?? 0} riesgo)
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            <div className={styles.filterGroup}>
              <div className={styles.labelWithTooltip}>
                <label className={styles.filterLabel}>Solo Riesgo</label>
                <div className={styles.tooltipContainer}>
                  <Info size={14} className={styles.infoIcon} />
                  <span className={styles.tooltipText}>
                    Muestra pacientes con derivación y/o factores de riesgo cargados.
                  </span>
                </div>
              </div>

              {/* 🌟 NUEVO BOTÓN TOGGLE PARA RIESGO */}
              <button
                type="button"
                onClick={() => {
                  // Si está en 'Si' pasa a 'Todas', y viceversa
                  const nuevoValorRiesgo = filterRiesgo === "Si" ? "Todas" : "Si";
                  setFilterRiesgo(nuevoValorRiesgo);

                  // Disparamos la búsqueda al instante pasando el nuevo valor directo
                  fetchPacientes(
                    undefined,
                    false,
                    undefined,
                    filterTrimestre,
                    nuevoValorRiesgo, // 👈 Pasamos el valor fresco recién calculado
                    filterAtrasados,
                    excluirDerivadas,
                    false
                  );
                }}
                className={classesForStyle({
                  width: '100%',
                  padding: '0.5rem 1rem',
                  borderRadius: '8px',
                  // Cambia de color según esté activo ("Si") o mostrando todo ("Todas")
                  border: `1px solid ${filterRiesgo === "Si" ? '#769FD3' : '#e2e8f0'}`,
                  background: filterRiesgo === "Si" ? '#ede9fe' : '#f8fafc',
                  color: filterRiesgo === "Si" ? '#769FD3' : '#64748b',
                  fontWeight: 600,
                  fontSize: '0.85rem',
                  cursor: 'pointer',
                  transition: 'all 0.2s ease'
                })}
              >
                {filterRiesgo === "Si" ? 'Sí' : 'No'}
              </button>
            </div>

            <div className={styles.filterGroup}>
              <label className={styles.filterLabel}>Controles Atrasados</label>
              <select
                className={styles.selectInput}
                value={filterAtrasados}
                onChange={(e) => setFilterAtrasados(e.target.value)}
              >
                <option value="Si">Sí (Atrasadas)</option>
                <option value="No">No (Al día)</option>
                <option value="Todas">Todas</option>
              </select>
            </div>

            <div className={styles.filterGroup}>
              <label className={styles.filterLabel}>Trimestre Gesta</label>
              <select
                className={styles.selectInput}
                value={filterTrimestre}
                onChange={(e) => setFilterTrimestre(e.target.value)}
              >
                <option value="Todos">Todos los trimestres</option>
                <option value="1">1° Trimestre (menos de 14 sem)</option> {/* 👈 Cambiado < por &lt; */}
                <option value="2">2° Trimestre (14 sem a 27 sem)</option>
                <option value="3">3° Trimestre (mas de 28 sem)</option>
              </select>
            </div>

              <div className={styles.filterGroup}>
                <label className={styles.filterLabel}>Incluye Derivadas</label>
                <button
                  onClick={() => {
                    const nuevoValor = !excluirDerivadas;
                    setExcluirDerivadas(nuevoValor);
                    fetchPacientes(undefined, false, undefined, filterTrimestre, filterRiesgo, filterAtrasados, nuevoValor, false);
                  }}
                  className={classesForStyle({
                    width: '100%',
                    padding: '0.5rem 1rem',
                    borderRadius: '8px',
                    border: `1px solid ${excluirDerivadas ? '#e2e8f0' : '#769FD3'}`,
                    background: excluirDerivadas ? '#f8fafc' : '#ede9fe',
                    color: excluirDerivadas ? '#64748b' : '#769FD3',
                    fontWeight: 600,
                    fontSize: '0.85rem',
                    cursor: 'pointer',
                    transition: 'all 0.2s ease'
                  })}
                >
                  {excluirDerivadas ? 'No' : 'Sí'}
                </button>
              </div>


            <button
              className={mergeClassNames(styles.btnAction, classesForStyle({ width: '100%', marginTop: '1rem' }))}
              onClick={() => {
                if (filterDni.trim()) {
                  seleccionarPaciente(filterDni.trim());
                  return;
                }
                setAplicadoRiesgo(filterRiesgo);
                setAplicadoAtrasados(filterAtrasados);
                setAplicadoTrimestre(filterTrimestre);
                fetchPacientes(undefined, false, undefined, filterTrimestre, filterRiesgo, filterAtrasados, undefined, false, undefined, false, vistaFppCumplida);
              }}
            >
              Aplicar Filtros
            </button>
          </aside>

          {/* Sección de Tabla */}
          <main className={styles.tableContainer}>
            {puedeVerFppCumplida && (
              <div className={`${styles.vistaSwitchBar} ${vistaFppCumplida ? styles.vistaSwitchBarWarning : ""}`}>
                <div className={styles.vistaTabsGroup}>
                  <button
                    type="button"
                    onClick={() => {
                      if (!vistaFppCumplida) return;
                      setVistaFppCumplida(false);
                      setFilterAtrasados("Si");
                      setAplicadoAtrasados("Si");
                      fetchPacientes(undefined, false, undefined, filterTrimestre, filterRiesgo, "Si", undefined, true, undefined, false, false);
                    }}
                    className={`${styles.vistaTabBtn} ${!vistaFppCumplida ? styles.vistaTabBtnActive : ""}`}
                  >
                    En curso
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      if (vistaFppCumplida) return;
                      setVistaFppCumplida(true);
                      setFilterDni("");
                      setFilterAtrasados("Todas");
                      setAplicadoAtrasados("Todas");
                      setFilterTrimestre("Todos");
                      setAplicadoTrimestre("Todos");
                      fetchPacientes("", false, undefined, "Todos", filterRiesgo, "Todas", undefined, false, undefined, false, true);
                    }}
                    className={`${styles.vistaTabBtn} ${vistaFppCumplida ? styles.vistaTabBtnActiveWarning : ""}`}
                  >
                    FPP cumplida (últimos 30 días)
                  </button>
                </div>

                {vistaFppCumplida && (
                  <span className={styles.vistaWarningBadge}>
                    Control preventivo (sem. 40 a 45) · No suma a indicadores
                  </span>
                )}
              </div>
            )}
            {vistaFppCumplida ? (
              <div className={styles.statsGridFour}>
                <div className={styles.statCard}>
                  <span className={styles.statLabel}>Embarazadas Encontradas</span>
                  <div className={styles.statValueContainer}>
                    <span className={`${styles.statValue} ${styles.textHighlight}`}>
                      {pacientesFiltrados.length.toLocaleString("es-AR")}
                    </span>
                  </div>
                  <p className={styles.statSubtext}>Según filtros aplicados</p>
                </div>

                <div className={styles.statCard}>
                  <span className={styles.statLabel}>FPP Cumplida · Último Día</span>
                  <div className={styles.statValueContainer}>
                    <span className={styles.statValue}>
                      {fppCumplidaStats.ultimoDia.toLocaleString("es-AR")}
                    </span>
                  </div>
                  <p className={styles.statSubtext}>Últimas 24 hs</p>
                </div>

                <div className={styles.statCard}>
                  <span className={styles.statLabel}>FPP Cumplida · Última Semana</span>
                  <div className={styles.statValueContainer}>
                    <span className={styles.statValue}>
                      {fppCumplidaStats.ultimaSemana.toLocaleString("es-AR")}
                    </span>
                  </div>
                  <p className={styles.statSubtext}>Últimos 7 días</p>
                </div>

                <div className={styles.statCard}>
                  <span className={styles.statLabel}>FPP Cumplida · Últimos 30 Días</span>
                  <div className={styles.statValueContainer}>
                    <span className={mergeClassNames(styles.statValue, classesForStyle({ color: "#B45309" }))}>
                      {fppCumplidaStats.total30d.toLocaleString("es-AR")}
                    </span>
                  </div>
                  <p className={styles.statSubtext}>Total en ventana de control</p>
                </div>
              </div>
            ) : (
              <div className={styles.statsGrid}>
                <div className={styles.statCard}>
                  <span className={styles.statLabel}>Embarazadas Encontradas</span>
                  <div className={styles.statValueContainer}>
                    <span className={`${styles.statValue} ${styles.textHighlight}`}>
                      {pacientesFiltrados.length.toLocaleString("es-AR")}
                    </span>
                  </div>
                  <p className={styles.statSubtext}>Según filtros aplicados</p>
                </div>

                <div className={styles.statCard}>
                  <span className={styles.statLabel}>Total Registradas</span>
                  <div className={styles.statValueContainer}>
                    <span className={styles.statValue}>
                      {totalGlobal.toLocaleString("es-AR")}
                    </span>
                  </div>
                  <p className={styles.statSubtext}>Embarazos en curso</p>
                </div>
              </div>
            )}

            <div className={styles.tableHeader}>
              <h2 className={styles.tableTitle}>
                Listado de Seguimiento
                <span className={styles.filtrosBadge}>
                  {getFiltrosAplicadosTexto()}
                </span>
                {/* TÍTULO DINÁMICO E INTELIGENTE */}
                <span className={classesForStyle({
                  fontSize: '1rem',
                  color: filterDni && pacientes.length === 1 && pacientes[0].establecimiento !== session?.user?.name
                    ? '#e11d48' // Rojo si es de afuera
                    : '#587ba8',
                  display: 'block',
                  fontWeight: '600'
                })}>
                  {filterDni && pacientes.length === 1
                    ? ` — Paciente de: ${pacientes[0].establecimiento}`
                    : ` — Institución: ${nombreInstitucionReal || "Cargando..."}`
                  }
                </span>
              </h2>
              <div className={classesForStyle({ display: 'flex', alignItems: 'center', gap: '1rem' })}>
                {ultimaActualizacion && (
                  <span className={classesForStyle({ fontSize: '1rem', color: '#64748b', fontWeight: 550 })}>
                    Datos al: {new Date(ultimaActualizacion).toLocaleDateString('es-AR')}
                  </span>
                )}

                {/* Menú de Descarga Multiformato Seguimiento */}
                <div className={classesForStyle({ position: "relative" })}>
                  <button
                    type="button"
                    onClick={() => setMenuDescargaAbierto(!menuDescargaAbierto)}
                    title="Descargar listado"
                    className={classesForStyle({
                      display: "flex",
                      alignItems: "center",
                      gap: "6px",
                      backgroundColor: "#456A9D",
                      color: "#FFFFFF",
                      border: "none",
                      borderRadius: "8px",
                      padding: "8px 12px",
                      fontSize: "13px",
                      fontWeight: 600,
                      cursor: "pointer",
                      boxShadow: "0 2px 4px rgba(0, 0, 0, 0.08)",
                      transition: "background-color 0.2s ease",
                    })}
                    onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = "#35537F")}
                    onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = "#456A9D")}
                  >
                    <Download size={16} />
                    <span>Exportar</span>
                    <ChevronDown
                      size={14}
                      className={classesForStyle({
                        transform: menuDescargaAbierto ? "rotate(180deg)" : "none",
                        transition: "transform 0.2s ease",
                      })}
                    />
                  </button>

                  {menuDescargaAbierto && (
                    <>
                      <div
                        className={classesForStyle({ position: "fixed", inset: 0, zIndex: 40 })}
                        onClick={() => setMenuDescargaAbierto(false)}
                      />

                      <div
                        className={classesForStyle({
                          position: "absolute",
                          right: 0,
                          top: "calc(100% + 6px)",
                          backgroundColor: "#FFFFFF",
                          border: "1px solid #E2E8F0",
                          borderRadius: "10px",
                          boxShadow: "0 12px 24px -4px rgba(0, 0, 0, 0.12), 0 4px 6px -2px rgba(0, 0, 0, 0.04)",
                          zIndex: 50,
                          minWidth: "210px",
                          padding: "4px",
                          display: "flex",
                          flexDirection: "column",
                          gap: "2px",
                        })}
                      >
                        <button
                          type="button"
                          onClick={() => handleDescargar("pdf")}
                          className={classesForStyle({
                            display: "flex",
                            alignItems: "center",
                            gap: "10px",
                            padding: "9px 12px",
                            backgroundColor: "transparent",
                            border: "none",
                            borderRadius: "6px",
                            textAlign: "left",
                            fontSize: "13px",
                            fontWeight: 500,
                            color: "#1E293B",
                            cursor: "pointer",
                          })}
                          onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = "#F1F5F9")}
                          onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = "transparent")}
                        >
                          <div
                            className={classesForStyle({
                              display: "flex",
                              alignItems: "center",
                              justifyContent: "center",
                              width: "26px",
                              height: "26px",
                              borderRadius: "6px",
                              backgroundColor: "#FEE2E2",
                            })}
                          >
                            <FileText size={15} color="#DC2626" />
                          </div>
                          <span>Documento PDF (.pdf)</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => handleDescargar("xlsx")}
                          className={classesForStyle({
                            display: "flex",
                            alignItems: "center",
                            gap: "10px",
                            padding: "9px 12px",
                            backgroundColor: "transparent",
                            border: "none",
                            borderRadius: "6px",
                            textAlign: "left",
                            fontSize: "13px",
                            fontWeight: 500,
                            color: "#1E293B",
                            cursor: "pointer",
                          })}
                          onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = "#F1F5F9")}
                          onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = "transparent")}
                        >
                          <div
                            className={classesForStyle({
                              display: "flex",
                              alignItems: "center",
                              justifyContent: "center",
                              width: "26px",
                              height: "26px",
                              borderRadius: "6px",
                              backgroundColor: "#DCFCE7",
                            })}
                          >
                            <Sheet size={15} color="#16A34A" />
                          </div>
                          <span>Planilla Excel (.xlsx)</span>
                        </button>
                      </div>
                    </>
                  )}
                </div>
                <button
                  className={styles.btnRefresh}
                  onClick={() => fetchPacientes()}
                  disabled={loading}
                >
                  <RefreshCcw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
                  {loading ? "Actualizando..." : "Actualizar"}
                </button>
              </div>
            </div>

            <div className={styles.tableResponsive}>
              <table className={styles.pacientesTable}>
                <thead>
                  <tr>
                    <th className={mergeClassNames(styles.sortableHeader, classesForStyle({ verticalAlign: 'middle' }))} >Paciente</th>

                    <th onClick={() => handleSort('dni')} className={styles.sortableHeader}>
                      <div className={mergeClassNames(styles.headerContent, classesForStyle({ display: 'flex', alignItems: 'center', gap: '4px' }))} >
                        <span>DNI</span>
                        <span className={styles.sortIcon}>
                          {sortConfig.key === 'dni' ? (sortConfig.direction === 'asc' ? '↑' : '↓') : '↕'}
                        </span>
                      </div>
                    </th>

                    <th onClick={() => handleSort('fpp')} className={styles.sortableHeader}>
                      <div className={mergeClassNames(styles.headerContent, classesForStyle({ display: 'flex', alignItems: 'center', gap: '4px' }))} >
                        <span>FPP</span>
                        <span className={styles.sortIcon}>
                          {sortConfig.key === 'fpp' ? (sortConfig.direction === 'asc' ? '↑' : '↓') : '↕'}
                        </span>
                      </div>
                    </th>

                    {/* 👈 MODIFICADO: Agregamos ancho máximo y permitimos quiebre normal de línea */}
                    <th onClick={() => handleSort('eg_actual')} className={mergeClassNames(styles.sortableHeader, classesForStyle({ maxWidth: '95px', whiteSpace: 'normal' }))} >
                      <div className={mergeClassNames(styles.headerContent, classesForStyle({ display: 'flex', alignItems: 'center', gap: '4px', justifyContent: 'space-between' }))} >
                        <span className={classesForStyle({ lineHeight: '1.2' })}>Edad<br />Gestacional</span>
                        <span className={styles.sortIcon}>
                          {sortConfig.key === 'eg_actual' ? (sortConfig.direction === 'asc' ? '↑' : '↓') : '↕'}
                        </span>
                      </div>
                    </th>

                    {/* 👈 MODIFICADO: Permitimos quiebre */}
                    <th onClick={() => handleSort('ult_control')} className={mergeClassNames(styles.sortableHeader, classesForStyle({ maxWidth: '95px', whiteSpace: 'normal' }))} >
                      <div className={mergeClassNames(styles.headerContent, classesForStyle({ display: 'flex', alignItems: 'center', gap: '4px', justifyContent: 'space-between' }))} >
                        <span className={classesForStyle({ lineHeight: '1.2' })}>Último<br />Control</span>
                        <span className={styles.sortIcon}>
                          {sortConfig.key === 'ult_control' ? (sortConfig.direction === 'asc' ? '↑' : '↓') : '↕'}
                        </span>
                      </div>
                    </th>

                    {/* 👈 MODIFICADO: Permitimos quiebre */}
                    <th onClick={() => handleSort('fecha_ultimo_contacto')} className={mergeClassNames(styles.sortableHeader, classesForStyle({ maxWidth: '100px', whiteSpace: 'normal' }))} >
                      <div className={mergeClassNames(styles.headerContent, classesForStyle({ display: 'flex', alignItems: 'center', gap: '4px', justifyContent: 'space-between' }))} >
                        <span className={classesForStyle({ lineHeight: '1.2' })}>Último<br />Contacto</span>
                        <span className={styles.sortIcon}>
                          {sortConfig.key === 'fecha_ultimo_contacto' ? (sortConfig.direction === 'asc' ? '↑' : '↓') : '↕'}
                        </span>
                      </div>
                    </th>

                    {/* 👈 MODIFICADO: Permitimos quiebre */}
                    <th onClick={() => handleSort('fecha_proximo_turno')} className={mergeClassNames(styles.sortableHeader, classesForStyle({ maxWidth: '95px', whiteSpace: 'normal' }))} >
                      <div className={mergeClassNames(styles.headerContent, classesForStyle({ display: 'flex', alignItems: 'center', gap: '4px', justifyContent: 'space-between' }))} >
                        <span className={classesForStyle({ lineHeight: '1.2' })}>Próximo<br />Turno</span>
                        <span className={styles.sortIcon}>
                          {sortConfig.key === 'fecha_proximo_turno' ? (sortConfig.direction === 'asc' ? '↑' : '↓') : '↕'}
                        </span>
                      </div>
                    </th>

                    {/* 🌟 Títulos de Maternidad con quiebres controlados */}
                    {verColumnasAmpliadas && (
                      <>
                        <th className={mergeClassNames(styles.tableTh, classesForStyle({ whiteSpace: 'normal', maxWidth: '100px', lineHeight: '1.2', verticalAlign: 'middle' }))} >
                          Observación<br />Riesgo
                        </th>
                        <th className={mergeClassNames(styles.tableTh, classesForStyle({ whiteSpace: 'normal', maxWidth: '120px', lineHeight: '1.2', verticalAlign: 'middle' }))} >
                          Establecimiento<br />Origen
                        </th>
                        <th className={mergeClassNames(styles.tableTh, classesForStyle({ whiteSpace: 'normal', maxWidth: '100px', lineHeight: '1.2', verticalAlign: 'middle' }))} >
                          Centro<br />Derivado
                        </th>

                        <th onClick={() => handleSort('fecha_derivacion')} className={mergeClassNames(styles.sortableHeader, classesForStyle({ maxWidth: '110px', whiteSpace: 'normal' }))} >
                          <div className={mergeClassNames(styles.headerContent, classesForStyle({ display: 'flex', alignItems: 'center', gap: '4px', justifyContent: 'space-between' }))} >
                            <span className={classesForStyle({ lineHeight: '1.2' })}>Fecha<br />Derivación</span>
                            <span className={styles.sortIcon}>
                              {sortConfig.key === 'fecha_derivacion' ? (sortConfig.direction === 'asc' ? '↑' : '↓') : '↕'}
                            </span>
                          </div>
                        </th>

                        <th className={mergeClassNames(styles.tableTh, classesForStyle({ whiteSpace: 'normal', maxWidth: '110px', lineHeight: '1.2', verticalAlign: 'middle' }))} >
                          Motivo<br />Diagnóstico
                        </th>
                        <th className={mergeClassNames(styles.tableTh, classesForStyle({ whiteSpace: 'normal', maxWidth: '90px', lineHeight: '1.2', verticalAlign: 'middle' }))} >
                          Médico<br />Deriva
                        </th>
                        <th className={mergeClassNames(styles.tableTh, classesForStyle({ whiteSpace: 'normal', maxWidth: '90px', lineHeight: '1.2', verticalAlign: 'middle' }))} >
                          Médico<br />Recibe
                        </th>
                      </>
                    )}

                    <th className={mergeClassNames(styles.tableTh, classesForStyle({ verticalAlign: 'middle' }))} >Fuente</th>
                    <th className={mergeClassNames(styles.tableTh, classesForStyle({ verticalAlign: 'middle' }))} >Cobertura</th>
                  </tr>
                </thead>
                <tbody>
                  {loading ? (
                    <tr>
                      <td colSpan={tableColumnCount} className={classesForStyle({ textAlign: 'center', padding: '3rem', color: '#64748b' })}>
                        Cargando base de datos Gold...
                      </td>
                    </tr>
                  ) : loadError ? (
                    <tr>
                      <td colSpan={tableColumnCount} className={classesForStyle({ textAlign: 'center', padding: '3rem', color: '#475569' })}>
                        <AlertCircle className="w-8 h-8 text-orange-400 mx-auto mb-2" />
                        <p role="alert" className={classesForStyle({ marginBottom: '1rem' })}>{loadError.message}</p>
                        {loadError.sessionExpired ? (
                          <button className={styles.btnRefresh} onClick={() => router.replace('/')}>
                            Volver al ingreso
                          </button>
                        ) : (
                          <button className={styles.btnRefresh} onClick={() => fetchPacientes()}>
                            <RefreshCcw className="w-4 h-4" /> Reintentar
                          </button>
                        )}
                      </td>
                    </tr>
                  ) : sortedPacientes.length > 0 ? (
                    sortedPacientes.map((p, index) => {
                      const diasSC = p.dias_sin_contacto;

                      // Marcamos derivadas usando el campo real de la tabla, no solo el CUIE
                      const esDerivada = Boolean(
                        p.nombre_centro_derivado ||
                        p.derivacion_maternidad_id
                      );
                      return (
                        <tr
                          key={`${p.id}-${index}`}
                          onClick={() => setSelectedPaciente(p)}
                          // 👈 INYECTAMOS LA CLASE CONDICIONAL DE TU HOJA DE ESTILOS Module
                          className={`${styles.tableRow} ${esDerivada ? styles.derivadaRow : ''}`}
                        >
                          <td>
                            <div className={styles.pacienteInfo}>
                              <div className={styles.pacienteNombre}>{p.nombre}</div>
                              <div className={styles.pacienteSub}>
                                <Phone className="w-3 h-3 text-emerald-600" /> {p.telefono}
                              </div>
                            </div>
                          </td>
                          <td className={classesForStyle({ color: '#475569' })}>
                            {p.dni ? Number(p.dni).toLocaleString('es-AR') : "-"}
                          </td>
                          <td className={styles.fppCell}>
                            <div>{p.fpp ? new Date(p.fpp).toLocaleDateString('es-AR') : "-"}</div>
                            {vistaFppCumplida && p.dias_fpp_cumplida !== undefined && (
                              <div className={classesForStyle({ fontSize: '0.75rem', color: '#B45309', fontWeight: 600 })}>
                                Hace {p.dias_fpp_cumplida}d
                              </div>
                            )}
                          </td>
                          <td className={classesForStyle({ color: '#475569', textAlign: 'center' })}>
                            {vistaFppCumplida || (p.dias_fpp_cumplida && p.dias_fpp_cumplida > 0)
                              ? "> 40s"
                              : p.eg_actual
                                ? `${p.eg_actual}s`
                                : "-"}
                          </td>
                          <td>
                            <div className={classesForStyle({ display: 'flex', flexDirection: 'column', gap: '4px' })}>
                              <span className={classesForStyle({ color: '#475569', fontWeight: 500 })}>
                                {p.ult_control ? new Date(p.ult_control).toLocaleDateString('es-AR') : "-"}
                              </span>
                              <div>
                                <span className={getSemaforoControlClass(p.dias)}>
                                  {p.dias === 999 ? "S/D" : `${p.dias} días`}
                                </span>
                              </div>
                            </div>
                          </td>

                          <td>
                            <div className={classesForStyle({ display: 'flex', flexDirection: 'column', gap: '4px' })}>
                              <span className={classesForStyle({ color: '#475569', fontWeight: 500 })}>
                                {p.fecha_ultimo_contacto
                                  ? new Date(p.fecha_ultimo_contacto).toLocaleDateString('es-AR')
                                  : "-"}
                              </span>
                              <div className={styles.semaforoWrapper}>
                                <span className={getSemaforoContactoClass(diasSC)}>
                                  {diasSC === 999
                                    ? "S/D"
                                    : diasSC <= 0
                                      ? "Hoy"       // 👈 Si es 0 o menor por algún desajuste, muestra Hoy
                                      : diasSC === 1
                                        ? "Ayer"      // 👈 Si es 1, muestra Ayer
                                        : `${diasSC} días`
                                  }
                                </span>
                              </div>
                            </div>
                          </td>

                          {/* 👈 NUEVA CELDA: DATOS DEL TURNO Y SU SEMÁFORO INVERTIDO */}
                          <td>
                            <div className={classesForStyle({ display: 'flex', flexDirection: 'column', gap: '4px' })}>
                              <span className={classesForStyle({ color: '#475569', fontWeight: 500 })}>
                                {p.fecha_proximo_turno ? new Date(p.fecha_proximo_turno).toLocaleDateString('es-AR') : "-"}
                              </span>
                              <div>
                                <span className={getSemaforoTurnoClass(p.dias_para_turno)}>
                                  {p.dias_para_turno === 999
                                    ? "Sin Turno"
                                    : p.dias_para_turno === 0
                                      ? "Hoy"
                                      : p.dias_para_turno === 1
                                        ? "Mañana"
                                        : `En ${p.dias_para_turno} días`
                                  }
                                </span>
                              </div>
                            </div>
                          </td>

                          {/* 🌟 NUEVO: Celdas de datos clínicas exclusivas para rol Maternidad */}
                          {verColumnasAmpliadas && (
                            <>
                              <td className={classesForStyle({ color: '#475569', fontSize: '0.85rem', maxWidth: '180px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' })} title={p.observaciones_riesgo}>
                                {p.observaciones_riesgo}
                              </td>
                              <td className={classesForStyle({ color: '#475569', fontSize: '0.85rem' })}>{p.nombre_establecimiento}</td>
                              <td className={classesForStyle({ color: '#475569', fontSize: '0.85rem' })}>{p.nombre_centro_derivado || "-"}</td>
                              <td className={classesForStyle({ color: '#475569', fontSize: '0.85rem', whiteSpace: 'nowrap' })}>{p.fecha_derivacion}</td>
                              <td className={classesForStyle({ color: '#475569', fontSize: '0.85rem', maxWidth: '200px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' })} title={p.motivo_diagnostico_derivacion}>
                                {p.motivo_diagnostico_derivacion}
                              </td>
                              <td className={classesForStyle({ color: '#475569', fontSize: '0.85rem', whiteSpace: 'nowrap' })}>{p.medico_deriva}</td>
                              <td className={classesForStyle({ color: '#475569', fontSize: '0.85rem', whiteSpace: 'nowrap' })}>{p.medico_recibe}</td>
                            </>
                          )}

                          <td className={styles.tableTd}>
                            <span className={styles.fuenteBadge}>
                              {p.fuente_principal === 'sumar'
                                ? 'SUMAR'
                                : p.fuente_principal === 'v_embarazosdw'
                                  ? 'POF'
                                  : p.fuente_principal}
                            </span>
                          </td>
                          <td className={styles.tableTd}>
                            {p.cobertura === 'Pública Exclusiva' ? (
                              <span className={styles.badgeCoberturaPublica}>Pública Exclusiva</span>
                            ) : p.cobertura === 'S/D' ? (
                              <span className={styles.coberturaSd}>-</span>
                            ) : (
                              <span className={styles.coberturaObraSocial} title={p.cobertura}>{p.cobertura}</span>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  ) : (
                    <tr>
                      <td colSpan={tableColumnCount} className={classesForStyle({ textAlign: 'center', padding: '3rem', color: '#64748b' })}>
                        <AlertCircle className="w-8 h-8 text-orange-400 mx-auto mb-2" />
                        No se encontraron registros para estos filtros.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </main>


        </div>

      </div>

      {/* Modal de Contacto */}
      {selectedPaciente && (
        <RegistroContactoModal
          paciente={selectedPaciente}
          onClose={() => setSelectedPaciente(null)}
          onSuccess={() => {
            setSelectedPaciente(null);
            fetchPacientes();
          }}
        />
      )}
    </>
  );
}

export default function SeguimientoPage() {
  return (
    <Suspense fallback={<div className={styles.container} aria-busy="true">Cargando seguimiento…</div>}>
      <SeguimientoPageContent />
    </Suspense>
  );
}
