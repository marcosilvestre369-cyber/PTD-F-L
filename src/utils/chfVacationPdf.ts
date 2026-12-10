import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import type { ChfVacationOverviewResponse } from '../types/index.ts';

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

export function exportChfVacationsPdf(
  overview: ChfVacationOverviewResponse,
  options?: { selectedMonthOnly?: number }
): void {
  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: 'a4',
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const holidayMap = new Map(overview.holidays.map(h => [h.date, h.name]));
  const deptHeads = overview.members.filter(m => m.group === 'CHEFE_DEPARTAMENTO');
  const freshChefs = overview.members.filter(m => m.group === 'CHEFIAS_FRESCOS');
  const todayPt = formatDatePt(overview.todayDate);

  // ---------------- PÁGINA 1: RESUMO & PERÍODOS DAS CHEFIAS ----------------
  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, pageWidth, 20, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text(`Departamento de Frescos Cascais — Mapa de Férias CHF ${overview.year}`, 12, 10);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(203, 213, 225);
  doc.text(
    `Emitido em ${todayPt}  |  ${overview.members.length} chefias  |  Janela permitida: ${formatDatePt(overview.allowedMinDate)} a ${formatDatePt(overview.allowedMaxDate)}  |  Máx. 1 chefia de férias de cada vez`,
    12,
    16
  );

  doc.setTextColor(30, 41, 59);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.text('Resumo dos Períodos de Férias por Chefia', 12, 27);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139);
  doc.text(
    `Semana da Páscoa bloqueada: ${formatDatePt(overview.easterBlockedRange.startDate)} a ${formatDatePt(overview.easterBlockedRange.endDate)}  |  Verão (Jun–Set): máx. 1 quinzena por chefia  |  Folgas e feriados não consomem dias úteis de férias.`,
    12,
    31.5
  );

  const summaryRows: Array<Array<string | { content: string; colSpan?: number; styles?: any }>> = [];

  const appendGroupSummary = (
    groupTitle: string,
    list: typeof overview.members
  ) => {
    summaryRows.push([
      {
        content: `${groupTitle} (${list.length})`,
        colSpan: 7,
        styles: {
          fillColor: [241, 245, 249],
          textColor: [15, 23, 42],
          fontStyle: 'bold',
          fontSize: 8,
        },
      },
    ]);

    for (const m of list) {
      const periodsText =
        m.periods.length === 0
          ? 'Sem dias marcados'
          : m.periods
              .map(
                p =>
                  `${formatDateShort(p.startDate)} a ${formatDateShort(p.endDate)} (${p.daysCount}d)${p.isSummerPeriod ? ' [Verão]' : ''}`
              )
              .join('  ·  ');

      summaryRows.push([
        m.name,
        m.restCycleWeek1Label,
        `${m.entitledDays} d`,
        `${m.bookedDays} d`,
        `${m.remainingDays} d`,
        m.summerQuinzenaLabel ? m.summerQuinzenaLabel.replace(/\s*\(.+\)/, '') : '—',
        periodsText,
      ]);
    }
  };

  appendGroupSummary('CHEFE DEPARTAMENTO FRESCOS', deptHeads);
  appendGroupSummary('CHEFIAS DE FRESCOS', freshChefs);

  autoTable(doc, {
    startY: 34,
    margin: { left: 12, right: 12 },
    head: [
      [
        'Chefia',
        'Folgas Sem. 1 (04–10/01)',
        'Direito',
        'Marcados',
        'Restam',
        'Verão (Jun–Set)',
        'Períodos de Férias Marcados',
      ],
    ],
    body: summaryRows,
    theme: 'grid',
    styles: {
      fontSize: 7.5,
      cellPadding: 2.2,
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
      0: { cellWidth: 42, fontStyle: 'bold' },
      1: { cellWidth: 36 },
      2: { cellWidth: 16, halign: 'center' },
      3: { cellWidth: 18, halign: 'center' },
      4: { cellWidth: 16, halign: 'center' },
      5: { cellWidth: 34 },
      6: { cellWidth: 111 },
    },
  });

  // Nota de rodapé com feriados oficiais de Portugal 2027
  const finalY = (doc as any).lastAutoTable?.finalY || 140;
  if (finalY < 185) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(30, 41, 59);
    doc.text('Feriados Oficiais de Portugal 2027:', 12, finalY + 8);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(71, 85, 105);
    const holidaysLine = overview.holidays
      .map(h => `${formatDateShort(h.date)} ${h.name}`)
      .join('  ·  ');
    const wrapped = doc.splitTextToSize(holidaysLine, pageWidth - 24);
    doc.text(wrapped, 12, finalY + 12.5);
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

    doc.setFillColor(15, 23, 42);
    doc.rect(0, 0, pageWidth, 16, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.text(
      `Mapa de Férias CHF e Folgas — ${MONTH_NAMES_PT[month - 1]} ${overview.year}${isSummerMonth ? ' (Mês de Verão)' : ''}`,
      12,
      10
    );
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(203, 213, 225);
    doc.text(
      'Legenda: F = Férias  |  FL = Folga  |  FR = Feriado PT  |  P = Semana da Páscoa (Bloqueada)',
      pageWidth - 12,
      10,
      { align: 'right' }
    );

    const dayHeaders: string[] = ['Chefia'];
    for (let d = 1; d <= numDays; d++) {
      const dow = new Date(Date.UTC(overview.year, month - 1, d)).getUTCDay();
      dayHeaders.push(`${String(d).padStart(2, '0')}\n${WEEKDAY_INITIALS_PT[dow]}`);
    }

    const bodyRows: any[] = [];
    const appendGroupMonthRows = (
      groupTitle: string,
      list: typeof overview.members
    ) => {
      bodyRows.push([
        {
          content: groupTitle,
          colSpan: numDays + 1,
          styles: {
            fillColor: [241, 245, 249],
            textColor: [15, 23, 42],
            fontStyle: 'bold',
            halign: 'left',
            fontSize: 7.4,
          },
        },
      ]);

      for (const m of list) {
        const restSet = new Set(m.restDays2027);
        const vacDateSet = new Set(m.vacationDates);

        const row: any[] = [
          {
            content: m.name,
            styles: { halign: 'left', fontStyle: 'bold', fontSize: 7, textColor: [15, 23, 42] },
          },
        ];

        for (let d = 1; d <= numDays; d++) {
          const iso = `${overview.year}-${mm}-${String(d).padStart(2, '0')}`;
          const isHoliday = holidayMap.has(iso);
          const isEaster =
            iso >= overview.easterBlockedRange.startDate &&
            iso <= overview.easterBlockedRange.endDate;
          const isVac = vacDateSet.has(iso);
          const isRest = restSet.has(iso);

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

    appendGroupMonthRows('CHEFE DEPARTAMENTO FRESCOS', deptHeads);
    appendGroupMonthRows('CHEFIAS DE FRESCOS', freshChefs);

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
        fontSize: 6.6,
        cellPadding: 1.5,
        lineColor: [203, 213, 225],
        lineWidth: 0.15,
        valign: 'middle',
      },
      headStyles: {
        fillColor: [30, 41, 59],
        textColor: [255, 255, 255],
        fontStyle: 'bold',
        halign: 'center',
        fontSize: 6.4,
      },
      columnStyles: colStyles,
    });

    const monthHolidays = overview.holidays.filter(h => h.date.startsWith(`${overview.year}-${mm}-`));
    const tableEndY = (doc as any).lastAutoTable?.finalY || 130;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.4);
    doc.setTextColor(71, 85, 105);
    if (monthHolidays.length > 0) {
      const text = `Feriados em ${MONTH_NAMES_PT[month - 1]}: ${monthHolidays
        .map(h => `${formatDatePt(h.date)} (${h.name})`)
        .join('  ·  ')}`;
      doc.text(text, 10, Math.min(198, tableEndY + 7));
    }
    if (month === 3) {
      doc.setTextColor(153, 27, 27);
      doc.text(
        `Bloqueio Páscoa: ${formatDatePt(overview.easterBlockedRange.startDate)} a ${formatDatePt(overview.easterBlockedRange.endDate)} — nenhuma chefia pode marcar férias.`,
        10,
        Math.min(204, tableEndY + 13)
      );
    }
  }

  const suffix = options?.selectedMonthOnly
    ? `${MONTH_NAMES_PT[options.selectedMonthOnly - 1]}_${overview.year}`
    : `Completo_${overview.year}`;
  doc.save(`Mapa_Ferias_CHF_${suffix}.pdf`);
}
