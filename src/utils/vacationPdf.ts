import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import type { VacationOverviewResponse } from '../types/index.ts';

const MONTH_NAMES_PT = [
  'Janeiro',
  'Fevereiro',
  'Março',
  'Abril',
  'Maio',
  'Junho',
  'Julho',
  'Agosto',
  'Setembro',
  'Outubro',
  'Novembro',
  'Dezembro',
];

const WEEKDAY_INITIALS_PT = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'];

function formatDatePt(iso: string): string {
  const parts = iso.split('-');
  if (parts.length !== 3) return iso;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

function formatDateShort(iso: string): string {
  const parts = iso.split('-');
  if (parts.length !== 3) return iso;
  return `${parts[2]}/${parts[1]}`;
}

function getDaysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function exportVacationsPdf(
  overview: VacationOverviewResponse,
  options?: { selectedMonthOnly?: number }
): void {
  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: 'a4',
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const holidayMap = new Map(overview.holidays.map(h => [h.date, h.name]));
  const morningColabs = overview.collaborators.filter(c => c.shift === 'MANHA');
  const afternoonColabs = overview.collaborators.filter(c => c.shift === 'TARDE');

  const todayPt = formatDatePt(overview.todayDate);

  // ---------------- PÁGINA 1: RESUMO & PERÍODOS ----------------
  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, pageWidth, 20, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text(`Secção Frutas e Legumes — Mapa de Férias ${overview.year}`, 12, 10);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(203, 213, 225);
  doc.text(
    `Emitido em ${todayPt}  |  ${overview.collaborators.length} colaboradores efetivos (${morningColabs.length} Manhã · ${afternoonColabs.length} Tarde)  |  Máx. 1 colaborador por turno em simultâneo`,
    12,
    16
  );

  // Resumo das regras e fases
  doc.setTextColor(30, 41, 59);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.text('Resumo dos Períodos de Férias por Colaborador', 12, 27);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139);
  doc.text(
    `Semana da Páscoa bloqueada: ${formatDatePt(overview.easterBlockedRange.startDate)} a ${formatDatePt(overview.easterBlockedRange.endDate)}  |  Verão (Jun–Set): máx. 1 período por colaborador  |  Folgas e feriados não consomem dias de férias.`,
    12,
    31.5
  );

  const summaryRows: Array<Array<string | { content: string; colSpan?: number; styles?: any }>> = [];

  const appendShiftSummary = (
    shiftLabel: string,
    list: typeof overview.collaborators
  ) => {
    summaryRows.push([
      {
        content: `${shiftLabel} (${list.length} efetivos)`,
        colSpan: 9,
        styles: {
          fillColor: [241, 245, 249],
          textColor: [15, 23, 42],
          fontStyle: 'bold',
          fontSize: 8,
        },
      },
    ]);

    for (const c of list) {
      const p1 = c.periods.find(p => p.phase === 1);
      const p2 = c.periods.find(p => p.phase === 2);
      const p3List = c.periods.filter(p => p.phase === 3);
      const fmtPeriod = (p?: typeof p1) =>
        p
          ? `${formatDateShort(p.startDate)} a ${formatDateShort(p.endDate)} (${p.daysCount}d)${p.isSummerPeriod ? ' [V]' : ''}`
          : '—';

      summaryRows.push([
        c.mecanographicNumber,
        c.name,
        c.restCycleWeek1Label,
        `${c.entitledDays} d`,
        `${c.bookedDays} d`,
        `${c.remainingDays} d`,
        fmtPeriod(p1),
        fmtPeriod(p2),
        p3List.length > 0 ? p3List.map(fmtPeriod).join('\n') : '—',
      ]);
    }
  };

  appendShiftSummary('TURNO DA MANHÃ', morningColabs);
  appendShiftSummary('TURNO DA TARDE', afternoonColabs);

  autoTable(doc, {
    startY: 34,
    margin: { left: 12, right: 12 },
    head: [
      [
        'Nº',
        'Colaborador',
        'Folgas Sem. 1 (04–10/01)',
        'Direito',
        'Marcados',
        'Restam',
        '1.º Período (Fase 1)',
        '2.º Período (Fase 2)',
        '3.º Período (Fase 3)',
      ],
    ],
    body: summaryRows,
    theme: 'grid',
    styles: {
      fontSize: 7.5,
      cellPadding: 2,
      textColor: [30, 41, 59],
      lineColor: [226, 232, 240],
      lineWidth: 0.2,
    },
    headStyles: {
      fillColor: [30, 41, 59],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: 7.5,
    },
    columnStyles: {
      0: { cellWidth: 16, halign: 'center' },
      1: { cellWidth: 42, fontStyle: 'bold' },
      2: { cellWidth: 34 },
      3: { cellWidth: 15, halign: 'center' },
      4: { cellWidth: 17, halign: 'center' },
      5: { cellWidth: 15, halign: 'center' },
      6: { cellWidth: 44 },
      7: { cellWidth: 44 },
      8: { cellWidth: 46 },
    },
  });

  // Nota de rodapé com feriados oficiais de Portugal 2027 e férias transitadas do ano anterior
  const finalY = (doc as any).lastAutoTable?.finalY || 170;
  let noteY = finalY + 6;
  const carryOverEntries = overview.collaborators.filter(
    c => (c.carryOverPeriods || []).length > 0
  );
  if (carryOverEntries.length > 0 && noteY < 185) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(37, 99, 235);
    doc.text(
      `Férias do Ano Anterior (FA — não entram nas contas de ${overview.year}):`,
      12,
      noteY
    );
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    const carryLine = carryOverEntries
      .map(
        c =>
          `${c.name}: ${c.carryOverPeriods
            .map(cp => `${formatDatePt(cp.startDate)} a ${formatDatePt(cp.endDate)} (${cp.daysCount}d úteis)`)
            .join('  |  ')}`
      )
      .join('   ·   ');
    doc.text(doc.splitTextToSize(carryLine, pageWidth - 24), 12, noteY + 4);
    noteY += 10;
  }
  if (noteY < 192) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(30, 41, 59);
    doc.text('Feriados Oficiais de Portugal 2027:', 12, noteY);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.8);
    doc.setTextColor(71, 85, 105);
    const holidaysLine = overview.holidays
      .map(h => `${formatDateShort(h.date)} ${h.name}`)
      .join('  ·  ');
    const wrapped = doc.splitTextToSize(holidaysLine, pageWidth - 24);
    doc.text(wrapped, 12, noteY + 4);
  }

  // ---------------- PÁGINAS DE MAPAS MENSAIS 2027 ----------------
  const monthsToExport =
    options?.selectedMonthOnly && options.selectedMonthOnly >= 1 && options.selectedMonthOnly <= 12
      ? [options.selectedMonthOnly]
      : [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];

  for (const month of monthsToExport) {
    doc.addPage('a4', 'landscape');
    const numDays = getDaysInMonth(overview.year, month);
    const mm = String(month).padStart(2, '0');
    const isSummerMonth = month >= 6 && month <= 9;

    // Cabeçalho da página mensal
    doc.setFillColor(15, 23, 42);
    doc.rect(0, 0, pageWidth, 16, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.text(
      `Mapa de Férias e Folgas — ${MONTH_NAMES_PT[month - 1]} ${overview.year}${isSummerMonth ? ' (Mês de Verão)' : ''}`,
      12,
      10
    );
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(203, 213, 225);
    doc.text(
      'Legenda: F = Férias 2027  |  FA = Ano Anterior  |  FL = Folga  |  FL (Vermelho) = Folga Alterada  |  FR = Feriado PT  |  P = Páscoa',
      pageWidth - 12,
      10,
      {
        align: 'right',
      }
    );

    const dayHeaders: string[] = ['Colaborador'];
    for (let d = 1; d <= numDays; d++) {
      const iso = `${overview.year}-${mm}-${String(d).padStart(2, '0')}`;
      const dow = new Date(Date.UTC(overview.year, month - 1, d)).getUTCDay();
      dayHeaders.push(`${String(d).padStart(2, '0')}\n${WEEKDAY_INITIALS_PT[dow]}`);
    }

    const bodyRows: any[] = [];
    const appendShiftMonthRows = (
      shiftLabel: string,
      list: typeof overview.collaborators
    ) => {
      bodyRows.push([
        {
          content: shiftLabel,
          colSpan: numDays + 1,
          styles: {
            fillColor: [241, 245, 249],
            textColor: [15, 23, 42],
            fontStyle: 'bold',
            halign: 'left',
            fontSize: 7.2,
          },
        },
      ]);

      for (const c of list) {
        const restSet = new Set(c.restDays2027);
        const movedRestSet = new Set(c.movedRestDays2027 || []);
        const vacDateSet = new Set<string>();
        for (const p of c.periods) {
          for (const vd of p.vacationDates) {
            vacDateSet.add(vd);
          }
        }
        const carryOverDateSet = new Set<string>();
        for (const cp of c.carryOverPeriods || []) {
          for (const cd of cp.vacationDates) {
            carryOverDateSet.add(cd);
          }
        }

        const row: any[] = [
          {
            content: `${c.name}`,
            styles: { halign: 'left', fontStyle: 'bold', fontSize: 6.8, textColor: [15, 23, 42] },
          },
        ];

        for (let d = 1; d <= numDays; d++) {
          const iso = `${overview.year}-${mm}-${String(d).padStart(2, '0')}`;
          const isHoliday = holidayMap.has(iso);
          const isEaster =
            iso >= overview.easterBlockedRange.startDate &&
            iso <= overview.easterBlockedRange.endDate;
          const isVac = vacDateSet.has(iso);
          const isCarryOver = carryOverDateSet.has(iso);
          const isRest = restSet.has(iso);
          const isMovedRest = isRest && movedRestSet.has(iso);

          if (isVac) {
            row.push({
              content: 'F',
              styles: {
                fillColor: [22, 163, 74],
                textColor: [255, 255, 255],
                fontStyle: 'bold',
                halign: 'center',
              },
            });
          } else if (isCarryOver) {
            row.push({
              content: 'FA',
              styles: {
                fillColor: [37, 99, 235],
                textColor: [255, 255, 255],
                fontStyle: 'bold',
                halign: 'center',
              },
            });
          } else if (isHoliday) {
            row.push({
              content: 'FR',
              styles: {
                fillColor: [254, 243, 199],
                textColor: [146, 64, 14],
                fontStyle: 'bold',
                halign: 'center',
              },
            });
          } else if (isMovedRest) {
            row.push({
              content: 'FL',
              styles: {
                fillColor: [220, 38, 38],
                textColor: [255, 255, 255],
                fontStyle: 'bold',
                halign: 'center',
              },
            });
          } else if (isEaster) {
            row.push({
              content: isRest ? 'FL' : 'P',
              styles: {
                fillColor: [254, 226, 226],
                textColor: [153, 27, 27],
                fontStyle: 'bold',
                halign: 'center',
              },
            });
          } else if (isRest) {
            row.push({
              content: 'FL',
              styles: {
                fillColor: [226, 232, 240],
                textColor: [51, 65, 85],
                fontStyle: 'bold',
                halign: 'center',
              },
            });
          } else {
            row.push({
              content: '',
              styles: {
                fillColor: [255, 255, 255],
                halign: 'center',
              },
            });
          }
        }

        bodyRows.push(row);
      }
    };

    const monthMorningColabs = overview.collaborators
      .filter(c => (c.monthlyShiftOverrides?.[month] ?? c.shift) === 'MANHA')
      .sort((a, b) => a.name.localeCompare(b.name, 'pt'));
    const monthAfternoonColabs = overview.collaborators
      .filter(c => (c.monthlyShiftOverrides?.[month] ?? c.shift) === 'TARDE')
      .sort((a, b) => a.name.localeCompare(b.name, 'pt'));

    appendShiftMonthRows('TURNO DA MANHÃ', monthMorningColabs);
    appendShiftMonthRows('TURNO DA TARDE', monthAfternoonColabs);

    const nameColWidth = 42;
    const dayColWidth = Math.min(7.5, (pageWidth - 20 - nameColWidth) / numDays);
    const colStyles: Record<number, any> = {
      0: { cellWidth: nameColWidth },
    };
    for (let i = 1; i <= numDays; i++) {
      colStyles[i] = { cellWidth: dayColWidth, halign: 'center' };
    }

    autoTable(doc, {
      startY: 20,
      margin: { left: 10, right: 10 },
      head: [dayHeaders],
      body: bodyRows,
      theme: 'grid',
      styles: {
        fontSize: 6.4,
        cellPadding: 1.2,
        lineColor: [203, 213, 225],
        lineWidth: 0.15,
        valign: 'middle',
      },
      headStyles: {
        fillColor: [30, 41, 59],
        textColor: [255, 255, 255],
        fontStyle: 'bold',
        halign: 'center',
        fontSize: 6.2,
      },
      columnStyles: colStyles,
    });

    // Feriados do mês no rodapé
    const monthHolidays = overview.holidays.filter(h => h.date.startsWith(`${overview.year}-${mm}-`));
    const tableEndY = (doc as any).lastAutoTable?.finalY || 175;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.2);
    doc.setTextColor(71, 85, 105);
    if (monthHolidays.length > 0) {
      const text = `Feriados em ${MONTH_NAMES_PT[month - 1]}: ${monthHolidays
        .map(h => `${formatDatePt(h.date)} (${h.name})`)
        .join('  ·  ')}`;
      doc.text(text, 10, Math.min(200, tableEndY + 6));
    }
    if (month === 2) {
      doc.setTextColor(71, 85, 105);
      doc.text(
        'Troca temporária em Fevereiro: Gilberto Lopes no Turno da Tarde e Gabryel Alves no Turno da Manhã.',
        10,
        Math.min(205, tableEndY + 11)
      );
    }
    if (month === 3) {
      doc.setTextColor(153, 27, 27);
      doc.text(
        `Bloqueio Páscoa: ${formatDatePt(overview.easterBlockedRange.startDate)} a ${formatDatePt(overview.easterBlockedRange.endDate)} — nenhum colaborador pode marcar férias.`,
        10,
        Math.min(205, tableEndY + 11)
      );
    }
  }

  const suffix = options?.selectedMonthOnly
    ? `${MONTH_NAMES_PT[options.selectedMonthOnly - 1]}_${overview.year}`
    : `Completo_${overview.year}`;
  doc.save(`Mapa_Ferias_${suffix}.pdf`);
}
