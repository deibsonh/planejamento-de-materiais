import { canManageOperation, canManageReportGroups, getMonthlySchedule, getPdfMaterials, scopePlanningData } from '@/lib/model';
import { createMonthlyCsv, createMonthlyPdf, createMonthlyPng } from '@/lib/pdf';
import { createReportPdf, createReportPng } from '@/lib/report-render';
import { buildReport, MissingReportCodeError, createReportCsv, reportAttachment, REPORTS, type ReportType } from '@/lib/reports';
import { identify, load } from '@/lib/server';

export const runtime = 'nodejs';

const contentTypes = {
  pdf: 'application/pdf',
  png: 'image/png',
  csv: 'text/csv; charset=utf-8'
};

export async function GET(request: Request) {
  try {
    const {data, credentials} = await load();
    const profile = await identify(data, credentials);
    if (!profile) return new Response('Seu perfil não pode exportar relatórios', {status: 403});

    const params = new URL(request.url).searchParams;
    const type = params.get('type') ?? '';
    const format = params.get('format');
    const month = params.get('month') ?? '';
    if (!Object.hasOwn(REPORTS, type) || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month) ||
      (format !== 'pdf' && format !== 'png' && format !== 'csv')) {
      return new Response('Informe o relatório, o mês e o formato da exportação', {status: 400});
    }

    const reportType = type as ReportType;
    if (reportType === 'zeramento' && !canManageOperation(profile, 'Recebidos')) {
      return new Response('Seu perfil não pode exportar este relatório', {status: 403});
    }

    const reportData = scopePlanningData(data, profile);
    const groupId = canManageReportGroups(profile) ? params.get('group') : null;
    const group = groupId ? getPdfMaterials(reportData, groupId) : undefined;
    if (groupId && !group) return new Response('Grupo de materiais indisponível', {status: 404});

    let body: string | ArrayBuffer;
    if (reportType === 'mensal') {
      const schedule = getMonthlySchedule(reportData, month, group);
      if (format === 'pdf') body = createMonthlyPdf(schedule);
      else if (format === 'png') body = await createMonthlyPng(schedule);
      else body = createMonthlyCsv(schedule);
    } else {
      const report = buildReport(reportType, reportData, month, group);
      if (format === 'pdf') body = createReportPdf(report);
      else if (format === 'png') body = await createReportPng(report);
      else body = createReportCsv(report);
    }

    return new Response(body, {headers: {
      'Content-Type': contentTypes[format],
      'Content-Disposition': reportAttachment(reportType,month,format,group?.groupName),
      'Cache-Control': 'no-store'
    }});
  } catch (error) {
    if (error instanceof MissingReportCodeError) return new Response(error.message, {status: 422});
    console.error(error);
    return new Response('Não foi possível exportar o relatório', {status: 500});
  }
}
