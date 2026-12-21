import jsPDF from "jspdf";
import {
  drawPdfBrandHeader,
  drawPdfTitleBlock,
  loadPdfInstitutionalLogo,
  PDF_COLORS,
  styledAutoTable as autoTable,
} from "./pdfTheme";

export interface ReporteStatsProps {
  tipoEfector: "CAPS" | "SAPS";
  fechaCorte: string | null;
  rangoTexto: string;
  padronProvincial: number;
  capital: { TOTAL: number; CAPS: number; SAPS: number; HOSPITAL: number };
  interior: { TOTAL: number; CAPS_SAPS?: number; CAPS?: number; SAPS?: number; HOSPITAL: number };
  totalBase: number;
  totalCtrl: number;
  pctCobertura: string;
  totalAtrasadas: number;
  pctAtrasadas: string;
  porVencerCount: number;
  pctSegAdecuado: string;
  coberturaSalud: { publica: number; obraSocial: number; sinRegistro: number };
  efectores: any[];
  usuarioGenerador: string;
}

function formatDate(value: string | null) {
  if (!value) return "Sin dato";
  const [year, month, day] = value.slice(0, 10).split("-");
  return year && month && day ? `${day}/${month}/${year}` : value;
}

function cleanName(value: string) {
  return String(value || "")
    .replace(/^"+|"+$/g, "")
    .replace(/""/g, '"')
    .trim();
}

