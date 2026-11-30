import { getCurrentPublication, getPdfMaterials, hasPdfAccess, type Publication } from '@/lib/model';
import { createMonthlyCsv, createMonthlyPng, createPdf } from '@/lib/pdf';
import { createReportPdf, createReportPng } from '@/lib/report-render';
import { buildReport, createReportCsv, reportAttachment, REPORTS, type ReportType } from '@/lib/reports';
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
    if (!hasPdfAccess(profile)) return new Response('Seu perfil não pode exportar relatórios.', {status: 403});

    const params = new URL(request.url).searchParams;
    const type = params.get('type') ?? '';
    const format = params.get('format');
    const month = params.get('month') ?? '';
    if (!Object.hasOwn(REPORTS, type) || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month) ||
      (format !== 'pdf' && format !== 'png' && format !== 'csv')) {
      return new Response('Informe o relatório, o mês e o formato da exportação.', {status: 400});
    }

    const reportType = type as ReportType;
    const groupId = params.get('group');
    const version = params.get('version');
    if (groupId && version) return new Response('Selecione um grupo ou uma versão.', {status: 400});
    const group = groupId ? getPdfMaterials(data, groupId) : undefined;
    if (groupId && !group) return new Response('Grupo de materiais indisponível.', {status: 404});
    let publication: Publication | undefined;
    if (reportType === 'mensal') {
      publication = version ? data.publications.find(item => item.month === month && item.id === version) :
        getCurrentPublication(data, month, groupId ?? undefined);
      if (!publication) return new Response('Grupo ou versão da programação indisponível.', {status: 404});
    }

    let body: string | ArrayBuffer;
    if (publication) {
      if (format === 'pdf') body = createPdf(publication);
      else if (format === 'png') body = await createMonthlyPng(publication);
      else body = createMonthlyCsv(publication);
    } else {
      const report = buildReport(reportType, data, month, undefined, group);
      if (format === 'pdf') body = createReportPdf(report);
      else if (format === 'png') body = await createReportPng(report);
      else body = createReportCsv(report);
    }

    return new Response(body, {headers: {
      'Content-Type': contentTypes[format],
      'Content-Disposition': reportAttachment(reportType,month,format,publication?.groupName ?? group?.groupName),
      'Cache-Control': 'no-store'
    }});
  } catch (error) {
    console.error(error);
    return new Response('Não foi possível exportar o relatório.', {status: 500});
  }
}
