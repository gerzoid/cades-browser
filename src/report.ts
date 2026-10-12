import type { DiagnosticReport } from './types.js';

/** Текстовый отчёт диагностики — удобно копировать в обращение в поддержку. */
export function formatDiagnosticReport(report: DiagnosticReport): string {
    const lines = report.steps.map(s => `${s.ok ? '[ OK ]' : '[FAIL]'} ${s.name}: ${s.detail}`);
    lines.push('', report.ok ? 'Итог: рабочее место готово к подписи.' : 'Итог: есть проблемы — см. шаги с [FAIL].');

    return lines.join('\n');
}
