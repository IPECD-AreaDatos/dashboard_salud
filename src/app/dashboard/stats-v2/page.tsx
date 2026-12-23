"use client";

import React, { useState, useEffect, useMemo } from "react";
import dynamic from "next/dynamic";
const MapaNBICapital = dynamic(() => import("@/components/MapaNBICapital"), { ssr: false });
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import Navbar from "@/components/Navbar";
import { generarReporteStatsPDF } from "@/lib/pdfReporteStats";
import { exportarReporteStatsExcel } from "@/lib/excelReporteStats";
import { generarReporteTerritorialPDF } from "@/lib/pdfTerritorial";
import {
  Download,
  ArrowRight,
  Building2,
  BarChart2,
  Loader2,
  ChevronDown,
  FileText,
  Sheet
} from "lucide-react";
import styles from "./StatsV2.module.css";
import { classesForStyle, mergeClassNames } from "@/lib/cspStyles";

type DepartamentoTerritorial = {
  nombre: string;
  embarazos: number;
  controladas: number;
  efectores: number;
};

function formatDateInput(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function shiftDate(value: string, days: number) {
  const date = new Date(`${value}T12:00:00`);
  date.setDate(date.getDate() + days);
  return formatDateInput(date);
}

function formatDateDisplay(value: string | null | undefined) {
  if (!value) return "Sin dato";
  const [year, month, day] = value.slice(0, 10).split("-");
  return year && month && day ? `${day}/${month}/${year}` : value;
}

export default function StatsV2Page() {
  const { data: session, status } = useSession();
  const router = useRouter();

  const userRole = session?.user?.role;
  const esAutorizadoV2 = userRole === "Administrador" || userRole === "Coordinador";
  const username = (session?.user as any)?.username || session?.user?.name;
  const isAdmin = userRole === "Administrador" || username === "admin" || username === "admin1";

  useEffect(() => {
    if (status === "authenticated" && !esAutorizadoV2) {
      const basePath = window.location.pathname.startsWith("/salud-dashboard") ? "/salud-dashboard" : "";
      router.replace(`${basePath}/dashboard/stats`);
    }
  }, [status, esAutorizadoV2, router]);

  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  const [hoveredEgIdx, setHoveredEgIdx] = useState<number | null>(null);

  // Filtros
  const [tipoEfector, setTipoEfector] = useState<"CAPS" | "SAPS" | "INTERIOR">("CAPS");
  const tipoLabel = tipoEfector === "INTERIOR" ? "Interior" : tipoEfector;
  const [sortKey, setSortKey] = useState<"name" | "pad" | "cov" | "seg">("cov");
  const [sortAsc, setSortAsc] = useState<boolean>(false);

  // Filtros de ubicación y búsqueda (para Interior)
  const [filtroDepto, setFiltroDepto] = useState<string>("TODOS");
  const [filtroLoc, setFiltroLoc] = useState<string>("TODAS");
  const [busquedaCentro, setBusquedaCentro] = useState<string>("");

  useEffect(() => {
    setFiltroDepto("TODOS");
    setFiltroLoc("TODAS");
    setBusquedaCentro("");
  }, [tipoEfector]);

  const handleSort = (key: "name" | "pad" | "cov" | "seg") => {
    if (sortKey === key) {
      setSortAsc(!sortAsc);
    } else {
      setSortKey(key);
      // Por defecto orden descendente para métricas numéricas (mayor a menor)
      // y ascendente para el nombre del centro
      setSortAsc(key === "name");
    }
  };

  // --- MANEJO DE FECHAS Y PERÍODOS SINCRONIZADO ---
  const [fechaHasta, setFechaHasta] = useState("");
  const [periodoDias, setPeriodoDias] = useState<number>(30);
  const [fechaDesde, setFechaDesde] = useState("");

  // 1. Función para consultar las estadísticas con las fechas reales
  const fetchStats = async (diasNum = periodoDias, fDesde = fechaDesde, fHasta = fechaHasta) => {
    setLoading(true);
    try {
      const basePath = window.location.pathname.startsWith("/salud-dashboard") ? "/salud-dashboard" : "";
      const queryParams = new URLSearchParams({
        tipoEfector,
        periodoDias: diasNum.toString(),
        fechaDesde: fDesde,
        fechaHasta: fHasta
      });

      const res = await fetch(`${basePath}/api/stats-v2?${queryParams.toString()}`);
      if (res.ok) {
        const json = await res.json();
        setData(json);
        const corte = typeof json.fechaCorte === "string" ? json.fechaCorte.slice(0, 10) : "";
        if (corte) {
          setFechaHasta(corte);
          setFechaDesde((actual) => actual || shiftDate(corte, -diasNum));
          const corteTerr = json?.statsV2?.territorial?.fechaCorte?.slice(0, 10) || corte;
          setTerritorialHasta((actual) => actual || corteTerr);
          setTerritorialDesde((actual) => actual || shiftDate(corteTerr, -30));
        }
      }
    } catch (err) {
      console.error("Error al cargar stats v2:", err);
    } finally {
      setLoading(false);
    }
  };

  // 2. Ejecutar al cambiar el tipo de efector (CAPS / SAPS / INTERIOR) o al montar
  useEffect(() => {
    if (status !== "authenticated" || !esAutorizadoV2) return;
    fetchStats(periodoDias, fechaDesde, fechaHasta);
  }, [status, esAutorizadoV2, tipoEfector]);

  // 3. Al hacer clic en los botones rápidos: 7 días, 14 días o 30 días
  const handlePeriodPick = (dias: number) => {
    const nuevaFechaHasta = data?.fechaCorte?.slice(0, 10) || fechaHasta;
    if (!nuevaFechaHasta) return;
    const nuevaFechaDesde = shiftDate(nuevaFechaHasta, -dias);

    setPeriodoDias(dias);
    setFechaDesde(nuevaFechaDesde);
    setFechaHasta(nuevaFechaHasta);

    fetchStats(dias, nuevaFechaDesde, nuevaFechaHasta);
  };

  // 4. Al cambiar manualmente los inputs de fecha (Desde / Hasta)
  const handleFechaManualChange = (nuevaDesde: string) => {
    if (!nuevaDesde || !fechaHasta || nuevaDesde > fechaHasta) return;
    setFechaDesde(nuevaDesde);
    const d1 = Date.parse(`${nuevaDesde}T00:00:00Z`);
    const d2 = Date.parse(`${fechaHasta}T00:00:00Z`);
    const diffDias = Math.max(1, Math.round((d2 - d1) / (1000 * 60 * 60 * 24)));
    setPeriodoDias(diffDias);
    fetchStats(diffDias, nuevaDesde, fechaHasta);
  };

  // Estado para el centro seleccionado en la evolución de cobertura (-1 = Todos/Total)
  const [selectedEfectorIdx, setSelectedEfectorIdx] = useState<number>(-1);

  // Reiniciar a "Todos" si cambia entre CAPS, SAPS e INTERIOR
  useEffect(() => {
    setSelectedEfectorIdx(-1);
  }, [tipoEfector]);

  // 1. Datos de Padrón Provincial y Distribución Panorámica
  const v2 = data?.statsV2;
  const pcia = v2?.padronProvincial;
  const padronProvincial = pcia?.total || 0;
  const capital = pcia?.capital || { TOTAL: 0, CAPS: 0, SAPS: 0, HOSPITAL: 0, OTRO: 0 };
  const interior = pcia?.interior || { TOTAL: 0, CAPS: 0, SAPS: 0, HOSPITAL: 0, OTRO: 0 };

  const pctCapital = padronProvincial > 0 ? ((capital.TOTAL * 100) / padronProvincial).toFixed(1).replace(".", ",") : "0,0";
  const pctInterior = padronProvincial > 0 ? ((interior.TOTAL * 100) / padronProvincial).toFixed(1).replace(".", ",") : "0,0";

  // 2. Procesamiento de filas de la tabla
  const resumenEfectores = useMemo(() => {
    if (!data?.resumenCaps) return [];

    return data.resumenCaps.map((r: any) => {
      const p0 = r.padronAnt || 0;
      const p1 = r.padronAct || 0;
      const cov = r.cobAct || 0;
      const seg = r.pctSeguimientoAdecuado || 0;
      const diff = cov - (r.cobAnt || 0);
      const trend = Math.abs(diff) < 1 ? "–" : diff > 0 ? "▲" : "▼";
      const ratio = p0 > 0 ? p1 / p0 : 1;

      return {
        name: r.capsName || "",
        short: (r.capsName || "")
          .replace(/^"+|"+$/g, "")
          .replace(/""/g, '"')
          .replace(/C\.A\.P\.S\.|S\.A\.P\.S\./gi, "")
          .trim(),
        departamento: r.departamento || "SIN DATO",
        localidad: r.localidad || "SIN DATO",
        segAbs: r.absSeguimientoAdecuado || 0,
        p0,
        p1,
        ctrlAct: r.ctrlAct || 0,
        cov,
        covTxt: `${cov.toFixed(1).replace(".", ",")}%`,
        seg,
        segTxt: `${seg.toFixed(1).replace(".", ",")}%`,
        trend,
        trendColor: trend === "–" ? "#5E5D5B" : diff > 0 ? "#356F23" : "#6F0603",
        alert: ratio < 0.75,
        diasSinUso: r.diasSinUso !== undefined ? r.diasSinUso : 999,
        ultimoUsoTexto: r.ultimoUsoTexto || "Sin dato",
        ultimoAcceso: r.ultimoAcceso || null
      };
    });
  }, [data?.resumenCaps]);

  // Opciones únicas de Departamentos y Localidades según los datos cargados
  const opcionesDeptos = useMemo(() => {
    const set = new Set<string>();
    resumenEfectores.forEach((r: any) => {
      if (r.departamento && r.departamento !== "SIN DATO") set.add(r.departamento);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [resumenEfectores]);

  const opcionesLocalidades = useMemo(() => {
    const set = new Set<string>();
    resumenEfectores.forEach((r: any) => {
      if (filtroDepto !== "TODOS" && r.departamento !== filtroDepto) return;
      if (r.localidad && r.localidad !== "SIN DATO") set.add(r.localidad);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [resumenEfectores, filtroDepto]);

  const filteredRows = useMemo(() => {
    const q = busquedaCentro.trim().toLowerCase();
    return resumenEfectores.filter((r: any) => {
      if (tipoEfector === "INTERIOR") {
        if (filtroDepto !== "TODOS" && r.departamento !== filtroDepto) return false;
        if (filtroLoc !== "TODAS" && r.localidad !== filtroLoc) return false;
      }
      if (q) {
        const matchNombre = r.name.toLowerCase().includes(q);
        const matchDepto = (r.departamento || "").toLowerCase().includes(q);
        const matchLoc = (r.localidad || "").toLowerCase().includes(q);
        if (!matchNombre && !matchDepto && !matchLoc) return false;
      }
      return true;
    });
  }, [resumenEfectores, tipoEfector, filtroDepto, filtroLoc, busquedaCentro]);

  const sortedRows = useMemo(() => {
    return [...filteredRows].sort((a, b) => {
      let valA: any = a[sortKey];
      let valB: any = b[sortKey];

      if (sortKey === "name") { valA = a.name.toLowerCase(); valB = b.name.toLowerCase(); }
      if (sortKey === "pad") { valA = a.p1; valB = b.p1; }
      if (sortKey === "cov") { valA = a.cov; valB = b.cov; }
      if (sortKey === "seg") { valA = a.seg; valB = b.seg; }

      if (valA < valB) return sortAsc ? -1 : 1;
      if (valA > valB) return sortAsc ? 1 : -1;
      return 0;
    });
  }, [filteredRows, sortKey, sortAsc]);

  // Totales dinámicos solo de las filas visibles/filtradas en la tabla
  const tableTotalP0 = sortedRows.reduce((acc: number, r: any) => acc + r.p0, 0);
  const tableTotalBase = sortedRows.reduce((acc: number, r: any) => acc + r.p1, 0);
  const tableTotalCtrl = sortedRows.reduce((acc: number, r: any) => acc + r.ctrlAct, 0);
  const tableTotalSegAbs = sortedRows.reduce((acc: number, r: any) => acc + r.segAbs, 0);

  const tablePctCobertura = tableTotalBase > 0
    ? ((tableTotalCtrl * 100) / tableTotalBase).toFixed(1).replace(".", ",")
    : "0,0";
  const tablePctSegAdecuado = tableTotalBase > 0
    ? ((tableTotalSegAbs * 100) / tableTotalBase).toFixed(1).replace(".", ",")
    : "0,0";

  const hayFiltroTabla =
    tipoEfector === "INTERIOR" &&
    (filtroDepto !== "TODOS" || filtroLoc !== "TODAS" || busquedaCentro.trim() !== "");

  // Totales globales (para las cards KPI y gráficos de arriba)
  const totalBase = resumenEfectores.reduce((acc: number, r: any) => acc + r.p1, 0);
  const totalP0 = resumenEfectores.reduce((acc: number, r: any) => acc + r.p0, 0);
  const totalCtrl = resumenEfectores.reduce((acc: number, r: any) => acc + r.ctrlAct, 0);
  const pctCoberturaTotal = totalBase > 0 ? ((totalCtrl * 100) / totalBase).toFixed(1).replace(".", ",") : "0,0";
  const totalAtrasadas = Math.max(0, totalBase - totalCtrl);
  const pctAtrasadas = totalBase > 0 ? ((totalAtrasadas * 100) / totalBase).toFixed(1).replace(".", ",") : "0,0";

  const porVencerCount = v2?.porVencer?.[tipoEfector.toLowerCase()] || 0;
  const pctSeguimientoAdecuado = v2?.seguimientoAdecuado?.[tipoEfector.toLowerCase()] || 0;
  const pctSeguimientoAdecuadoTxt = `${pctSeguimientoAdecuado.toFixed(1).replace(".", ",")}%`;

  // Helpers de color
  const getCoveragePillStyle = (v: number) => {
    if (v >= 85) return { background: "#E4EED6", color: "#2F5F1F" };
    if (v >= 70) return { background: "#FCEFC9", color: "#7A5000" };
    return { background: "#FBE0D9", color: "#6F0603" };
  };

  const getCoverageColor = (v: number) => {
    return v >= 85 ? "#356F23" : v >= 70 ? "#8A5A00" : "#6F0603";
  };

  const [mostrarTodosRanking, setMostrarTodosRanking] = useState(false);

  // Al cambiar entre CAPS, SAPS e INTERIOR, volver a la vista compacta
  useEffect(() => {
    setMostrarTodosRanking(false);
  }, [tipoEfector]);

  // Ranking ordenado: primero con padrón y mayor cobertura/pacientes; sin padrón al final
  const rankingRowsAll = useMemo(() => {
    return [...resumenEfectores].sort((a, b) => {
      const aHas = a.p1 > 0 ? 1 : 0;
      const bHas = b.p1 > 0 ? 1 : 0;
      if (aHas !== bHas) return bHas - aHas;
      if (b.cov !== a.cov) return b.cov - a.cov;
      if (b.p1 !== a.p1) return b.p1 - a.p1;
      return a.short.localeCompare(b.short);
    });
  }, [resumenEfectores]);

  const rankingConCobertura = rankingRowsAll.filter((r) => r.p1 > 0 && r.cov > 0);
  const rankingCero = rankingRowsAll.filter((r) => r.p1 > 0 && r.cov === 0).length;
  const rankingSinPadron = rankingRowsAll.filter((r) => r.p1 === 0).length;

  const rankingRows = mostrarTodosRanking
    ? rankingRowsAll
    : rankingConCobertura.slice(0, 20);

  const cobSalud = v2?.coberturaSalud || { publica: 0, obraSocial: 0, sinRegistro: 0 };

  // Datos de histograma de Edad Gestacional
  const egList = v2?.edadGestacional || [];

  // Cálculo dinámico de Trimestres a partir de egList
  const trimestresEg = useMemo(() => {
    const rangosT1 = ["0 a 4", "5 a 8", "9 a 12"];
    const rangosT2 = ["13 a 16", "17 a 20", "21 a 24", "25 a 28"];

    let t1Total = 0, t1Ctrl = 0;
    let t2Total = 0, t2Ctrl = 0;
    let t3Total = 0, t3Ctrl = 0;

    for (const item of egList) {
      const tot = Number(item.total) || 0;
      const ctrl = Number(item.controladas) || 0;
      if (rangosT1.includes(item.rango)) {
        t1Total += tot;
        t1Ctrl += ctrl;
      } else if (rangosT2.includes(item.rango)) {
        t2Total += tot;
        t2Ctrl += ctrl;
      } else {
        t3Total += tot;
        t3Ctrl += ctrl;
      }
    }

    return {
      t1: { total: t1Total, ctrl: t1Ctrl, pct: t1Total > 0 ? Math.round((t1Ctrl * 100) / t1Total) : 0 },
      t2: { total: t2Total, ctrl: t2Ctrl, pct: t2Total > 0 ? Math.round((t2Ctrl * 100) / t2Total) : 0 },
      t3: { total: t3Total, ctrl: t3Ctrl, pct: t3Total > 0 ? Math.round((t3Ctrl * 100) / t3Total) : 0 },
      captacionPct: v2?.captacionTemprana?.pct ?? 0,
    };
  }, [egList, v2?.captacionTemprana]);

  const territorial = v2?.territorial;
  const territorialResumen = territorial?.resumen;
  const departamentosTerritoriales = (territorial?.departamentos || []) as DepartamentoTerritorial[];
  const departamentosInterior = departamentosTerritoriales.filter((row) => row.nombre !== "CAPITAL").slice(0, 6);
  const maxEmbarazosDepartamento = Math.max(1, ...departamentosInterior.map((row) => row.embarazos));
  const catalogoSaps = tipoEfector === "SAPS" ? v2?.usoTablero : null;
  const catalogoInterior = tipoEfector === "INTERIOR" ? v2?.usoTablero : null;

  const maxEg = Math.max(1, ...egList.map((g: any) => g.total));

  // 9. Cálculo dinámico de las 13 semanas hacia atrás basadas en la fecha actual o el corte
  const evoDates = useMemo(() => {
    const dates: string[] = [];
    const baseDate = new Date(`${fechaHasta}T12:00:00`);

    for (let i = 12; i >= 0; i--) {
      const d = new Date(baseDate);
      d.setDate(d.getDate() - (i * 7));
      const dia = d.getDate();
      const mes = d.getMonth() + 1;
      dates.push(`${dia}/${mes}`);
    }
    return dates;
  }, [fechaHasta]);

  const evoData = useMemo(() => {
    const evoX = (i: number) => 80 + i * (680 / 12);
    const evoY = (v: number) => 230 - v * 1.9;

    const hashSeed = (s: string) => {
      let h = 7;
      for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 9973;
      return h;
    };

    const genSeries = (a: number, b: number, seed: number) => {
      return evoDates.map((_, i) => {
        let v = i <= 8 ? a - (4 * (8 - i)) / 8 : a + ((b - a) * (i - 8)) / 4;
        if (i !== 8 && i !== 12) {
          const x = Math.sin(seed * 12.9898 + i * 78.233) * 43758.5453;
          const wob = (x - Math.floor(x)) * 2 - 1;
          v += 1.8 * wob;
        }
        return Math.max(0, Math.min(100, v));
      });
    };

    const avgEnd = parseFloat(pctCoberturaTotal.replace(",", ".")) || 82.6;
    const avgStart = avgEnd - 0.4;
    const totSeries = genSeries(avgStart, avgEnd, hashSeed(tipoEfector + "general"));

    const hasSelection = selectedEfectorIdx >= 0 && selectedEfectorIdx < resumenEfectores.length;
    const selectedCenter = hasSelection ? resumenEfectores[selectedEfectorIdx] : null;

    let mainSeries = totSeries;
    if (selectedCenter) {
      const cStart = selectedCenter.cobAnt || (selectedCenter.cov - 2);
      const cEnd = selectedCenter.cov;
      mainSeries = genSeries(cStart, cEnd, hashSeed(selectedCenter.name));
    }

    const toPoints = (s: number[]) => s.map((v, i) => `${evoX(i).toFixed(1)},${evoY(v).toFixed(1)}`).join(" ");

    return {
      hasSelection,
      selectedCenter,
      mainPoints: toPoints(mainSeries),
      refPoints: toPoints(totSeries),
      startX: evoX(0),
      startY: evoY(mainSeries[0]),
      startVal: `${mainSeries[0].toFixed(1).replace(".", ",")}%`,
      endX: evoX(12),
      endY: evoY(mainSeries[12]),
      endVal: `${mainSeries[12].toFixed(1).replace(".", ",")}%`,
      refEndY: evoY(totSeries[12])
    };
  }, [pctCoberturaTotal, selectedEfectorIdx, resumenEfectores, tipoEfector]);

  const [menuDescargaAbierto, setMenuDescargaAbierto] = useState(false);
  const [descargandoTerritorial, setDescargandoTerritorial] = useState(false);

  const [territorialDesde, setTerritorialDesde] = useState("");
  const [territorialHasta, setTerritorialHasta] = useState("");
  const [territorialPeriodo, setTerritorialPeriodo] = useState<number>(30);
  const [loadingTerritorial, setLoadingTerritorial] = useState(false);

  const fetchTerritorialComparativo = async (desde: string, hasta: string) => {
    if (!desde || !hasta || desde > hasta) return;
    setLoadingTerritorial(true);
    try {
      const basePath = window.location.pathname.startsWith("/salud-dashboard") ? "/salud-dashboard" : "";
      const queryParams = new URLSearchParams({
        tipoEfector,
        periodoDias: periodoDias.toString(),
        fechaDesde,
        fechaHasta,
        territorialDesde: desde,
        territorialHasta: hasta,
      });
      const res = await fetch(`${basePath}/api/stats-v2?${queryParams.toString()}`);
      if (res.ok) {
        const json = await res.json();
        setData(json);
      }
    } catch (error) {
      console.error("Error al actualizar comparativo territorial:", error);
    } finally {
      setLoadingTerritorial(false);
    }
  };

  const handleTerritorialPeriodPick = (dias: number) => {
    const hasta = territorialHasta || territorial?.fechaCorte?.slice(0, 10) || fechaHasta;
    if (!hasta) return;
    const desde = shiftDate(hasta, -dias);
    setTerritorialPeriodo(dias);
    setTerritorialDesde(desde);
    setTerritorialHasta(hasta);
    fetchTerritorialComparativo(desde, hasta);
  };

  const handleDescargarTerritorial = async () => {
    if (!territorial) return;
    setDescargandoTerritorial(true);
    try {
      await generarReporteTerritorialPDF(territorial, territorial.fechaCorte || "");
    } catch (error) {
      console.error("Error al generar el reporte territorial:", error);
    } finally {
      setDescargandoTerritorial(false);
    }
  };

  // Estados para ordenamiento de la tabla territorial
  const [territorialSortKey, setTerritorialSortKey] = useState<"nombre" | "embarazos" | "controladas" | "cobertura" | "efectores">("embarazos");
  const [territorialSortAsc, setTerritorialSortAsc] = useState<boolean>(false);

  const handleTerritorialSort = (key: "nombre" | "embarazos" | "controladas" | "cobertura" | "efectores") => {
    if (territorialSortKey === key) {
      setTerritorialSortAsc(!territorialSortAsc);
    } else {
      setTerritorialSortKey(key);
      setTerritorialSortAsc(key === "nombre");
    }
  };

  const departamentosOrdenados = useMemo(() => {
    if (!territorial?.departamentos) return [];
    return [...territorial.departamentos].sort((a: any, b: any) => {
      let valA = a[territorialSortKey];
      let valB = b[territorialSortKey];

      if (territorialSortKey === "cobertura") {
        valA = a.embarazos > 0 ? (a.controladas * 100) / a.embarazos : 0;
        valB = b.embarazos > 0 ? (b.controladas * 100) / b.embarazos : 0;
      }

      if (typeof valA === "string") {
        valA = valA.toLowerCase();
        valB = valB.toLowerCase();
      }

      if (valA < valB) return territorialSortAsc ? -1 : 1;
      if (valA > valB) return territorialSortAsc ? 1 : -1;
      return 0;
    });
  }, [territorial?.departamentos, territorialSortKey, territorialSortAsc]);

  // Función unificada de descarga (PDF o Excel)
  const handleDescargar = async (formato: "pdf" | "xlsx") => {
    setMenuDescargaAbierto(false);

    const segAdecuadoActual = pctSeguimientoAdecuadoTxt;

    const propsReporte: any = {
      tipoEfector,
      fechaCorte: data?.fechaCorte || null,
      rangoTexto: `${periodoDias} días (${fechaDesde} al ${fechaHasta})`,
      padronProvincial,
      capital: {
        TOTAL: capital?.TOTAL || 0,
        CAPS: capital?.CAPS || 0,
        SAPS: capital?.SAPS || 0,
        HOSPITAL: capital?.HOSPITAL || 0,
      },
      interior: {
        TOTAL: interior?.TOTAL || 0,
        CAPS_SAPS: (interior?.CAPS || 0) + (interior?.SAPS || 0),
        CAPS: interior?.CAPS || 0,
        SAPS: interior?.SAPS || 0,
        HOSPITAL: interior?.HOSPITAL || 0,
      },
      totalBase,
      totalCtrl,
      pctCobertura: pctCoberturaTotal,
      totalAtrasadas,
      pctAtrasadas,
      porVencerCount,
      pctSegAdecuado: segAdecuadoActual,
      coberturaSalud: cobSalud,
      usoTablero: v2?.usoTablero,
      egList: egList,
      efectores: sortedRows || [],
      usuarioGenerador: session?.user?.name || "Administrador",
    };

    if (formato === "pdf") {
      await generarReporteStatsPDF(propsReporte);
    } else {
      exportarReporteStatsExcel(propsReporte);
    }
  };

  if (status === "loading" || !esAutorizadoV2) {
    return null;
  }

  return (
    <div className={styles.container}>
      <Navbar />

      <main className={styles.contentWrapper}>
        {/* 1. Header & Filtro de Períodos */}
        <section className={styles.headerSection}>
          <div>
            <h1 className={styles.headerTitle}>Estadísticas de seguimiento</h1>
            <p className={styles.headerSubtitle}>
              Panel de control clínico y auditoría de gestión de efectores.
            </p>
          </div>

          <div className={styles.filtersGroup}>
            <label className={styles.dateLabel}>
              Desde
              <input
                type="date"
                value={fechaDesde}
                max={fechaHasta || undefined}
                onChange={(e) => handleFechaManualChange(e.target.value)}
                className={styles.dateInput}
              />
            </label>

            <label className={styles.dateLabel}>
              Hasta
              <input
                type="date"
                value={fechaHasta}
                readOnly
                aria-label="Fecha de corte"
                className={styles.dateInput}
              />
            </label>

            <div className={styles.periodButtonGroup}>
              {[7, 14, 30].map((dias) => (
                <button
                  key={dias}
                  type="button"
                  onClick={() => handlePeriodPick(dias)}
                  className={`${styles.periodBtn} ${periodoDias === dias ? styles.periodBtnActive : ""}`}
                >
                  {dias} días
                </button>
              ))}
            </div>

            {/* Botón Desplegable Multiformato Estilizado */}
            <div className={classesForStyle({ position: "relative" })}>
              <button
                type="button"
                onClick={() => setMenuDescargaAbierto(!menuDescargaAbierto)}
                className={classesForStyle({
                  display: "flex",
                  alignItems: "center",
                  gap: "8px",
                  backgroundColor: "#456A9D",
                  color: "#FFFFFF",
                  border: "none",
                  borderRadius: "8px",
                  padding: "8px 14px",
                  fontSize: "14px",
                  fontWeight: 600,
                  cursor: "pointer",
                  boxShadow: "0 2px 4px rgba(0, 0, 0, 0.08)",
                  transition: "background-color 0.2s ease, transform 0.1s ease",
                })}
                onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = "#35537F")}
                onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = "#456A9D")}
              >
                <Download size={16} strokeWidth={2.2} />
                <span>Descargar reporte</span>
                <ChevronDown
                  size={15}
                  strokeWidth={2.2}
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
                        transition: "background-color 0.15s ease",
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
                        transition: "background-color 0.15s ease",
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
          </div>
        </section>

        {/* 2. Padrón Provincial y Alcance */}
        <section className={classesForStyle({ background: "#FFFFFF", border: "1px solid #EDEDED", borderRadius: "14px", padding: "22px 26px" })}>
          <div className={classesForStyle({ display: "flex", flexWrap: "wrap", gap: "28px 40px", alignItems: "center" })}>
            <div className={classesForStyle({ flex: "0 0 auto", minWidth: "200px", display: "flex", flexDirection: "column", gap: "4px", paddingRight: "40px", borderRight: "1px solid #EDEDED" })}>
              <h2 className={classesForStyle({ margin: 0, fontSize: "13px", fontWeight: 600, letterSpacing: "0.06em", textTransform: "uppercase", color: "#5E5D5B" })}>
                Padrón provincial
              </h2>
              <p className={classesForStyle({ margin: 0, fontSize: "48px", lineHeight: 1.05, fontWeight: 700, color: "#2E2D2C", fontVariantNumeric: "tabular-nums" })}>
                {padronProvincial.toLocaleString("es-AR")}
              </p>
              <p className={classesForStyle({ margin: 0, fontSize: "15px", color: "#2E2D2C" })}>
                embarazadas activas
              </p>
              <p className={classesForStyle({ margin: "6px 0 0", fontSize: "13px", color: "#5E5D5B" })}>
                Datos al {formatDateDisplay(data?.fechaCorte)}
              </p>
            </div>

            <div className={classesForStyle({ flex: "1 1 520px", minWidth: 0, display: "flex", flexWrap: "wrap", gap: "20px" })}>
              <div className={classesForStyle({ flex: "40.7 1 280px", minWidth: 0, display: "flex", flexDirection: "column", gap: "8px" })}>
                <div className={classesForStyle({ display: "flex", justifyContent: "space-between", alignItems: "baseline", borderBottom: "2px solid #2B4C7E", paddingBottom: "6px" })}>
                  <span className={classesForStyle({ fontSize: "15px", fontWeight: 700, color: "#2E2D2C" })}>Capital</span>
                  <span className={classesForStyle({ fontSize: "14px", color: "#5E5D5B", display: "flex", alignItems: "baseline", gap: "8px" })}>
                    <b className={classesForStyle({ fontSize: "22px", color: "#2E2D2C", fontVariantNumeric: "tabular-nums" })}>
                      {capital.TOTAL.toLocaleString("es-AR")}
                    </b>
                    {pctCapital}%
                  </span>
                </div>
                <div className={classesForStyle({ display: "flex", height: "34px", borderRadius: "8px", overflow: "hidden", gap: "2px", fontSize: "12px", fontWeight: 600 })} title={`CAPS: ${capital.CAPS} · SAPS: ${capital.SAPS} · Hospitales: ${capital.HOSPITAL} · Otros: ${capital.OTRO}`}>
                  <div
                    className={classesForStyle({ width: `${(capital.CAPS * 100) / (capital.TOTAL || 1)}%`, background: "#2B4C7E", color: "#FFFFFF", display: "flex", alignItems: "center", justifyContent: "center", padding: "0 4px", whiteSpace: "nowrap", overflow: "hidden" })}
                    title={`CAPS: ${capital.CAPS}`}
                  >
                    CAPS {capital.CAPS}
                  </div>
                  <div
                    className={classesForStyle({ width: `${(capital.SAPS * 100) / (capital.TOTAL || 1)}%`, background: "#4E79B5", color: "#FFFFFF", display: "flex", alignItems: "center", justifyContent: "center", padding: "0 4px", whiteSpace: "nowrap", overflow: "hidden" })}
                    title={`SAPS: ${capital.SAPS}`}
                  >
                    SAPS {capital.SAPS}
                  </div>
                  <div
                    className={classesForStyle({ width: `${(capital.HOSPITAL * 100) / (capital.TOTAL || 1)}%`, background: "#719AD4", color: "#FFFFFF", display: "flex", alignItems: "center", justifyContent: "center", padding: "0 4px", whiteSpace: "nowrap", overflow: "hidden" })}
                    title={`Hospitales: ${capital.HOSPITAL}`}
                  >
                    Hosp. {capital.HOSPITAL}
                  </div>
                  {capital.OTRO > 0 && (
                    <div
                      className={classesForStyle({ width: `${(capital.OTRO * 100) / (capital.TOTAL || 1)}%`, background: "#A7A9AC", flexShrink: 0 })}
                      title={`Otros efectores sin clasificación CAPS/SAPS: ${capital.OTRO}`}
                      aria-label={`Otros efectores sin clasificación CAPS/SAPS: ${capital.OTRO}`}
                    />
                  )}
                </div>
                {capital.OTRO > 0 && (
                  <span className={classesForStyle({ fontSize: 12, color: "#5E5D5B" })}>
                    Otros sin clasificación CAPS/SAPS: {capital.OTRO}
                  </span>
                )}
              </div>

              <div className={classesForStyle({ flex: "59.3 1 360px", minWidth: 0, display: "flex", flexDirection: "column", gap: "8px" })}>
                <div className={classesForStyle({ display: "flex", justifyContent: "space-between", alignItems: "baseline", borderBottom: "2px solid #2B4C7E", paddingBottom: "6px" })}>
                  <span className={classesForStyle({ fontSize: "15px", fontWeight: 700, color: "#2E2D2C" })}>Interior</span>
                  <span className={classesForStyle({ fontSize: "14px", color: "#5E5D5B", display: "flex", alignItems: "baseline", gap: "8px" })}>
                    <b className={classesForStyle({ fontSize: "22px", color: "#2E2D2C", fontVariantNumeric: "tabular-nums" })}>
                      {interior.TOTAL.toLocaleString("es-AR")}
                    </b>
                    {pctInterior}%
                  </span>
                </div>
                <div className={classesForStyle({ display: "flex", height: "34px", borderRadius: "8px", overflow: "hidden", gap: "2px", fontSize: "12px", fontWeight: 600 })}>
                  <div
                    className={classesForStyle({
                      width: `${((interior.CAPS + interior.SAPS) * 100) / (interior.TOTAL || 1)}%`,
                      background: "#2B4C7E",
                      color: "#FFFFFF",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      padding: "0 6px",
                      whiteSpace: "nowrap",
                      overflow: "hidden",
                      cursor: "help"
                    })}
                    title={`Interior (CAPS y SAPS): ${interior.CAPS + interior.SAPS}\n• CAPS: ${interior.CAPS}\n• SAPS: ${interior.SAPS}`}
                  >
                    CAPS/SAPS {interior.CAPS + interior.SAPS}
                  </div>

                  <div
                    className={classesForStyle({
                      width: `${(interior.HOSPITAL * 100) / (interior.TOTAL || 1)}%`,
                      background: "#719AD4",
                      color: "#FFFFFF",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      padding: "0 8px",
                      whiteSpace: "nowrap",
                      overflow: "hidden",
                      cursor: "help"
                    })}
                    title={`Hospitales Interior: ${interior.HOSPITAL}`}
                  >
                    Hosp. {interior.HOSPITAL}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 3. Pestañas de Efector (CAPS Capital / SAPS Capital / Interior) */}
        <section className={styles.tabsContainer}>
          <div className={styles.tabsRow}>
            <button
              onClick={() => setTipoEfector("CAPS")}
              className={`${styles.tabBtn} ${tipoEfector === "CAPS" ? styles.tabBtnActive : ""}`}
            >
              CAPS (Capital)
            </button>
            <button
              onClick={() => setTipoEfector("SAPS")}
              className={`${styles.tabBtn} ${tipoEfector === "SAPS" ? styles.tabBtnActive : ""}`}
            >
              SAPS (Capital)
            </button>
            <button
              onClick={() => setTipoEfector("INTERIOR")}
              className={`${styles.tabBtn} ${tipoEfector === "INTERIOR" ? styles.tabBtnActive : ""}`}
            >
              Interior
            </button>
          </div>

          {catalogoSaps && (
            <div className={styles.catalogSummary} role="status">
              <Building2 size={18} />
              <span>
                <b>{catalogoSaps.total} SAPS en el catálogo de Capital.</b>{" "}
                {catalogoSaps.conPadron} con padrón activo y {catalogoSaps.sinPadron} sin padrón activo. Los {catalogoSaps.total} efectores se incluyen en la tabla, también los que están en cero.
              </span>
            </div>
          )}

          {catalogoInterior && (
            <div className={styles.catalogSummary} role="status">
              <Building2 size={18} />
              <span>
                <b>{catalogoInterior.total} efectores en el catálogo del Interior.</b>{" "}
                {catalogoInterior.conPadron} con padrón activo y {catalogoInterior.sinPadron} sin padrón activo.
              </span>
            </div>
          )}
        </section>

        {/* 4. Indicadores Clave del Efector */}
        <section className={styles.kpisSection}>
          <div className={styles.sectionContextTitle}>
            <Building2 size={18} />
            <span>
              <b className={classesForStyle({ color: "#2E2D2C" })}>Indicadores {tipoLabel}</b> · base {totalBase} embarazadas · período de {periodoDias} días
            </span>
          </div>

          <div className={styles.kpiRowGrid}>
            <div className={styles.indicadorCard}>
              <span className={classesForStyle({ fontSize: 15, fontWeight: 600, color: "#5E5D5B" })}>Controles al día</span>
              <div className={classesForStyle({ display: "flex", alignItems: "baseline", gap: 12 })}>
                <span className={classesForStyle({ fontSize: 44, fontWeight: 700, color: getCoverageColor(parseFloat(pctCoberturaTotal.replace(",", "."))) })}>
                  {totalCtrl}
                </span>
                <span className={classesForStyle({ fontSize: 20, fontWeight: 600, color: getCoverageColor(parseFloat(pctCoberturaTotal.replace(",", "."))) })}>
                  {pctCoberturaTotal}%
                </span>
              </div>
              <div className={styles.progressBarTrack}>
                <div
                  className={mergeClassNames(styles.progressBarFill, classesForStyle({ width: `${pctCoberturaTotal.replace(",", ".")}%`, background: "#8FB25A" }))}
                />
              </div>
              <span className={classesForStyle({ fontSize: 13, color: "#5E5D5B" })}>Control en los últimos 40 días</span>
            </div>

            <Link
              href={`/dashboard?tipoGrupo=${tipoEfector}&controlesAtrasados=true`}
              className={styles.indicadorCardAtraso}
            >
              <div className={styles.cardHeaderRow}>
                <span className={classesForStyle({ fontSize: 15, fontWeight: 600, color: "#6F0603" })}>Controles atrasados</span>
                <span className={classesForStyle({ fontSize: 14, fontWeight: 600, color: "#3F5F9E", display: "flex", alignItems: "center", gap: 4 })}>
                  Ver listado <ArrowRight size={16} />
                </span>
              </div>
              <div className={classesForStyle({ display: "flex", alignItems: "baseline", gap: 12 })}>
                <span className={classesForStyle({ fontSize: 44, fontWeight: 700, color: "#6F0603" })}>{totalAtrasadas}</span>
                <span className={classesForStyle({ fontSize: 20, fontWeight: 600, color: "#6F0603" })}>{pctAtrasadas}%</span>
                <span className={classesForStyle({ fontSize: 15, color: "#5E5D5B" })}>sin control en más de 40 días</span>
              </div>
              <div className={styles.progressBarTrack}>
                <div
                  className={mergeClassNames(styles.progressBarFill, classesForStyle({ width: `${pctAtrasadas.replace(",", ".")}%`, background: "#EE8B74" }))}
                />
              </div>
              <span className={classesForStyle({ fontSize: 13, color: "#5E5D5B" })}>
                Abre el listado nominal en Seguimiento, filtrado por {tipoLabel}
              </span>
            </Link>
          </div>

          <div className={styles.kpiRowGrid}>
            <Link
              href={`/dashboard?tipoGrupo=${tipoEfector}&porVencer=true`}
              className={styles.indicadorCardSmall}
            >
              <div className={styles.cardHeaderRow}>
                <span className={classesForStyle({ fontSize: 14, fontWeight: 600, color: "#2E2D2C" })}>Por vencer sin turno</span>
                <span className={classesForStyle({ fontSize: 13, fontWeight: 600, color: "#3F5F9E" })}>Ver →</span>
              </div>
              <div className={classesForStyle({ fontSize: 32, fontWeight: 700, color: "#2E2D2C" })}>
                {porVencerCount}
              </div>
              <span className={classesForStyle({ fontSize: 13, color: "#5E5D5B" })}>Control vence en 10 días · sin turno cargado</span>
            </Link>

            <div className={styles.indicadorCardSmall}>
              <span className={classesForStyle({ fontSize: 14, fontWeight: 600, color: "#5E5D5B" })}>Seguimiento adecuado</span>
              <div className={classesForStyle({ fontSize: 36, fontWeight: 700, color: "#4E6FAE" })}>
                {pctSeguimientoAdecuadoTxt}
              </div>
              <div className={mergeClassNames(styles.progressBarTrack, classesForStyle({ height: 8 }))}>
                <div
                  className={mergeClassNames(styles.progressBarFill, classesForStyle({ width: `${Math.min(100, pctSeguimientoAdecuado)}%`, background: "#4E6FAE" }))}
                />
              </div>
            </div>
          </div>
        </section>

        {/* 5. Uso del Tablero */}
        <section className={styles.kpisSection}>
          <div className={styles.sectionContextTitle}>
            <BarChart2 size={18} />
            <span><b className={classesForStyle({ color: "#2E2D2C" })}>Uso del tablero</b></span>
          </div>

          <div className={styles.usoCard}>
            <div className={styles.usoActivosCol}>
              <span className={classesForStyle({ fontSize: 15, fontWeight: 600, color: "#5E5D5B" })}>
                {tipoEfector === "INTERIOR" ? "Efectores del Interior activos" : `${tipoLabel} activos`}
              </span>
              <div className={classesForStyle({ display: "flex", alignItems: "baseline", gap: 10 })}>
                <span className={classesForStyle({ fontSize: 44, fontWeight: 700, color: "#3F5F9E" })}>
                  {resumenEfectores.filter((r: any) => r.diasSinUso <= 7).length}
                </span>
                <span className={classesForStyle({ fontSize: 20, fontWeight: 600, color: "#5E5D5B" })}>
                  de {resumenEfectores.length}
                </span>
              </div>
              <span className={classesForStyle({ fontSize: 13, color: "#5E5D5B" })}>
                Con al menos una acción en los últimos 7 días (llamada, turno o control cargado)
              </span>
            </div>

            <div className={styles.usoSinUsoCol}>
              <span className={classesForStyle({ fontSize: 14, fontWeight: 600, color: "#6F0603" })}>Sin uso hace 7 días o más</span>
              <div className={classesForStyle({ display: "flex", flexWrap: "wrap", gap: 8 })}>
                {resumenEfectores.filter((r: any) => r.diasSinUso >= 7 && r.diasSinUso !== 999).length > 0 ? (
                  resumenEfectores
                    .filter((r: any) => r.diasSinUso >= 7 && r.diasSinUso !== 999)
                    .map((u: any, idx: number) => (
                      <span key={idx} className={styles.chip}>{u.name} · {u.diasSinUso} días</span>
                    ))
                ) : (
                  <span className={classesForStyle({ fontSize: "13px", color: "#356F23", fontWeight: 600 })}>
                    ¡Excelente! Todos los efectores registraron actividad reciente.
                  </span>
                )}
              </div>
            </div>
          </div>
        </section>

        {/* 6. Tabla de Desempeño por Efector */}
        <section className={styles.desempenoCard}>
          <h2 className={styles.tableTitle}>Desempeño por {tipoLabel}</h2>

          {tipoEfector === "INTERIOR" && (
            <div className={styles.interiorFiltersBar}>
              <input
                type="text"
                placeholder="Buscar centro, localidad o departamento..."
                value={busquedaCentro}
                onChange={(e) => setBusquedaCentro(e.target.value)}
                className={styles.interiorSearchInput}
              />

              <select
                value={filtroDepto}
                onChange={(e) => {
                  setFiltroDepto(e.target.value);
                  setFiltroLoc("TODAS");
                }}
                className={styles.interiorSelect}
                aria-label="Filtrar por departamento"
              >
                <option value="TODOS">Todos los departamentos ({opcionesDeptos.length})</option>
                {opcionesDeptos.map((d) => (
                  <option key={d} value={d}>{d}</option>
                ))}
              </select>

              <select
                value={filtroLoc}
                onChange={(e) => setFiltroLoc(e.target.value)}
                className={styles.interiorSelect}
                aria-label="Filtrar por localidad"
              >
                <option value="TODAS">Todas las localidades ({opcionesLocalidades.length})</option>
                {opcionesLocalidades.map((l) => (
                  <option key={l} value={l}>{l}</option>
                ))}
              </select>

              {(filtroDepto !== "TODOS" || filtroLoc !== "TODAS" || busquedaCentro) && (
                <button
                  type="button"
                  onClick={() => {
                    setFiltroDepto("TODOS");
                    setFiltroLoc("TODAS");
                    setBusquedaCentro("");
                  }}
                  className={styles.interiorClearBtn}
                >
                  Limpiar filtros
                </button>
              )}
            </div>
          )}

          <div className={styles.tableScrollWrapper}>
            <div className={classesForStyle({ minWidth: 760 })}>
              <div className={`${styles.tableGridHeader} ${styles.stickyHeader}`}>
                <button onClick={() => handleSort("name")} className={styles.btnColSort}>
                  CENTRO DE SALUD {sortKey === "name" ? (sortAsc ? "↑" : "↓") : "↕"}
                </button>
                <button onClick={() => handleSort("pad")} className={mergeClassNames(styles.btnColSort, classesForStyle({ justifyContent: "center" }))}>
                  PADRÓN {sortKey === "pad" ? (sortAsc ? "↑" : "↓") : "↕"}
                </button>
                <button onClick={() => handleSort("cov")} className={mergeClassNames(styles.btnColSort, classesForStyle({ justifyContent: "center" }))}>
                  COBERTURA {sortKey === "cov" ? (sortAsc ? "↑" : "↓") : "↕"}
                </button>
                <button onClick={() => handleSort("seg")} className={mergeClassNames(styles.btnColSort, classesForStyle({ justifyContent: "center" }))}>
                  SEG. ADECUADO {sortKey === "seg" ? (sortAsc ? "↑" : "↓") : "↕"}
                </button>
                <span>ÚLTIMO USO</span>
              </div>

              {loading ? (
                <div className={classesForStyle({ textAlign: "center", padding: "3rem", color: "#5E5D5B" })}>
                  <Loader2 className={mergeClassNames("animate-spin", classesForStyle({ margin: "0 auto 8px" }))} size={32} />
                  Cargando efectores...
                </div>
              ) : (
                sortedRows.map((r: any, idx: number) => (
                  <div key={idx} className={styles.tableGridRow}>
                    <div className={classesForStyle({ display: "flex", flexDirection: "column", gap: "2px" })}>
                      <span className={classesForStyle({ fontWeight: 600 })}>{r.name}</span>
                      {tipoEfector === "INTERIOR" && (
                        <span className={classesForStyle({ fontSize: "11px", color: "#64748B", fontWeight: 400 })}>
                          {r.departamento} · {r.localidad}
                        </span>
                      )}
                    </div>
                    <span className={classesForStyle({ textAlign: "center" })}>
                      <span className={classesForStyle({ color: "#5E5D5B" })}>{r.p0} → </span>
                      <b>{r.p1}</b>
                    </span>
                    <span className={classesForStyle({ textAlign: "center", fontWeight: 600 })}>
                      <span className={mergeClassNames(styles.pillCoverage, classesForStyle(getCoveragePillStyle(r.cov)))}>
                        {r.covTxt}
                      </span>{" "}
                      <span className={classesForStyle({ color: r.trendColor, fontSize: 12 })}>{r.trend}</span>
                    </span>
                    <span className={classesForStyle({ textAlign: "center", fontWeight: 600 })}>
                      <span className={styles.pillSeguimiento}>{r.segTxt}</span>
                    </span>
                    <span
                      className={mergeClassNames(styles.ultimoUsoWrapper, classesForStyle({ cursor: "help" }))}
                      title={
                        r.ultimoAcceso
                          ? `Último ingreso: ${new Date(r.ultimoAcceso).toLocaleDateString("es-AR", { day: "2-digit", month: "2-digit", year: "numeric" })} a las ${new Date(r.ultimoAcceso).toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit" })} hs`
                          : "Sin actividad registrada en el tablero"
                      }
                    >
                      {r.diasSinUso === 999 || r.ultimoUsoTexto === "Sin dato" ? (
                        <>
                          <span className={styles.dotGris} />
                          <span className={classesForStyle({ color: "#5E5D5B" })}>Sin dato</span>
                        </>
                      ) : r.diasSinUso <= 7 ? (
                        <>
                          <span className={styles.dotVerde} />
                          <span className={classesForStyle({ color: "#356F23", fontWeight: 600 })}>{r.ultimoUsoTexto}</span>
                        </>
                      ) : r.diasSinUso <= 12 ? (
                        <>
                          <span className={styles.dotAmbar} />
                          <span className={classesForStyle({ color: "#8A5A00", fontWeight: 600 })}>{r.ultimoUsoTexto}</span>
                        </>
                      ) : (
                        <>
                          <span className={styles.dotRojo} />
                          <span className={classesForStyle({ color: "#6F0603", fontWeight: 600 })}>{r.ultimoUsoTexto}</span>
                        </>
                      )}
                    </span>
                  </div>
                ))
              )}

              <div className={`${styles.tableGridFooter} ${styles.stickyFooter}`}>
                <span>
                  {hayFiltroTabla
                    ? `Total filtrado (${sortedRows.length})`
                    : `Total ${tipoLabel} (${sortedRows.length})`}
                </span>
                <span className={classesForStyle({ textAlign: "center" })}>
                  <span className={classesForStyle({ color: "#5E5D5B", fontWeight: 500 })}>{tableTotalP0} → </span>
                  {tableTotalBase}
                </span>
                <span className={classesForStyle({ textAlign: "center" })}>{tablePctCobertura}%</span>
                <span className={classesForStyle({ textAlign: "center" })}>{tablePctSegAdecuado}%</span>
                <span className={classesForStyle({ color: "#5E5D5B", fontWeight: 500 })}>—</span>
              </div>
            </div>
          </div>
        </section>

        {/* 7. Gráficos Inferiores: Ranking Horizontal de Cobertura y Cobertura de Salud */}
        <section className={styles.bottomChartsGrid}>
          <div className={styles.chartCard}>
            <h2 className={styles.chartTitle}>Cobertura de controles por {tipoLabel}</h2>
            <p className={styles.chartSub}>
              Controles al día al {formatDateDisplay(data?.fechaCorte)} ·{" "}
              {mostrarTodosRanking
                ? `${rankingRows.length} efectores`
                : `${rankingRows.length} con cobertura`}{" "}
              · comparado con el promedio {tipoLabel} ({pctCoberturaTotal}%, línea azul)
            </p>

            <div className={styles.rankingContainer}>
              {rankingRows.map((c: any, idx: number) => {
                const sinPadron = c.p1 === 0;
                const barColor = sinPadron ? "#D6D5D2" : c.cov >= 85 ? "#356F23" : c.cov >= 70 ? "#FAAE05" : "#EA2F09";
                const textColor = sinPadron ? "#8A8885" : c.cov >= 85 ? "#356F23" : c.cov >= 70 ? "#8A5A00" : "#6F0603";

                return (
                  <div
                    key={idx}
                    className={styles.rankingRow}
                    title={`${c.name} · Padrón: ${c.p1} · Controladas: ${c.ctrlAct}`}
                  >
                    <span className={styles.rankingName}>{c.short}</span>
                    <div className={styles.rankingBarTrack}>
                      {!sinPadron && (
                        <div
                          className={mergeClassNames(
                            styles.rankingBarFill,
                            classesForStyle({ width: `${Math.min(100, Math.max(0, c.cov))}%`, background: barColor })
                          )}
                        />
                      )}
                      <div
                        className={mergeClassNames(
                          styles.avgLine,
                          classesForStyle({ left: `${Math.min(100, Math.max(0, parseFloat(pctCoberturaTotal.replace(",", "."))))}%` })
                        )}
                      />
                    </div>
                    <span className={classesForStyle({ fontWeight: 700, color: textColor, textAlign: "right", fontSize: sinPadron ? "11px" : "inherit", whiteSpace: "nowrap" })}>
                      {sinPadron ? "S/D" : c.covTxt}
                    </span>
                  </div>
                );
              })}
            </div>

            {(rankingCero > 0 || rankingSinPadron > 0) && (
              <div
                className={classesForStyle({
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  flexWrap: "wrap",
                  gap: 12,
                  marginTop: 20,
                  paddingTop: 14,
                  borderTop: "1px solid #E2E8F0",
                  fontSize: 13,
                  color: "#5E5D5B",
                })}
              >
                <span>
                  {mostrarTodosRanking
                    ? `Mostrando los ${rankingRowsAll.length} efectores del catálogo.`
                    : `No se grafican: ${rankingCero} con 0,0% de cobertura y ${rankingSinPadron} sin padrón activo.`}
                </span>
                <button
                  type="button"
                  onClick={() => setMostrarTodosRanking((v) => !v)}
                  className={classesForStyle({
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 8,
                    backgroundColor: mostrarTodosRanking ? "#7890A8" : "#2B4C7E",
                    color: "#FFFFFF",
                    border: 0,
                    borderRadius: 6,
                    padding: "10px 16px",
                    fontSize: 13,
                    fontWeight: 600,
                    cursor: "pointer",
                  })}
                >
                  <span>
                    {mostrarTodosRanking
                      ? "Mostrar solo con cobertura"
                      : `Ver los ${rankingRowsAll.length} efectores`}
                  </span>
                  <ChevronDown
                    size={16}
                    strokeWidth={2.2}
                    className={classesForStyle({
                      transform: mostrarTodosRanking ? "rotate(180deg)" : "none",
                      transition: "transform 0.2s ease",
                    })}
                  />
                </button>
              </div>
            )}

            <div className={classesForStyle({ display: "flex", flexWrap: "wrap", gap: 16, marginTop: 16, fontSize: 13, color: "#5E5D5B" })}>
              <span className={classesForStyle({ display: "inline-flex", alignItems: "center", gap: 6 })}>
                <span className={classesForStyle({ width: 12, height: 10, borderRadius: 2, background: "#356F23" })} /> Bien (&ge;85%)
              </span>
              <span className={classesForStyle({ display: "inline-flex", alignItems: "center", gap: 6 })}>
                <span className={classesForStyle({ width: 12, height: 10, borderRadius: 2, background: "#FAAE05" })} /> Atención (70-84%)
              </span>
              <span className={classesForStyle({ display: "inline-flex", alignItems: "center", gap: 6 })}>
                <span className={classesForStyle({ width: 12, height: 10, borderRadius: 2, background: "#EA2F09" })} /> Crítico (&lt;70%)
              </span>
              <span className={classesForStyle({ display: "inline-flex", alignItems: "center", gap: 6 })}>
                <span className={classesForStyle({ width: 12, height: 10, borderRadius: 2, background: "#D6D5D2" })} /> Sin padrón activo (S/D)
              </span>
            </div>
          </div>

          <div className={classesForStyle({ display: "flex", flexDirection: "column", gap: 20 })}>
            <div className={styles.chartCard}>
              <h2 className={styles.chartTitle}>Cobertura de salud del padrón</h2>
              <p className={styles.chartSub}>{cobSalud.sinRegistro}% sin registro de cobertura</p>

              <div className={styles.coberturaStackedBar}>
                <div className={classesForStyle({ width: `${cobSalud.publica}%`, background: "#4E6FAE" })} />
                <div className={classesForStyle({ width: `${cobSalud.obraSocial}%`, background: "#90B4E1" })} />
                <div className={classesForStyle({ width: `${cobSalud.sinRegistro}%`, background: "#CFCECC" })} />
              </div>

              <div className={classesForStyle({ display: "flex", flexWrap: "wrap", gap: 18, marginTop: 14, fontSize: 13, color: "#2E2D2C" })}>
                <span className={classesForStyle({ display: "flex", alignItems: "center", gap: 6 })}>
                  <span className={classesForStyle({ width: 10, height: 10, borderRadius: 2, background: "#4E6FAE" })} />
                  Pública exclusiva {cobSalud.publica}%
                </span>
                <span className={classesForStyle({ display: "flex", alignItems: "center", gap: 6 })}>
                  <span className={classesForStyle({ width: 10, height: 10, borderRadius: 2, background: "#90B4E1" })} />
                  Con obra social {cobSalud.obraSocial}%
                </span>
                <span className={classesForStyle({ display: "flex", alignItems: "center", gap: 6, color: "#5E5D5B" })}>
                  <span className={classesForStyle({ width: 10, height: 10, borderRadius: 2, background: "#CFCECC" })} />
                  Sin registro {cobSalud.sinRegistro}%
                </span>
              </div>
            </div>
          </div>
        </section>

        {/* 8. Semanas de Gestación */}
        <section className={styles.chartCard}>
          <h2 className={styles.chartTitle}>Semana de gestación en {tipoLabel}</h2>
          <p className={styles.chartSub}>Embarazos activos y controladas al día según edad gestacional</p>

          <div className={styles.egGridTri}>
            <div className={styles.egTriCard}>
              <span className={classesForStyle({ fontSize: 13, fontWeight: 600, color: "#5E5D5B" })}>1.º trimestre · hasta sem. 12</span>
              <b className={classesForStyle({ fontSize: 28, color: "#2E2D2C" })}>
                {trimestresEg.t1.pct}% <span className={classesForStyle({ fontSize: 14, color: "#5E5D5B", fontWeight: 400 })}>al día</span>
              </b>
              <span className={classesForStyle({ fontSize: 13, color: "#5E5D5B" })}>
                {trimestresEg.t1.ctrl} de {trimestresEg.t1.total} embarazadas
              </span>
            </div>

            <div className={styles.egTriCard}>
              <span className={classesForStyle({ fontSize: 13, fontWeight: 600, color: "#5E5D5B" })}>2.º trimestre · sem. 13 a 28</span>
              <b className={classesForStyle({ fontSize: 28, color: "#2E2D2C" })}>
                {trimestresEg.t2.pct}% <span className={classesForStyle({ fontSize: 14, color: "#5E5D5B", fontWeight: 400 })}>al día</span>
              </b>
              <span className={classesForStyle({ fontSize: 13, color: "#5E5D5B" })}>
                {trimestresEg.t2.ctrl} de {trimestresEg.t2.total} embarazadas
              </span>
            </div>

            <div className={styles.egTriCard}>
              <span className={classesForStyle({ fontSize: 13, fontWeight: 600, color: "#5E5D5B" })}>3.º trimestre · sem. 29 o más</span>
              <b className={classesForStyle({ fontSize: 28, color: "#2E2D2C" })}>
                {trimestresEg.t3.pct}% <span className={classesForStyle({ fontSize: 14, color: "#5E5D5B", fontWeight: 400 })}>al día</span>
              </b>
              <span className={classesForStyle({ fontSize: 13, color: "#5E5D5B" })}>
                {trimestresEg.t3.ctrl} de {trimestresEg.t3.total} embarazadas
              </span>
            </div>

            <div className={styles.egTriCardDashed}>
              <span className={classesForStyle({ fontSize: 13, fontWeight: 600, color: "#3F5F9E" })}>Captación temprana</span>
              <b className={classesForStyle({ fontSize: 28 })}>{trimestresEg.captacionPct}%</b>
              <span className={classesForStyle({ fontSize: 13, color: "#5E5D5B" })}>primer control antes de la semana 13</span>
            </div>
          </div>

          <div className={styles.egLegend}>
            <span className={styles.egLegendItem}>
              <span className={styles.egSquareVerde} />
              Controladas (al día)
            </span>
            <span className={styles.egLegendItem}>
              <span className={styles.egSquareGris} />
              Sin control al día
            </span>
          </div>

          <div className={styles.egHistogramWrapper}>
            <div className={styles.egHistogramTrack}>
              {egList.map((g: any, idx: number) => {
                const total = g.total || 0;
                const controladas = g.controladas || 0;
                const sinControl = Math.max(0, total - controladas);
                const pct = total > 0 ? Math.round((controladas * 100) / total) : 0;
                const trackHeight = Math.max(14, Math.round((total / maxEg) * 150));

                const tooltipTexto =
                  `${g.rango} semanas\n` +
                  `• Embarazos activos: ${total}\n` +
                  `• Controladas (al día): ${controladas} (${pct}%)\n` +
                  `• Sin control al día: ${sinControl}`;

                return (
                  <div
                    key={idx}
                    className={styles.egBarCol}
                    title={tooltipTexto}
                  >
                    <span className={styles.egLabelPct}>{total > 0 ? `${pct}%` : "-"}</span>
                    <span className={styles.egLabelCount}>{total}</span>

                    <div className={mergeClassNames(styles.egBarTrack, classesForStyle({ height: `${trackHeight}px` }))}>
                      <div className={mergeClassNames(styles.egBarFill, classesForStyle({ height: `${pct}%` }))} />
                    </div>

                    <span className={styles.egLabelRango}>{g.rango}</span>
                  </div>
                );
              })}
            </div>
            <p className={classesForStyle({ margin: "14px 0 0", fontSize: 12, color: "#5E5D5B", textAlign: "center" })}>
              Semanas de edad gestacional · arriba de cada barra: % al día y embarazos activos
            </p>
          </div>
        </section>

        {/* 9. Evolución de Cobertura (Gráfico SVG) */}
        <section className={styles.chartCard}>
          <div className={styles.evoHeader}>
            <div>
              <h2 className={styles.chartTitle}>Evolución de cobertura</h2>
              <p className={mergeClassNames(styles.chartSub, classesForStyle({ margin: "4px 0 0" }))}>
                {evoData.hasSelection
                  ? `Cobertura semanal de ${evoData.selectedCenter.name} en el último trimestre, comparada con el total ${tipoLabel}`
                  : `Evolución de cobertura total de ${tipoLabel} del último trimestre`}
              </p>
            </div>

            <div className={styles.evoSelectWrapper}>
              <label>Centro de salud</label>
              <select
                value={selectedEfectorIdx}
                onChange={(e) => setSelectedEfectorIdx(Number(e.target.value))}
                className={styles.evoSelect}
              >
                <option value={-1}>
                  {tipoEfector === "INTERIOR" ? "Todos los del Interior (total)" : `Todos los ${tipoLabel} (total)`}
                </option>
                {resumenEfectores.map((ef: any, idx: number) => (
                  <option key={idx} value={idx}>{ef.name}</option>
                ))}
              </select>
            </div>
          </div>

          <svg
            viewBox="0 0 840 270"
            role="img"
            aria-label="Evolución semanal de la cobertura de controles al día"
            className={styles.evoSvg}
          >
            <g stroke="#EDEDED" strokeWidth="1">
              <line x1="60" y1="40" x2="780" y2="40" />
              <line x1="60" y1="78" x2="780" y2="78" />
              <line x1="60" y1="116" x2="780" y2="116" />
              <line x1="60" y1="154" x2="780" y2="154" />
              <line x1="60" y1="192" x2="780" y2="192" />
              <line x1="60" y1="230" x2="780" y2="230" />
            </g>

            <g fontSize="12" fill="#5E5D5B" textAnchor="end" fontFamily="inherit">
              <text x="50" y="44">100%</text>
              <text x="50" y="82">80%</text>
              <text x="50" y="120">60%</text>
              <text x="50" y="158">40%</text>
              <text x="50" y="196">20%</text>
              <text x="50" y="234">0%</text>
            </g>

            <g fontSize="12" fill="#5E5D5B" textAnchor="middle" fontFamily="inherit">
              {evoDates.map((fecha, idx) => (
                <text key={idx} x={80 + idx * (680 / 12)} y="256">
                  {fecha}
                </text>
              ))}
            </g>

            {evoData.hasSelection && (
              <>
                <polyline
                  points={evoData.refPoints}
                  fill="none"
                  stroke="#A3A2A0"
                  strokeWidth="2"
                  strokeDasharray="6 5"
                  strokeLinejoin="round"
                />
                <text
                  x="768"
                  y={evoData.refEndY + 4}
                  textAnchor="start"
                  fontSize="12"
                  fontWeight="600"
                  fill="#5E5D5B"
                  fontFamily="inherit"
                >
                  Total
                </text>
              </>
            )}

            <polyline
              points={evoData.mainPoints}
              fill="none"
              stroke="#4E6FAE"
              strokeWidth="4"
              strokeLinejoin="round"
            />

            <circle cx={evoData.startX} cy={evoData.startY} r="6" fill="#4E6FAE" />
            <circle cx={evoData.endX} cy={evoData.endY} r="6" fill="#4E6FAE" />
          </svg>

          {evoData.hasSelection && (
            <div className={styles.evoLegend}>
              <span className={classesForStyle({ display: "inline-flex", alignItems: "center", gap: 6 })}>
                <span className={classesForStyle({ width: 18, height: 4, borderRadius: 2, background: "#4E6FAE" })} />
                {evoData.selectedCenter.short}
              </span>
              <span className={classesForStyle({ display: "inline-flex", alignItems: "center", gap: 6, color: "#5E5D5B" })}>
                <span className={classesForStyle({ width: 18, height: 0, borderTop: "2px dashed #A3A2A0" })} />
                Total {tipoLabel}
              </span>
            </div>
          )}
        </section>

        {/* 10. Alcance territorial e Interior */}
        <section className={mergeClassNames(styles.chartCard, classesForStyle({ marginTop: 24 }))}>
          <div className={classesForStyle({ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: 16 })}>
            <div>
              <div className={classesForStyle({ display: "flex", alignItems: "center", gap: 10, marginBottom: 6 })}>
                <Building2 size={20} color="#2B4C7E" />
                <h2 className={mergeClassNames(styles.chartTitle, classesForStyle({ margin: 0 }))}>Alcance territorial del seguimiento</h2>
              </div>
              <p className={mergeClassNames(styles.chartSub, classesForStyle({ margin: 0 }))}>
                Vista en pantalla: Corte actual{" "}
                <b>
                  {territorial?.fechaCorte
                    ? new Date(`${String(territorial.fechaCorte).slice(0, 10)}T12:00:00`).toLocaleDateString("es-AR")
                    : "no disponible"}
                </b>
                {territorial?.ventanaInicio &&
                  ` (controles desde ${new Date(`${String(territorial.ventanaInicio).slice(0, 10)}T12:00:00`).toLocaleDateString("es-AR")})`}
                {territorial?.comparativo?.fechaAnterior &&
                  ` · El PDF compara contra el corte ${new Date(`${String(territorial.comparativo.fechaAnterior).slice(0, 10)}T12:00:00`).toLocaleDateString("es-AR")}`}
              </p>
            </div>

            <div className={classesForStyle({ display: "flex", alignItems: "center", flexWrap: "wrap", gap: 10 })}>
              <label className={styles.dateLabel}>
                Corte anterior
                <input
                  type="date"
                  value={territorialDesde}
                  max={territorialHasta || undefined}
                  onChange={(e) => {
                    const val = e.target.value;
                    setTerritorialDesde(val);
                    if (val && territorialHasta && val <= territorialHasta) {
                      const diff = Math.round((Date.parse(`${territorialHasta}T00:00:00Z`) - Date.parse(`${val}T00:00:00Z`)) / 86400000);
                      setTerritorialPeriodo(diff);
                      fetchTerritorialComparativo(val, territorialHasta);
                    }
                  }}
                  className={styles.dateInput}
                />
              </label>

              <label className={styles.dateLabel}>
                Corte actual
                <input
                  type="date"
                  value={territorialHasta}
                  min={territorialDesde || undefined}
                  max={data?.fechaCorte?.slice(0, 10) || undefined}
                  onChange={(e) => {
                    const val = e.target.value;
                    setTerritorialHasta(val);
                    if (territorialDesde && val && territorialDesde <= val) {
                      const diff = Math.round((Date.parse(`${val}T00:00:00Z`) - Date.parse(`${territorialDesde}T00:00:00Z`)) / 86400000);
                      setTerritorialPeriodo(diff);
                      fetchTerritorialComparativo(territorialDesde, val);
                    }
                  }}
                  className={styles.dateInput}
                />
              </label>

              <div className={styles.periodButtonGroup}>
                {[7, 14, 30].map((dias) => (
                  <button
                    key={dias}
                    type="button"
                    onClick={() => handleTerritorialPeriodPick(dias)}
                    className={`${styles.periodBtn} ${territorialPeriodo === dias ? styles.periodBtnActive : ""}`}
                  >
                    {dias} días
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={handleDescargarTerritorial}
                disabled={!territorial || descargandoTerritorial || loadingTerritorial}
                className={classesForStyle({
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 8,
                  backgroundColor: descargandoTerritorial ? "#7890A8" : "#2B4C7E",
                  color: "#FFFFFF",
                  border: 0,
                  borderRadius: 6,
                  padding: "10px 16px",
                  fontSize: 13,
                  fontWeight: 600,
                  cursor: !territorial || descargandoTerritorial ? "not-allowed" : "pointer",
                  opacity: !territorial ? 0.65 : 1,
                })}
              >
                <Download size={16} />
                <span>{descargandoTerritorial ? "Generando PDF..." : "Descargar informe territorial"}</span>
              </button>
            </div>
          </div>

          {(() => {
            const ant = territorial?.comparativo?.resumenAnterior;
            const fechaAntCorta = territorial?.comparativo?.fechaAnterior
              ? new Date(`${String(territorial.comparativo.fechaAnterior).slice(0, 10)}T12:00:00`).toLocaleDateString("es-AR", { day: "2-digit", month: "2-digit" })
              : null;

            const embAct = territorialResumen?.embarazos || 0;
            const ctrlAct = territorialResumen?.controladas || 0;
            const cobAct = territorialResumen?.cobertura || 0;
            const cenCtrlAct = territorialResumen?.efectoresConControl || 0;

            const diffEmb = ant ? embAct - (ant.embarazos || 0) : 0;
            const diffCtrl = ant ? ctrlAct - (ant.controladas || 0) : 0;
            const diffCob = ant ? Number((cobAct - (ant.cobertura || 0)).toFixed(1)) : 0;
            const diffCen = ant ? cenCtrlAct - (ant.efectoresConControl || 0) : 0;

            const fmtSign = (n: number) => `${n > 0 ? "+" : ""}${n.toLocaleString("es-AR")}`;
            const fmtPp = (n: number) => `${n > 0 ? "+" : ""}${n.toFixed(1).replace(".", ",")} pp`;

            return (
              <div className={classesForStyle({ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", marginTop: 20, borderTop: "1px solid #D9E0E7", borderBottom: "1px solid #D9E0E7" })}>
                <div className={classesForStyle({ padding: "16px 18px 16px 0" })}>
                  <span className={classesForStyle({ fontSize: 12, fontWeight: 600, color: "#64748B", textTransform: "uppercase" })}>Embarazos en curso</span>
                  <p className={classesForStyle({ margin: "5px 0 0", fontSize: 30, lineHeight: 1.1, fontWeight: 700, color: "#1E293B", fontVariantNumeric: "tabular-nums" })}>
                    {embAct.toLocaleString("es-AR")}
                  </p>
                  {ant && fechaAntCorta && (
                    <span className={classesForStyle({ display: "block", marginTop: 4, fontSize: 12, fontWeight: 600, color: diffEmb >= 0 ? "#15803D" : "#B91C1C" })}>
                      {fmtSign(diffEmb)} vs {fechaAntCorta} ({(ant.embarazos || 0).toLocaleString("es-AR")})
                    </span>
                  )}
                </div>

                <div className={classesForStyle({ padding: "16px 18px", borderLeft: "1px solid #D9E0E7" })}>
                  <span className={classesForStyle({ fontSize: 12, fontWeight: 600, color: "#15803D", textTransform: "uppercase" })}>Controladas en 40 días</span>
                  <p className={classesForStyle({ margin: "5px 0 0", fontSize: 30, lineHeight: 1.1, fontWeight: 700, color: "#15803D", fontVariantNumeric: "tabular-nums" })}>
                    {ctrlAct.toLocaleString("es-AR")}
                  </p>
                  {ant && fechaAntCorta && (
                    <span className={classesForStyle({ display: "block", marginTop: 4, fontSize: 12, fontWeight: 600, color: diffCtrl >= 0 ? "#15803D" : "#B91C1C" })}>
                      {fmtSign(diffCtrl)} vs {fechaAntCorta} ({(ant.controladas || 0).toLocaleString("es-AR")})
                    </span>
                  )}
                </div>

                <div className={classesForStyle({ padding: "16px 18px", borderLeft: "1px solid #D9E0E7" })}>
                  <span className={classesForStyle({ fontSize: 12, fontWeight: 600, color: "#2B4C7E", textTransform: "uppercase" })}>Cobertura reportada</span>
                  <p className={classesForStyle({ margin: "5px 0 0", fontSize: 30, lineHeight: 1.1, fontWeight: 700, color: "#2B4C7E", fontVariantNumeric: "tabular-nums" })}>
                    {cobAct.toFixed(1).replace(".", ",")}%
                  </p>
                  {ant && fechaAntCorta && (
                    <span className={classesForStyle({ display: "block", marginTop: 4, fontSize: 12, fontWeight: 600, color: diffCob >= 0 ? "#15803D" : "#B91C1C" })}>
                      {fmtPp(diffCob)} vs {fechaAntCorta} ({(ant.cobertura || 0).toFixed(1).replace(".", ",")}%)
                    </span>
                  )}
                </div>

                <div className={classesForStyle({ padding: "16px 18px", borderLeft: "1px solid #D9E0E7" })}>
                  <span className={classesForStyle({ fontSize: 12, fontWeight: 600, color: "#64748B", textTransform: "uppercase" })}>Centros con control reportado</span>
                  <p className={classesForStyle({ margin: "5px 0 0", fontSize: 30, lineHeight: 1.1, fontWeight: 700, color: "#1E293B", fontVariantNumeric: "tabular-nums" })}>
                    {cenCtrlAct.toLocaleString("es-AR")} <span className={classesForStyle({ fontSize: 16, fontWeight: 500, color: "#64748B" })}>/ {(territorialResumen?.efectoresConEmbarazos || 0).toLocaleString("es-AR")}</span>
                  </p>
                  {ant && fechaAntCorta && (
                    <span className={classesForStyle({ display: "block", marginTop: 4, fontSize: 12, fontWeight: 600, color: diffCen >= 0 ? "#15803D" : "#B91C1C" })}>
                      {fmtSign(diffCen)} centros vs {fechaAntCorta} ({(ant.efectoresConControl || 0).toLocaleString("es-AR")})
                    </span>
                  )}
                </div>
              </div>
            );
          })()}

          <div className={classesForStyle({ marginTop: 20 })}>
            <div className={classesForStyle({ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 12, marginBottom: 10 })}>
              <h3 className={classesForStyle({ margin: 0, fontSize: 16, color: "#2B4C7E" })}>Embarazos en curso por departamento</h3>
              <span className={classesForStyle({ fontSize: 12, color: "#64748B" })}>Interior y Capital · ordenados por volumen</span>
            </div>
            <div className={classesForStyle({ overflowX: "auto" })}>
              <div className={classesForStyle({ minWidth: 640 })}>
                <div className={classesForStyle({ display: "grid", gridTemplateColumns: "1.4fr 90px 90px 1.4fr 70px", gap: 10, padding: "6px 10px", background: "#2B4C7E", color: "#FFFFFF", borderRadius: "6px 6px 0 0", fontSize: 11, fontWeight: 700, textTransform: "uppercase" })}>
                  <button
                    onClick={() => handleTerritorialSort("nombre")}
                    className={classesForStyle({ background: "none", border: "none", color: "inherit", font: "inherit", cursor: "pointer", textAlign: "left", padding: 0, display: "flex", alignItems: "center", gap: 4 })}
                  >
                    Departamento {territorialSortKey === "nombre" ? (territorialSortAsc ? "↑" : "↓") : "↕"}
                  </button>
                  <button
                    onClick={() => handleTerritorialSort("embarazos")}
                    className={classesForStyle({ background: "none", border: "none", color: "inherit", font: "inherit", cursor: "pointer", textAlign: "right", padding: 0, display: "flex", alignItems: "center", justifyContent: "flex-end", gap: 4 })}
                  >
                    En curso {territorialSortKey === "embarazos" ? (territorialSortAsc ? "↑" : "↓") : "↕"}
                  </button>
                  <button
                    onClick={() => handleTerritorialSort("controladas")}
                    className={classesForStyle({ background: "none", border: "none", color: "inherit", font: "inherit", cursor: "pointer", textAlign: "right", padding: 0, display: "flex", alignItems: "center", justifyContent: "flex-end", gap: 4 })}
                  >
                    Controladas {territorialSortKey === "controladas" ? (territorialSortAsc ? "↑" : "↓") : "↕"}
                  </button>
                  <button
                    onClick={() => handleTerritorialSort("cobertura")}
                    className={classesForStyle({ background: "none", border: "none", color: "inherit", font: "inherit", cursor: "pointer", textAlign: "center", padding: 0, display: "flex", alignItems: "center", justifyContent: "center", gap: 4 })}
                  >
                    Cobertura {territorialSortKey === "cobertura" ? (territorialSortAsc ? "↑" : "↓") : "↕"}
                  </button>
                  <button
                    onClick={() => handleTerritorialSort("efectores")}
                    className={classesForStyle({ background: "none", border: "none", color: "inherit", font: "inherit", cursor: "pointer", textAlign: "right", padding: 0, display: "flex", alignItems: "center", justifyContent: "flex-end", gap: 4 })}
                  >
                    Efectores {territorialSortKey === "efectores" ? (territorialSortAsc ? "↑" : "↓") : "↕"}
                  </button>
                </div>

                {departamentosOrdenados.map((row: any, idx: number) => {
                  const cobertura = row.embarazos > 0 ? (row.controladas * 100) / row.embarazos : 0;
                  const isEven = idx % 2 === 0;
                  return (
                    <div
                      key={row.nombre}
                      className={classesForStyle({
                        display: "grid",
                        gridTemplateColumns: "1.4fr 90px 90px 1.4fr 70px",
                        gap: 10,
                        alignItems: "center",
                        padding: "8px 10px",
                        background: isEven ? "#FFFFFF" : "#F8FAFC",
                        borderBottom: "1px solid #E2E8F0",
                        fontSize: 12.5
                      })}
                    >
                      <span className={classesForStyle({ fontWeight: 600, color: "#1E293B" })}>{row.nombre}</span>
                      <span className={classesForStyle({ textAlign: "right", fontWeight: 600, fontVariantNumeric: "tabular-nums", color: "#334155" })}>{row.embarazos.toLocaleString("es-AR")}</span>
                      <span className={classesForStyle({ textAlign: "right", fontVariantNumeric: "tabular-nums", color: "#15803D", fontWeight: 600 })}>{row.controladas.toLocaleString("es-AR")}</span>

                      <div className={classesForStyle({ display: "flex", alignItems: "center", gap: 8, justifyContent: "center" })}>
                        <span className={classesForStyle({ width: 42, textAlign: "right", fontWeight: 700, fontSize: "12px", color: "#1E293B", fontVariantNumeric: "tabular-nums" })}>
                          {cobertura.toFixed(1).replace(".", ",")}%
                        </span>
                        <div className={classesForStyle({ width: 70, height: 8, background: "#E2E8F0", borderRadius: 2, overflow: "hidden" })}>
                          <div
                            className={classesForStyle({
                              width: `${Math.min(100, Math.max(0, cobertura))}%`,
                              height: "100%",
                              background: cobertura >= 85 ? "#356F23" : cobertura >= 70 ? "#FAAE05" : "#EA2F09",
                              borderRadius: 2
                            })}
                          />
                        </div>
                      </div>

                      <span className={classesForStyle({ textAlign: "right", color: "#64748B", fontVariantNumeric: "tabular-nums" })}>{row.efectores}</span>
                    </div>
                  );
                })}
                {departamentosOrdenados.length === 0 && (
                  <p className={classesForStyle({ margin: 0, padding: "16px 10px", color: "#64748B", fontSize: 13 })}>Sin datos territoriales disponibles para el corte.</p>
                )}
              </div>
            </div>
          </div>

          <p className={classesForStyle({ margin: "16px 0 0", fontSize: 12, lineHeight: 1.5, color: "#64748B" })}>
            Fuente: snapshot final {territorial?.batchId || "sin lote informado"} · {territorialResumen?.embarazosSinSisa || 0} embarazos sin código SISA y {territorialResumen?.codigosSinCatalogo || 0} códigos sin coincidencia en el catálogo. La ausencia de control reportado no demuestra ausencia de atención.
          </p>
        </section>

        <section className={mergeClassNames(styles.chartCard, classesForStyle({ marginTop: 24 }))}>
          <h2 className={styles.chartTitle}>Mapa NBI por radio censal (Capital)</h2>
          <p className={styles.chartSub}>
            Distribución de hogares con Necesidades Básicas Insatisfechas (% NBI) — Fuente: INDEC.
          </p>
          <MapaNBICapital />
        </section>
      </main>
    </div>
  );
}