export async function generarReporteStatsPDF(props: ReporteStatsProps) {
  const {
    tipoEfector,
    fechaCorte,
    rangoTexto,
    totalBase,
    totalCtrl,
    pctCobertura,
    totalAtrasadas,
    pctAtrasadas,
    porVencerCount,
    pctSegAdecuado,
    efectores,
    usuarioGenerador,
  } = props;

  const doc = new jsPDF({
    orientation: "portrait",
    unit: "mm",
    format: "a4",
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = 14;
  const contentW = pageWidth - marginX * 2;
  let currentY = 10;
  const fechaCorteTexto = formatDate(fechaCorte);

  // Paleta unificada (tonos más suaves y prolijos)
  const C_NAVY: [number, number, number] = [43, 76, 126];       // Azul institucional
  const C_VERDE: [number, number, number] = [62, 146, 110];     // Verde salvia
  const C_CORAL: [number, number, number] = [204, 96, 88];      // Coral apagado
  const C_AMBAR: [number, number, number] = [217, 145, 38];     // Ámbar suave
  const C_GRIS: [number, number, number] = [203, 213, 225];     // Gris pizarra suave
  const C_TRACK: [number, number, number] = [232, 239, 246];    // Fondo de barra
  const C_SOMBRA: [number, number, number] = [232, 237, 243];   // Sombra sutil
  const C_BORDE: [number, number, number] = [218, 225, 234];    // Borde fino

  // Helper para dibujar card redondeada con sombra y franja superior
  const drawSoftCard = (
    x: number,
    y: number,
    w: number,
    h: number,
    accentColor: [number, number, number]
  ) => {
    doc.setFillColor(...C_SOMBRA);
    doc.roundedRect(x + 0.6, y + 0.8, w, h, 2, 2, "F");

    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(...C_BORDE);
    doc.setLineWidth(0.25);
    doc.roundedRect(x, y, w, h, 2, 2, "FD");

    doc.setFillColor(...accentColor);
    doc.roundedRect(x + 1.2, y, w - 2.4, 1.2, 0.6, 0.6, "F");
  };

  const logoInstitucional = await loadPdfInstitutionalLogo();
  drawPdfBrandHeader(doc, logoInstitucional, marginX);
  currentY = drawPdfTitleBlock(
    doc,
    `Monitoreo y Cobertura de Embarazos · ${tipoEfector} Capital`,
    `Corte de datos: ${fechaCorteTexto}  |  Período evaluado: ${rangoTexto}  |  Controles en ventana de 40 días`,
    marginX
  );

  // Ordenar siempre de MAYOR a MENOR cobertura (y en empate, mayor padrón primero).
  // Los que tienen padrón 0 van al final.
  const efectoresOrdenados = [...efectores].sort((a, b) => {
    const pA = Number(a.p1 ?? a.padronAct ?? 0);
    const pB = Number(b.p1 ?? b.padronAct ?? 0);
    const hasA = pA > 0 ? 1 : 0;
    const hasB = pB > 0 ? 1 : 0;
    if (hasA !== hasB) return hasB - hasA;

    const cA = Number(a.ctrlAct ?? a.controladas_act ?? 0);
    const cB = Number(b.ctrlAct ?? b.controladas_act ?? 0);
    const covA = Number(a.cov ?? a.cobAct ?? (pA > 0 ? (cA * 100) / pA : 0));
    const covB = Number(b.cov ?? b.cobAct ?? (pB > 0 ? (cB * 100) / pB : 0));
    if (covB !== covA) return covB - covA;
    if (pB !== pA) return pB - pA;

    return cleanName(a.name || a.capsName || "").localeCompare(cleanName(b.name || b.capsName || ""));
  });

  const conPadron = efectoresOrdenados.filter((e) => Number(e.p1 ?? e.padronAct ?? 0) > 0).length;
  const sinPadron = efectoresOrdenados.length - conPadron;

  const conCobertura = efectoresOrdenados.filter((e) => {
    const p = Number(e.p1 ?? e.padronAct ?? 0);
    const c = Number(e.ctrlAct ?? e.controladas_act ?? 0);
    return p > 0 && c > 0;
  }).length;
  const enCero = Math.max(0, conPadron - conCobertura);
  const totalEf = efectoresOrdenados.length || 1;
  const pctEfCov = (conCobertura / totalEf) * 100;
  const pctEfCero = (enCero / totalEf) * 100;

  // =========================================================================
  // 2. RESUMEN EXCLUSIVO DEL EFECTOR (CAPS / SAPS) — SOLO ESTADO DE CONTROLES
  // =========================================================================
  const summaryH = 26;
  drawSoftCard(marginX, currentY, contentW, summaryH, C_NAVY);

  // Columna izquierda: Total del efector
  const colIzqW = 46;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(6.5);
  doc.setTextColor(...PDF_COLORS.muted);
  doc.text(`PADRÓN ACTIVO ${tipoEfector}`, marginX + 5, currentY + 6.2);

  doc.setFont("helvetica", "bold");
  doc.setFontSize(21);
  doc.setTextColor(...C_NAVY);
  doc.text(totalBase.toLocaleString("es-AR"), marginX + 5, currentY + 14.8);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(6.8);
  doc.setTextColor(...PDF_COLORS.text);
  doc.text("embarazadas activas", marginX + 5, currentY + 19.2);

  doc.setFontSize(6);
  doc.setTextColor(...PDF_COLORS.muted);
  doc.text(`Datos al ${fechaCorteTexto}`, marginX + 5, currentY + 23.2);

  // Separador vertical suave
  doc.setDrawColor(...C_BORDE);
  doc.setLineWidth(0.25);
  doc.line(marginX + colIzqW, currentY + 4, marginX + colIzqW, currentY + summaryH - 4);

  // Columna derecha: Solo barra de Estado de controles (40 días)
  const bx = marginX + colIzqW + 6;
  const bw = contentW - colIzqW - 11;
  const bh = 6.5;
  const gap = 0.7;

  const drawBarLabel = (
    texto: string,
    x: number,
    y: number,
    w: number,
    color: [number, number, number]
  ) => {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(6.2);
    if (w >= doc.getTextWidth(texto) + 3) {
      doc.setTextColor(...color);
      doc.text(texto, x + w / 2, y + bh / 2 + 1.1, { align: "center" });
    }
  };

  let by = currentY + 7.2;
  const pctCtrlNum = totalBase > 0 ? (totalCtrl * 100) / totalBase : 0;
  const wCtrl = (pctCtrlNum / 100) * bw;
  const wAtr = Math.max(0, bw - wCtrl);

  doc.setFont("helvetica", "bold");
  doc.setFontSize(7.2);
  doc.setTextColor(...C_NAVY);
  doc.text(`Estado de controles (40 días) · ${efectoresOrdenados.length} ${tipoEfector}`, bx, by);

  by += 2.2;
  if (wCtrl > 0) {
    doc.setFillColor(...C_VERDE);
    doc.roundedRect(bx, by, Math.max(1, wCtrl - (wAtr > 0 ? gap : 0)), bh, 1.3, 1.3, "F");
    drawBarLabel(`${totalCtrl} (${pctCobertura}%)`, bx, by, wCtrl, [255, 255, 255]);
  }
  if (wAtr > 0) {
    const xAtr = bx + wCtrl;
    doc.setFillColor(...C_CORAL);
    doc.roundedRect(xAtr, by, wAtr, bh, 1.3, 1.3, "F");
    drawBarLabel(`${totalAtrasadas} (${pctAtrasadas}%)`, xAtr, by, wAtr, [255, 255, 255]);
  }

  // Glosario compacto de los 2 colores de la barra
  const legY = currentY + summaryH - 4.2;
  const legendItems: { color: [number, number, number]; label: string }[] = [
    { color: C_VERDE, label: "Al día (control <= 40 días)" },
    { color: C_CORAL, label: "Atrasadas (sin control > 40 días)" },
  ];

  let lx = bx;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(6);
  legendItems.forEach((item) => {
    doc.setFillColor(...item.color);
    doc.roundedRect(lx, legY - 2.1, 2.7, 2.7, 0.6, 0.6, "F");
    doc.setTextColor(100, 116, 139);
    doc.text(item.label, lx + 3.8, legY);
    lx += doc.getTextWidth(item.label) + 12;
  });

  currentY += summaryH + 5;

  // =========================================================================
  // 3. TARJETAS KPI REDONDEADAS (MISMO ESTILO Y PALETA SUAVE)
  // =========================================================================
  const cardW = (contentW - 9) / 4;
  const cardH = 21;

  const kpis = [
    {
      label: "CONTROLES AL DÍA",
      val: totalCtrl.toLocaleString("es-AR"),
      pct: `${pctCobertura}%`,
      sub: "En últimos 40 días",
      accent: C_VERDE,
    },
    {
      label: "CONTROLES ATRASADOS",
      val: totalAtrasadas.toLocaleString("es-AR"),
      pct: `${pctAtrasadas}%`,
      sub: "Sin control > 40 días",
      accent: C_CORAL,
    },
    {
      label: "POR VENCER SIN TURNO",
      val: porVencerCount.toLocaleString("es-AR"),
      pct: "",
      sub: "Vence en 10 días",
      accent: C_AMBAR,
    },
    {
      label: "SEGUIMIENTO ADECUADO",
      val: pctSegAdecuado,
      pct: "",
      sub: "Pauta según trimestre",
      accent: C_NAVY,
    },
  ];

  kpis.forEach((k, i) => {
    const x = marginX + i * (cardW + 3);
    drawSoftCard(x, currentY, cardW, cardH, k.accent);

    doc.setFont("helvetica", "bold");
    doc.setFontSize(6);
    doc.setTextColor(...PDF_COLORS.muted);
    doc.text(k.label, x + 3.5, currentY + 5.8);

    doc.setFont("helvetica", "bold");
    doc.setFontSize(14.5);
    doc.setTextColor(...k.accent);
    doc.text(k.val, x + 3.5, currentY + 13.2);

    if (k.pct) {
      const valWidth = doc.getTextWidth(k.val);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(8.2);
      doc.setTextColor(...k.accent);
      doc.text(k.pct, x + 3.5 + valWidth + 2, currentY + 13.2);
    }

    doc.setFont("helvetica", "normal");
    doc.setFontSize(6);
    doc.setTextColor(...PDF_COLORS.muted);
    doc.text(k.sub, x + 3.5, currentY + 17.8);
  });

  currentY += cardH + 6.5;

  // =========================================================================
  // 4. TABLA NOMINAL: ORDENADA DE MAYOR A MENOR COBERTURA
  // =========================================================================
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9.5);
  doc.setTextColor(...C_NAVY);
  doc.text(`Detalle por ${tipoEfector} - Controles al Día (mayor a menor cobertura)`, marginX, currentY);

  currentY += 3.5;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(6.6);
  doc.setTextColor(...PDF_COLORS.muted);
  doc.text(
    "La barra completa representa el padrón activo; el color indica cobertura (85% o más: verde, 70-84%: ámbar, menos de 70%: coral).",
    marginX,
    currentY
  );

  currentY += 2.5;

  const maxPadron = Math.max(1, ...efectoresOrdenados.map((e) => Number(e.p1 ?? e.padronAct ?? 0)));

  const tableRows = efectoresOrdenados.map((e) => {
    const nombreLimpio = cleanName(e.name || e.capsName || "");
    const pAct = Number(e.p1 ?? e.padronAct ?? 0);
    const cAct = Number(e.ctrlAct ?? e.controladas_act ?? 0);
    const cov = Number(e.cov ?? e.cobAct ?? (pAct > 0 ? (cAct * 100) / pAct : 0));
    const covTxt = pAct > 0 ? `${cov.toFixed(1).replace(".", ",")}%` : "S/D";

    return [
      nombreLimpio,
      "", // Barra dibujada en didDrawCell
      `${pAct} (${cAct})`,
      covTxt,
      e.ultimoUsoTexto || "Sin dato",
    ];
  });

  autoTable(doc, {
    startY: currentY,
    margin: { left: marginX, right: marginX, bottom: 16 },
    head: [[
      `Establecimiento (${tipoEfector})`,
      "Proporción de Cobertura (40 días)",
      "Padrón (Ctrl)",
      "Cobertura",
      "Último Uso",
    ]],
    body: tableRows,
    showFoot: "lastPage",
    rowPageBreak: "avoid",
    foot: [[
      `TOTAL ${tipoEfector} (${efectoresOrdenados.length})`,
      "",
      `${totalBase} (${totalCtrl})`,
      `${pctCobertura}%`,
      "—",
    ]],
    theme: "striped",
    styles: {
      fontSize: 6.7,
      cellPadding: 1.6,
      valign: "middle",
      lineColor: C_BORDE,
      lineWidth: 0.15,
      textColor: PDF_COLORS.text,
    },
    headStyles: {
      fillColor: C_NAVY,
      textColor: [255, 255, 255],
      fontStyle: "bold",
      halign: "center",
    },
    footStyles: {
      fillColor: [232, 239, 246],
      textColor: C_NAVY,
      fontStyle: "bold",
      halign: "center",
    },
    columnStyles: {
      0: { cellWidth: 70, halign: "left", fontStyle: "bold" },
      1: { cellWidth: 54 },
      2: { cellWidth: 22, halign: "center", fontStyle: "bold" },
      3: { cellWidth: 18, halign: "center", fontStyle: "bold" },
      4: { cellWidth: 18, halign: "center" },
    },
    didParseCell: (dataCell) => {
      if (dataCell.section === "foot" && dataCell.column.index === 0) {
        dataCell.cell.styles.halign = "left";
      }
      if (dataCell.section === "body" && dataCell.column.index === 3) {
        const rowData = efectoresOrdenados[dataCell.row.index];
        if (rowData) {
          const p1 = Number(rowData.p1 ?? rowData.padronAct ?? 0);
          const covVal = Number(rowData.cov ?? rowData.cobAct ?? 0);
          if (p1 === 0) {
            dataCell.cell.styles.textColor = PDF_COLORS.muted;
          } else if (covVal >= 85) {
            dataCell.cell.styles.textColor = C_VERDE;
          } else if (covVal >= 70) {
            dataCell.cell.styles.textColor = C_AMBAR;
          } else {
            dataCell.cell.styles.textColor = C_CORAL;
          }
        }
      }
    },
    didDrawCell: (dataCell) => {
      if (dataCell.section === "body" && dataCell.column.index === 1) {
        const rowData = efectoresOrdenados[dataCell.row.index];
        if (!rowData) return;

        const p1 = Number(rowData.p1 ?? rowData.padronAct ?? 0);
        const ctrlAct = Number(rowData.ctrlAct ?? rowData.controladas_act ?? 0);
        const covVal = Number(rowData.cov ?? rowData.cobAct ?? (p1 > 0 ? (ctrlAct * 100) / p1 : 0));
        const covTexto = `${covVal.toFixed(1).replace(".", ",")}%`;

        const barX = dataCell.cell.x + 2;
        const barY = dataCell.cell.y + dataCell.cell.height / 2 - 2.3;
        const barMaxW = dataCell.cell.width - 4;
        const barH = 4.6;

        if (p1 > 0) {
          const baseTrackW = 16;
          const trackW = baseTrackW + (p1 / maxPadron) * (barMaxW - baseTrackW);
          doc.setFillColor(...C_TRACK);
          doc.roundedRect(barX, barY, trackW, barH, 1.1, 1.1, "F");

          if (ctrlAct > 0) {
            const fillColor = covVal >= 85 ? C_VERDE : covVal >= 70 ? C_AMBAR : C_CORAL;
            const fillW = Math.max(12, (ctrlAct / p1) * trackW);
            doc.setFillColor(...fillColor);
            doc.roundedRect(barX, barY, Math.min(trackW, fillW), barH, 1.1, 1.1, "F");
            doc.setFont("helvetica", "bold");
            doc.setFontSize(5.4);
            doc.setTextColor(255, 255, 255);
            doc.text(covTexto, barX + 2, barY + 3.2);
          } else {
            doc.setFont("helvetica", "bold");
            doc.setFontSize(5.4);
            doc.setTextColor(...PDF_COLORS.muted);
            doc.text("0,0%", barX + 2, barY + 3.2);
          }
        } else {
          doc.setFont("helvetica", "normal");
          doc.setFontSize(5.4);
          doc.setTextColor(...PDF_COLORS.muted);
          doc.text("Sin padrón", barX + 2, barY + 3.2);
        }
      }
    },
  });

  // =========================================================================
  // 5. PIE DE PÁGINA Y NOTAS METODOLÓGICAS (EN CARD REDONDEADA)
  // =========================================================================
  const totalPages = (doc as any).internal.getNumberOfPages();

  for (let i = 1; i <= totalPages; i++) {
    doc.setPage(i);

    if (i === totalPages) {
      const finalY = (doc as any).lastAutoTable.finalY + 5;
      const noteH = 14.5;
      if (finalY + noteH < pageHeight - 12) {
        doc.setFillColor(248, 250, 252);
        doc.setDrawColor(...C_BORDE);
        doc.setLineWidth(0.2);
        doc.roundedRect(marginX, finalY, contentW, noteH, 1.6, 1.6, "FD");

        doc.setFont("helvetica", "bold");
        doc.setFontSize(6.5);
        doc.setTextColor(...C_NAVY);
        doc.text("Aclaración metodológica y reglas de conteo oficial:", marginX + 3.5, finalY + 4.2);

        doc.setFont("helvetica", "normal");
        doc.setFontSize(6.1);
        doc.setTextColor(...PDF_COLORS.muted);
        doc.text("• Cobertura: controles registrados en los últimos 40 días sobre total de embarazadas en padrón activo.", marginX + 3.5, finalY + 7.4);
        doc.text("• Derivaciones: no se computan al efector barrial las pacientes derivadas a maternidades u hospitales cabecera.", marginX + 3.5, finalY + 10.2);
        doc.text("• Fuente oficial: Padrón SUMAR y base nominal provincial POF conciliada en SegEm.", marginX + 3.5, finalY + 13);
      }
    }

    doc.setDrawColor(...C_BORDE);
    doc.setLineWidth(0.25);
    doc.line(marginX, pageHeight - 9, pageWidth - marginX, pageHeight - 9);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(6.5);
    doc.setTextColor(...PDF_COLORS.muted);
    doc.text(
      `SegEm · Corte ${fechaCorteTexto} | Generado por: ${usuarioGenerador || "Administrador"}`,
      marginX,
      pageHeight - 5.5
    );

    doc.text(`Página ${i} de ${totalPages}`, pageWidth - marginX, pageHeight - 5.5, { align: "right" });
  }

  const fechaStr = fechaCorte?.slice(0, 10) || new Date().toISOString().split("T")[0];
  doc.save(`SegEm_Reporte_${tipoEfector}_${fechaStr}.pdf`);
}