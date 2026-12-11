import jsPDF from "jspdf";
import type { CellHookData } from "jspdf-autotable";
import {
  drawPdfBrandHeader,
  drawPdfKpiCard,
  drawPdfSectionTitle,
  loadPdfInstitutionalLogo,
  PDF_COLORS as colors,
  styledAutoTable as autoTable,
} from "./pdfTheme";

type TerritorialRow = {
  nombre: string;
  departamento?: string;
  localidad?: string;
  embarazos: number;
  controladas: number;
  embarazosAnt?: number;
  controladasAnt?: number;
  efectores?: number;
};

type TopInteriorRow = Omit<TerritorialRow, "nombre"> & {
  codigoSisa: string;
  efector: string;
  localidad: string;
};

type TerritorialData = {
  fechaCorte: string | null;
  ventanaInicio: string | null;
  batchId: string | null;
  fuenteBatchEtl: string | null;
  comparativo?: {
    fechaAnterior: string | null;
    ventanaInicioAnterior: string | null;
    batchIdAnterior: string | null;
    fuenteBatchEtlAnterior: string | null;
    resumenAnterior: {
      embarazos: number;
      controladas: number;
      cobertura: number;
      efectoresConEmbarazos: number;
      efectoresConControl: number;
      codigosSinCatalogo: number;
      embarazosSinSisa: number;
      controladasSinSisa: number;
    };
  };
  resumen: {
    embarazos: number;
    controladas: number;
    cobertura: number;
    efectoresConEmbarazos: number;
    efectoresConControl: number;
    codigosSinCatalogo: number;
    embarazosSinSisa: number;
    controladasSinSisa: number;
  };
  conciliacion: {
    embarazosVigentes: number;
    controladasVigentes: number;
    diferenciaEmbarazos: number;
    diferenciaControladas: number;
  };
  departamentos: TerritorialRow[];
  localidades: TerritorialRow[];
  topInterior: TopInteriorRow[];
};

const formatNumber = (value: number) => value.toLocaleString("es-AR");
const formatPercent = (value: number) => `${value.toFixed(1).replace(".", ",")}%`;
const formatSignedInt = (value: number) => `${value > 0 ? "+" : ""}${formatNumber(value)}`;
const formatSignedPct = (value: number) => `${value > 0 ? "+" : ""}${value.toFixed(1).replace(".", ",")}%`;
const formatSignedPp = (value: number) => `${value > 0 ? "+" : ""}${value.toFixed(1).replace(".", ",")} puntos porcentuales`;
const formatSignedPpShort = (value: number) => `${value > 0 ? "+" : ""}${value.toFixed(1).replace(".", ",")} pp`;

function cleanLabel(text: string) {
  return String(text || "")
    .replace(/^"+|"+$/g, "")
    .replace(/""/g, '"')
    .trim();
}

function formatDate(value: string | null | undefined) {
  if (!value) return "Sin dato";
  const [year, month, day] = String(value).slice(0, 10).split("-");
  return year && month && day ? `${day}/${month}/${year}` : String(value);
}

function formatShortDate(value: string | null | undefined) {
  if (!value) return "S/D";
  const [, month, day] = String(value).slice(0, 10).split("-");
  return month && day ? `${day}/${month}` : String(value);
}

function coverage(embarazos: number, controladas: number) {
  return embarazos > 0 ? (controladas * 100) / embarazos : 0;
}

function getCoverageColor(val: number): [number, number, number] {
  if (val >= 85) return [30, 137, 104]; // Verde institucional
  if (val >= 70) return [217, 155, 16]; // Ámbar
  return [214, 64, 38];                 // Rojo coral
}

export async function generarReporteTerritorialPDF(data: TerritorialData, rangoTexto = "") {
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 13;
  const contentWidth = pageWidth - margin * 2;
  const generatedAt = new Date();
  const generatedDate = generatedAt.toLocaleDateString("es-AR");
  const generatedTime = generatedAt.toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit" });
  const logoInstitucional = await loadPdfInstitutionalLogo();

  const fechaT1 = data.fechaCorte;
  const fechaT0 = data.comparativo?.fechaAnterior || fechaT1;
  const shortT1 = formatShortDate(fechaT1);
  const shortT0 = formatShortDate(fechaT0);
  const fullT1 = formatDate(fechaT1);
  const fullT0 = formatDate(fechaT0);
  const resT1 = data.resumen;
  const resT0 = data.comparativo?.resumenAnterior || resT1;

  const windowT1 = data.ventanaInicio && fechaT1
    ? `${formatShortDate(data.ventanaInicio)} al ${shortT1}`
    : rangoTexto || "Sin ventana";
  const windowT0 = data.comparativo?.ventanaInicioAnterior && fechaT0
    ? `${formatShortDate(data.comparativo.ventanaInicioAnterior)} al ${shortT0}`
    : windowT1;

  doc.setProperties({
    title: "Alcance territorial del seguimiento de embarazos — Comparativo",
    subject: `Comparativo ${fullT0} y ${fullT1}`,
    author: "SegEm · Ministerio de Salud Pública de Corrientes",
  });

  const addHeader = () => {
    drawPdfBrandHeader(doc, logoInstitucional, margin, [
      `Comparativo ${shortT0} - ${shortT1} · Controles reportados en 40 días · Sin HCE`,
    ]);
  };

  const addSectionTitle = (title: string, subtitle?: string, y = 34) => {
    drawPdfSectionTitle(doc, title, margin, y, subtitle, 14.5);
  };

  const addFooter = () => {
    const totalPages = doc.getNumberOfPages();
    for (let page = 1; page <= totalPages; page++) {
      doc.setPage(page);
      doc.setDrawColor(...colors.rule);
      doc.setLineWidth(0.3);
      doc.line(margin, pageHeight - 13, pageWidth - margin, pageHeight - 13);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(7);
      doc.setTextColor(...colors.muted);
      doc.text(
        `SegEm | Comparativo ${shortT0} - ${shortT1} | Controles reportados en 40 días | Sin HCE`,
        margin,
        pageHeight - 8
      );
      doc.text(
        `${page}/${totalPages}`,
        pageWidth - margin,
        pageHeight - 8,
        { align: "right" }
      );
    }
  };

  // Estilo limpio sin bordes verticales y con jerarquía de pesos igual al reporte de Tony
  const cleanTableHooks = (
    coverageValues: number[] | null,
    coverageColumn: number,
    varColumns: number[],
    twoLineCol0 = false
  ) => ({
    didParseCell: (hook: CellHookData) => {
      // Quitar líneas verticales dejando solo divisor horizontal sutil
      hook.cell.styles.lineWidth = { bottom: 0.15, top: 0, left: 0, right: 0 };
      hook.cell.styles.lineColor = [226, 232, 240];

      if (hook.section === "head") {
        hook.cell.styles.halign = "right";
        hook.cell.styles.fontSize = 6.8;
        hook.cell.styles.cellPadding = { top: 1.8, bottom: 1.8, left: 1.5, right: 2 };
      }

      if (hook.section === "foot") {
        hook.cell.styles.lineWidth = { top: 0.4, bottom: 0.4, left: 0, right: 0 };
        hook.cell.styles.lineColor = colors.navy;
        hook.cell.styles.halign = hook.column.index === 0 ? "left" : "right";
        hook.cell.styles.fontSize = 7;
        hook.cell.styles.cellPadding = { top: 1.8, bottom: 1.8, left: 2, right: 2 };
      }

      if (hook.section === "body") {
        // Columna 0 con doble línea (título oscuro + subtítulo gris claro)
        if (hook.column.index === 0 && twoLineCol0) {
          hook.cell.text = [""]; // Lo dibujamos manualmente en didDrawCell con 2 estilos distintos
          hook.cell.styles.minCellHeight = 7.6;
        }

        // Colorear variaciones
        if (varColumns.includes(hook.column.index)) {
          const raw = String(hook.cell.raw || "");
          if (raw.startsWith("+") && raw !== "+0") {
            hook.cell.styles.textColor = [40, 48, 57];
            hook.cell.styles.fontStyle = "normal";
          } else if (raw.startsWith("-")) {
            hook.cell.styles.textColor = [180, 35, 24];
            hook.cell.styles.fontStyle = "normal";
          } else {
            hook.cell.styles.textColor = colors.muted;
          }
        }
      }
    },
    didDrawCell: (hook: CellHookData) => {
      const { doc: tableDoc, column, row, cell } = hook;
      if (row.section !== "body") return;

      // 1. Dibujar título oscuro + subtítulo gris claro en columna 0 (Localidades / Top 30)
      if (column.index === 0 && twoLineCol0) {
        const rawStr = String(cell.raw || "");
        const [line1 = "", line2 = ""] = rawStr.split("\n");
        const x = cell.x + 2;
        const topY = cell.y + 3.2;

        tableDoc.setFont("helvetica", "bold");
        tableDoc.setFontSize(6.8);
        tableDoc.setTextColor(35, 45, 58); // Oscuro fuerte
        tableDoc.text(line1, x, topY, { maxWidth: cell.width - 3 });

        if (line2) {
          tableDoc.setFont("helvetica", "normal");
          tableDoc.setFontSize(5.7);
          tableDoc.setTextColor(115, 126, 138); // Gris claro suave
          tableDoc.text(line2, x, topY + 2.9, { maxWidth: cell.width - 3 });
        }
      }

      // 2. Dibujar barrita de cobertura debajo del porcentaje
      if (coverageValues && column.index === coverageColumn) {
        const value = Math.max(0, Math.min(100, coverageValues[row.index] || 0));
        const x = cell.x + 3;
        const y = cell.y + cell.height - 1.5;
        const width = Math.max(2, cell.width - 5);
        tableDoc.setFillColor(228, 234, 241);
        tableDoc.rect(x, y, width, 0.85, "F");
        if (value > 0) {
          const barColor = getCoverageColor(value);
          tableDoc.setFillColor(...barColor);
          tableDoc.rect(x, y, (width * value) / 100, 0.85, "F");
        }
      }
    },
  });

  // =========================================================================
  // PÁGINA 1: PORTADA COMPARATIVA
  // =========================================================================
  addHeader();
  addSectionTitle(
    "Alcance territorial del seguimiento de embarazos",
    `Provincia de Corrientes | Comparativo: ${fullT0} y ${fullT1}`
  );

  const covT1 = coverage(resT1.embarazos, resT1.controladas);
  const covT0 = coverage(resT0.embarazos, resT0.controladas);
  const diffEmb = resT1.embarazos - resT0.embarazos;
  const pctDiffEmb = resT0.embarazos > 0 ? (diffEmb * 100) / resT0.embarazos : 0;
  const diffCtrl = resT1.controladas - resT0.controladas;
  const pctDiffCtrl = resT0.controladas > 0 ? (diffCtrl * 100) / resT0.controladas : 0;
  const diffCovPp = covT1 - covT0;

  const summaryY = 47;
  const summaryGap = 4;
  const summaryWidth = (contentWidth - summaryGap * 2) / 3;
  const summaryCards = [
    {
      label: "EMBARAZOS EN CURSO",
      value: formatNumber(resT1.embarazos),
      line1: `${shortT0}: ${formatNumber(resT0.embarazos)}`,
      line2: `${formatSignedInt(diffEmb)} | ${formatSignedPct(pctDiffEmb)}`,
      color: colors.navy,
    },
    {
      label: "CONTROLADAS EN 40 DÍAS",
      value: formatNumber(resT1.controladas),
      line1: `${shortT0}: ${formatNumber(resT0.controladas)}`,
      line2: `${formatSignedInt(diffCtrl)} | ${formatSignedPct(pctDiffCtrl)}`,
      color: colors.green,
    },
    {
      label: "COBERTURA REPORTADA",
      value: formatPercent(covT1),
      line1: `${shortT0}: ${formatPercent(covT0)}`,
      line2: formatSignedPp(diffCovPp),
      color: colors.navy,
    },
  ];

  summaryCards.forEach((card, index) => {
    const x = margin + index * (summaryWidth + summaryGap);
    const cardH = 31;
    // Caja blanca con borde superior de color
    doc.setFillColor(...colors.white);
    doc.setDrawColor(...colors.rule);
    doc.setLineWidth(0.3);
    doc.roundedRect(x, summaryY, summaryWidth, cardH, 1.2, 1.2, "FD");
    doc.setFillColor(...card.color);
    doc.rect(x, summaryY, summaryWidth, 1.4, "F");

    doc.setFont("helvetica", "bold");
    doc.setFontSize(6.6);
    doc.setTextColor(...colors.muted);
    doc.text(card.label, x + 4, summaryY + 5.5);

    doc.setFont("helvetica", "bold");
    doc.setFontSize(17);
    doc.setTextColor(...colors.navy);
    doc.text(card.value, x + 4, summaryY + 15);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.2);
    doc.setTextColor(...colors.muted);
    doc.text(card.line1, x + 4, summaryY + 21.5);

    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.2);
    doc.setTextColor(...colors.text);
    doc.text(card.line2, x + 4, summaryY + 26.8);
  });

  // Tabla: Centros con embarazos y controles reportados
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.setTextColor(...colors.navy);
  doc.text("Centros con embarazos y controles reportados", margin, 89);

  const propT0 = resT0.efectoresConEmbarazos > 0 ? (resT0.efectoresConControl * 100) / resT0.efectoresConEmbarazos : 0;
  const propT1 = resT1.efectoresConEmbarazos > 0 ? (resT1.efectoresConControl * 100) / resT1.efectoresConEmbarazos : 0;
  const diffCentrosEmb = resT1.efectoresConEmbarazos - resT0.efectoresConEmbarazos;
  const diffCentrosCtrl = resT1.efectoresConControl - resT0.efectoresConControl;
  const diffPropPp = propT1 - propT0;

  autoTable(doc, {
    tableWidth: "wrap",
    startY: 93,
    margin: { left: margin, right: margin },
    head: [["Indicador", fullT0, fullT1, "Variación"]],
    body: [
      [
        "Centros con al menos un embarazo en curso",
        formatNumber(resT0.efectoresConEmbarazos),
        formatNumber(resT1.efectoresConEmbarazos),
        formatSignedInt(diffCentrosEmb),
      ],
      [
        "Centros con al menos una controlada en 40 días",
        formatNumber(resT0.efectoresConControl),
        formatNumber(resT1.efectoresConControl),
        formatSignedInt(diffCentrosCtrl),
      ],
      [
        "Proporción de centros con controladas",
        formatPercent(propT0),
        formatPercent(propT1),
        formatSignedPpShort(diffPropPp),
      ],
    ],
    columnStyles: {
      0: { cellWidth: 98, halign: "left" },
      1: { cellWidth: 28, halign: "right" },
      2: { cellWidth: 28, halign: "right" },
      3: { cellWidth: 30, halign: "right" },
    },
    ...cleanTableHooks(null, -1, [3], false),
  });

  // Bloque editorial limpio: Cómo leer este comparativo (sin caja gris)
  let introY = 132;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.setTextColor(...colors.navy);
  doc.text("Cómo leer este comparativo", margin, introY);
  introY += 6;

  const introParagraphs = [
    `Las columnas ${shortT0} y ${shortT1} muestran los valores guardados en cada cierre. Var. E es la diferencia de embarazos en curso; Var. C, la de controladas. El signo + indica aumento y el signo - disminución.`,
    `Cada corte conserva su propia ventana de controles: ${windowT0} y ${windowT1}, respectivamente, ambos extremos inclusive. La ventana implementada es diferencia de fechas entre 0 y 40 días.`,
    "Alcance: departamentos, todas las localidades y top 30 de centros del Interior (fuera de Capital), ordenados por volumen actual. Para esos 30 se muestran los mismos centros en ambas fechas; no se comparan dos rankings distintos.",
    "Interpretación: el cambio neto incluye altas, vencimientos de FPP, cierres, nuevas ingestas de SUMAR y rectificaciones. No equivale exclusivamente a una mejora o deterioro de la atención.",
    "Centros de carga: se cuentan códigos SISA con casos positivos en el snapshot, no usuarios ni accesos. La asignación del corte puede corresponder a una maternidad de destino.",
  ];

  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.8);
  doc.setTextColor(...colors.text);
  introParagraphs.forEach((p) => {
    const lines = doc.splitTextToSize(p, contentWidth);
    doc.text(lines, margin, introY);
    introY += lines.length * 3.8 + 3;
  });

  // =========================================================================
  // PÁGINA 2: COMPARATIVO POR DEPARTAMENTO
  // =========================================================================
  doc.addPage();
  addHeader();
  addSectionTitle(
    "Embarazos y controladas por departamento",
    `Comparación de los dos cortes | Orden descendente por embarazos al ${fullT1}`
  );

  const deptCovT1 = data.departamentos.map((r) => coverage(r.embarazos, r.controladas));
  const deptTotals = data.departamentos.reduce(
    (acc, r) => ({
      embT0: acc.embT0 + (r.embarazosAnt || 0),
      embT1: acc.embT1 + r.embarazos,
      ctrlT0: acc.ctrlT0 + (r.controladasAnt || 0),
      ctrlT1: acc.ctrlT1 + r.controladas,
    }),
    { embT0: 0, embT1: 0, ctrlT0: 0, ctrlT1: 0 }
  );

  autoTable(doc, {
    tableWidth: "wrap",
    startY: 43,
    margin: { left: margin, right: margin, bottom: 20, top: 28 },
    head: [[
      "Territorio / centro",
      `En curso\n${shortT0}`,
      `En curso\n${shortT1}`,
      "Var.\nE",
      `Control.\n${shortT0}`,
      `Control.\n${shortT1}`,
      "Var.\nC",
      `Cobertura\n${shortT1}`,
    ]],
    body: data.departamentos.map((r, idx) => {
      const e0 = r.embarazosAnt || 0;
      const e1 = r.embarazos;
      const c0 = r.controladasAnt || 0;
      const c1 = r.controladas;
      return [
        r.nombre,
        formatNumber(e0),
        formatNumber(e1),
        formatSignedInt(e1 - e0),
        formatNumber(c0),
        formatNumber(c1),
        formatSignedInt(c1 - c0),
        e1 > 0 ? formatPercent(deptCovT1[idx]) : "-",
      ];
    }),
    foot: [[
      "TOTAL PROVINCIAL",
      formatNumber(deptTotals.embT0),
      formatNumber(deptTotals.embT1),
      formatSignedInt(deptTotals.embT1 - deptTotals.embT0),
      formatNumber(deptTotals.ctrlT0),
      formatNumber(deptTotals.ctrlT1),
      formatSignedInt(deptTotals.ctrlT1 - deptTotals.ctrlT0),
      formatPercent(coverage(deptTotals.embT1, deptTotals.ctrlT1)),
    ]],
    columnStyles: {
      0: { cellWidth: 62, halign: "left" },
      1: { cellWidth: 16, halign: "right" },
      2: { cellWidth: 16, halign: "right" },
      3: { cellWidth: 15, halign: "right" },
      4: { cellWidth: 16, halign: "right" },
      5: { cellWidth: 16, halign: "right" },
      6: { cellWidth: 15, halign: "right" },
      7: { cellWidth: 28, halign: "right", fontStyle: "bold" },
    },
    didDrawPage: () => addHeader(),
    ...cleanTableHooks(deptCovT1, 7, [3, 6], false),
  });

  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.2);
  doc.setTextColor(...colors.muted);
  doc.text(
    "La cobertura corresponde al corte actual. En curso y controladas conservan el mismo universo de cada snapshot. Se incluyen las filas sin territorio identificado para conciliar los totales provinciales.",
    margin,
    pageHeight - 17,
    { maxWidth: contentWidth }
  );

  // =========================================================================
  // PÁGINAS 3+: COMPARATIVO POR LOCALIDAD (FILAS COMPACTAS CON DOBLE LÍNEA)
  // =========================================================================
  doc.addPage();
  addHeader();
  addSectionTitle(
    "Comparativo por localidad",
    `Todas las localidades de ambos cortes (${data.localidades.length}) | Orden por embarazos en curso al ${shortT1}`
  );

  const locCovT1 = data.localidades.map((r) => coverage(r.embarazos, r.controladas));
  const locTotals = data.localidades.reduce(
    (acc, r) => ({
      embT0: acc.embT0 + (r.embarazosAnt || 0),
      embT1: acc.embT1 + r.embarazos,
      ctrlT0: acc.ctrlT0 + (r.controladasAnt || 0),
      ctrlT1: acc.ctrlT1 + r.controladas,
    }),
    { embT0: 0, embT1: 0, ctrlT0: 0, ctrlT1: 0 }
  );

  autoTable(doc, {
    tableWidth: "wrap",
    startY: 43,
    margin: { left: margin, right: margin, bottom: 21, top: 28 },
    head: [[
      "Territorio / centro",
      `En curso\n${shortT0}`,
      `En curso\n${shortT1}`,
      "Var.\nE",
      `Control.\n${shortT0}`,
      `Control.\n${shortT1}`,
      "Var.\nC",
      `Cobertura\n${shortT1}`,
    ]],
    body: data.localidades.map((r, idx) => {
      const e0 = r.embarazosAnt || 0;
      const e1 = r.embarazos;
      const c0 = r.controladasAnt || 0;
      const c1 = r.controladas;
      return [
        `${cleanLabel(r.nombre)}\n${cleanLabel(r.departamento || "Sin departamento")}`,
        formatNumber(e0),
        formatNumber(e1),
        formatSignedInt(e1 - e0),
        formatNumber(c0),
        formatNumber(c1),
        formatSignedInt(c1 - c0),
        e1 > 0 ? formatPercent(locCovT1[idx]) : "-",
      ];
    }),
    foot: [[
      "TOTAL PROVINCIAL",
      formatNumber(locTotals.embT0),
      formatNumber(locTotals.embT1),
      formatSignedInt(locTotals.embT1 - locTotals.embT0),
      formatNumber(locTotals.ctrlT0),
      formatNumber(locTotals.ctrlT1),
      formatSignedInt(locTotals.ctrlT1 - locTotals.ctrlT0),
      formatPercent(coverage(locTotals.embT1, locTotals.ctrlT1)),
    ]],
    showHead: "everyPage",
    showFoot: "lastPage",
    columnStyles: {
      0: { cellWidth: 62, halign: "left" },
      1: { cellWidth: 16, halign: "right" },
      2: { cellWidth: 16, halign: "right" },
      3: { cellWidth: 15, halign: "right" },
      4: { cellWidth: 16, halign: "right" },
      5: { cellWidth: 16, halign: "right" },
      6: { cellWidth: 15, halign: "right" },
      7: { cellWidth: 28, halign: "right", fontStyle: "bold" },
    },
    didDrawPage: () => {
      addHeader();
      doc.setFont("helvetica", "normal");
      doc.setFontSize(7);
      doc.setTextColor(...colors.muted);
      doc.text(
        "Departamento y localidad del efector, no del domicilio de la embarazada. El catálogo actual se aplica a ambos cortes; sus rectificaciones pueden cambiar el agrupamiento territorial histórico, pero no los totales guardados.",
        margin,
        pageHeight - 17,
        { maxWidth: contentWidth }
      );
    },
    ...cleanTableHooks(locCovT1, 7, [3, 6], true),
  });

  // =========================================================================
  // PÁGINAS SIGUIENTES: TOP 30 CENTROS DEL INTERIOR (15 POR PÁGINA)
  // =========================================================================
  const topRows = data.topInterior;
  const topTotals = topRows.reduce(
    (acc, r) => ({
      embT0: acc.embT0 + (r.embarazosAnt || 0),
      embT1: acc.embT1 + r.embarazos,
      ctrlT0: acc.ctrlT0 + (r.controladasAnt || 0),
      ctrlT1: acc.ctrlT1 + r.controladas,
    }),
    { embT0: 0, embT1: 0, ctrlT0: 0, ctrlT1: 0 }
  );

  const pageSizeTop = 15;
  const totalTopPages = Math.max(1, Math.ceil(topRows.length / pageSizeTop));

  for (let chunkIdx = 0; chunkIdx < totalTopPages; chunkIdx++) {
    const slice = topRows.slice(chunkIdx * pageSizeTop, (chunkIdx + 1) * pageSizeTop);
    const sliceCov = slice.map((r) => coverage(r.embarazos, r.controladas));
    const isLastTopPage = chunkIdx === totalTopPages - 1;

    doc.addPage();
    addHeader();
    addSectionTitle(
      `Top ${topRows.length} centros del Interior | ${chunkIdx + 1}/${totalTopPages}`,
      "Centros seleccionados por volumen actual | Se comparan los mismos SISA en ambas fechas"
    );

    autoTable(doc, {
      tableWidth: "wrap",
      startY: 43,
      margin: { left: margin, right: margin, bottom: 21, top: 28 },
      head: [[
        "Territorio / centro",
        `En curso\n${shortT0}`,
        `En curso\n${shortT1}`,
        "Var.\nE",
        `Control.\n${shortT0}`,
        `Control.\n${shortT1}`,
        "Var.\nC",
        `Cobertura\n${shortT1}`,
      ]],
      body: slice.map((r, idx) => {
        const rank = String(chunkIdx * pageSizeTop + idx + 1).padStart(2, "0");
        const e0 = r.embarazosAnt || 0;
        const e1 = r.embarazos;
        const c0 = r.controladasAnt || 0;
        const c1 = r.controladas;
        return [
          `${rank}. ${cleanLabel(r.efector)}\n${cleanLabel(r.localidad)} | ${cleanLabel(r.departamento || "")}`,
          formatNumber(e0),
          formatNumber(e1),
          formatSignedInt(e1 - e0),
          formatNumber(c0),
          formatNumber(c1),
          formatSignedInt(c1 - c0),
          e1 > 0 ? formatPercent(sliceCov[idx]) : "-",
        ];
      }),
      ...(isLastTopPage
        ? {
            foot: [[
              `TOTAL DE LOS MISMOS ${topRows.length} CENTROS`,
              formatNumber(topTotals.embT0),
              formatNumber(topTotals.embT1),
              formatSignedInt(topTotals.embT1 - topTotals.embT0),
              formatNumber(topTotals.ctrlT0),
              formatNumber(topTotals.ctrlT1),
              formatSignedInt(topTotals.ctrlT1 - topTotals.ctrlT0),
              formatPercent(coverage(topTotals.embT1, topTotals.ctrlT1)),
            ]],
          }
        : {}),
      columnStyles: {
        0: { cellWidth: 62, halign: "left" },
        1: { cellWidth: 16, halign: "right" },
        2: { cellWidth: 16, halign: "right" },
        3: { cellWidth: 15, halign: "right" },
        4: { cellWidth: 16, halign: "right" },
        5: { cellWidth: 16, halign: "right" },
        6: { cellWidth: 15, halign: "right" },
        7: { cellWidth: 28, halign: "right", fontStyle: "bold" },
      },
      ...cleanTableHooks(sliceCov, 7, [3, 6], true),
    });

    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.2);
    doc.setTextColor(...colors.muted);
    doc.text(
      "Controladas = controles reportados en POF. Los hospitales y maternidades pueden tener atención no disponible en esa fuente. Este reporte no incorpora controles de HCE.",
      margin,
      pageHeight - 17,
      { maxWidth: contentWidth }
    );
  }

  // =========================================================================
  // ÚLTIMA PÁGINA: ALCANCE DE CENTROS, CONCILIACIÓN Y TRAZABILIDAD
  // =========================================================================
  doc.addPage();
  addHeader();
  addSectionTitle(
    "Alcance de centros y conciliación",
    "Conteo por código SISA presente en cada snapshot final"
  );

  let cursorY = 43;
  autoTable(doc, {
    tableWidth: "wrap",
    startY: cursorY,
    margin: { left: margin, right: margin },
    head: [["Identificación del corte", fullT0, fullT1, "Variación"]],
    body: [
      [
        "Embarazos en curso",
        formatNumber(resT0.embarazos),
        formatNumber(resT1.embarazos),
        formatSignedInt(resT1.embarazos - resT0.embarazos),
      ],
      [
        "Controladas en 40 días",
        formatNumber(resT0.controladas),
        formatNumber(resT1.controladas),
        formatSignedInt(resT1.controladas - resT0.controladas),
      ],
      [
        "Centros con embarazos en curso",
        formatNumber(resT0.efectoresConEmbarazos),
        formatNumber(resT1.efectoresConEmbarazos),
        formatSignedInt(resT1.efectoresConEmbarazos - resT0.efectoresConEmbarazos),
      ],
      [
        "Centros con controladas",
        formatNumber(resT0.efectoresConControl),
        formatNumber(resT1.efectoresConControl),
        formatSignedInt(resT1.efectoresConControl - resT0.efectoresConControl),
      ],
      [
        "SISA con casos, sin coincidencia en el catálogo actual",
        formatNumber(resT0.codigosSinCatalogo),
        formatNumber(resT1.codigosSinCatalogo),
        formatSignedInt(resT1.codigosSinCatalogo - resT0.codigosSinCatalogo),
      ],
      [
        "Embarazos sin código SISA",
        formatNumber(resT0.embarazosSinSisa),
        formatNumber(resT1.embarazosSinSisa),
        formatSignedInt(resT1.embarazosSinSisa - resT0.embarazosSinSisa),
      ],
    ],
    columnStyles: {
      0: { cellWidth: 98, halign: "left" },
      1: { cellWidth: 28, halign: "right" },
      2: { cellWidth: 28, halign: "right" },
      3: { cellWidth: 30, halign: "right" },
    },
    didDrawPage: ({ cursor }) => {
      if (cursor) cursorY = cursor.y;
    },
    ...cleanTableHooks(null, -1, [3], false),
  });

  cursorY += 8;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.setTextColor(...colors.navy);
  doc.text("Conciliación del corte actual", margin, cursorY);

  autoTable(doc, {
    tableWidth: "wrap",
    startY: cursorY + 3,
    margin: { left: margin, right: margin },
    head: [["Concepto", `Snapshot ${shortT1}`, "Padrón al exportar", "Diferencia"]],
    body: [
      [
        "Embarazos en curso",
        formatNumber(resT1.embarazos),
        formatNumber(data.conciliacion.embarazosVigentes),
        formatSignedInt(data.conciliacion.diferenciaEmbarazos),
      ],
      [
        "Controladas en 40 días",
        formatNumber(resT1.controladas),
        formatNumber(data.conciliacion.controladasVigentes),
        formatSignedInt(data.conciliacion.diferenciaControladas),
      ],
    ],
    columnStyles: {
      0: { cellWidth: 98, halign: "left" },
      1: { cellWidth: 28, halign: "right" },
      2: { cellWidth: 28, halign: "right" },
      3: { cellWidth: 30, halign: "right" },
    },
    didDrawPage: ({ cursor }) => {
      if (cursor) cursorY = cursor.y;
    },
    ...cleanTableHooks(null, -1, [], false),
  });

  let finalY = cursorY + 9;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.setTextColor(...colors.navy);
  doc.text("Criterios y salvedades", margin, finalY);
  finalY += 5.5;

  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.6);
  doc.setTextColor(...colors.text);
  const notes = [
    `Los valores históricos se leen de indicadores_establecimientos; no se recalculan desde el padrón actual. No se dispone aquí de una conciliación del padrón vivo al ${shortT0}, por lo que no se la reconstruye ni se la presume.`,
    "Cobertura = controladas / embarazos en curso. Los porcentajes se redondean a un decimal; las diferencias de cobertura se expresan en puntos porcentuales. Los cambios son descriptivos, no una atribución causal.",
    "Se conserva la atribución a maternidades y las demás reglas ya aplicadas en cada snapshot. La falta de control reportado no demuestra ausencia de atención. Datos consolidados de la red MSP: controles POF, sin HCE.",
    "El informe describe registros disponibles. No es un padrón completo ni valida requisitos individuales para ayudas.",
  ];
  notes.forEach((note) => {
    const lines = doc.splitTextToSize(note, contentWidth);
    doc.text(lines, margin, finalY);
    finalY += lines.length * 3.7 + 2.2;
  });

  finalY += 3;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.setTextColor(...colors.navy);
  doc.text("Trazabilidad de las fuentes", margin, finalY);
  finalY += 5.5;

  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.6);
  doc.setTextColor(...colors.text);
  const traceLines = [
    `Corte ${fullT0}: snapshot ${data.comparativo?.batchIdAnterior || "no informado"}; ETL ${data.comparativo?.fuenteBatchEtlAnterior || "no informado"}; ${formatNumber(resT0.efectoresConEmbarazos)} filas. Ventana: ${windowT0}.`,
    `Corte ${fullT1}: snapshot ${data.batchId || "no informado"}; ETL ${data.fuenteBatchEtl || "no informado"}; ${formatNumber(resT1.efectoresConEmbarazos)} filas. Ventana: ${windowT1}.`,
  ];
  traceLines.forEach((line) => {
    doc.text(line, margin, finalY);
    finalY += 4.5;
  });

  addFooter();
  const stampT0 = String(fechaT0 || "").slice(0, 10);
  const stampT1 = String(fechaT1 || generatedAt.toISOString()).slice(0, 10);
  doc.save(`SegEm_Alcance_Territorial_Comparativo_${stampT0}_${stampT1}_Top30.pdf`);
}