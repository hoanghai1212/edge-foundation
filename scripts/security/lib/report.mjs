import { CONTROL_BY_ID, PILLAR_LABELS } from './controls-catalog.mjs';
import { normalizeSeverity, summarizeSeverities } from './types.mjs';

const STANDARD_KEYS = [
  { key: 'owaspTop10', label: 'OWASP Top 10:2021' },
  { key: 'owaspApi', label: 'OWASP API Security Top 10:2023' },
  { key: 'asvs', label: 'OWASP ASVS 4.0.3 (L2/L3)' },
  { key: 'owaspLlm', label: 'OWASP LLM Top 10:2025' }
];

function severityToSarifLevel(severity) {
  const sev = normalizeSeverity(severity);
  if (sev === 'CRITICAL' || sev === 'HIGH') return 'error';
  if (sev === 'MEDIUM') return 'warning';
  return 'note';
}

export function buildScorecards(controlResults) {
  const statusById = new Map(controlResults.map((r) => [r.id, r.status]));
  const scorecards = {};

  for (const std of STANDARD_KEYS) {
    const groups = new Map();
    for (const [id, ctrl] of CONTROL_BY_ID.entries()) {
      const refs = ctrl.standards?.[std.key] ?? [];
      if (refs.length === 0) continue;
      const status = statusById.get(id) ?? 'SKIP';
      for (const ref of refs) {
        const current = groups.get(ref) ?? { ref, pass: 0, fail: 0, skip: 0 };
        if (status === 'PASS') current.pass += 1;
        else if (status === 'FAIL') current.fail += 1;
        else current.skip += 1;
        groups.set(ref, current);
      }
    }
    const items = [...groups.values()].sort((a, b) => a.ref.localeCompare(b.ref));
    const totalEvaluated = items.reduce((sum, i) => sum + i.pass + i.fail, 0);
    const totalPassed = items.reduce((sum, i) => sum + i.pass, 0);
    scorecards[std.key] = {
      label: std.label,
      passed: totalPassed,
      evaluated: totalEvaluated,
      compliancePercent: totalEvaluated > 0 ? Math.round((totalPassed / totalEvaluated) * 100) : 100,
      items
    };
  }

  return scorecards;
}

export function buildSummaryObject({
  generatedAt,
  elapsedMs,
  pillarsRun,
  controlResults,
  findings,
  tools
}) {
  const byPillar = {};
  for (const pillar of pillarsRun) {
    const ctrls = controlResults.filter((c) => c.pillar === pillar);
    const pFindings = findings.filter((f) => f.pillar === pillar);
    byPillar[pillar] = {
      label: PILLAR_LABELS[pillar] ?? pillar,
      pass: ctrls.filter((c) => c.status === 'PASS').length,
      fail: ctrls.filter((c) => c.status === 'FAIL').length,
      skip: ctrls.filter((c) => c.status === 'SKIP').length,
      findings: summarizeSeverities(pFindings)
    };
  }

  const severities = summarizeSeverities(findings);
  const scorecards = buildScorecards(controlResults);

  return {
    tool: 'edge-foundation-security-toolkit',
    version: '1.0.0',
    generatedAt,
    elapsedMs,
    pillarsRun,
    summary: {
      totalControls: controlResults.length,
      passed: controlResults.filter((c) => c.status === 'PASS').length,
      failed: controlResults.filter((c) => c.status === 'FAIL').length,
      skipped: controlResults.filter((c) => c.status === 'SKIP').length,
      severities
    },
    byPillar,
    scorecards,
    tools,
    controls: controlResults,
    findings
  };
}

export function renderJsonReport(report) {
  return `${JSON.stringify(report, null, 2)}\n`;
}

export function renderMarkdownReport(report) {
  const lines = [];
  const s = report.summary;
  lines.push('# Security Audit Report (`edge-foundation`)');
  lines.push('');
  lines.push(`- **Generated:** ${report.generatedAt}`);
  lines.push(`- **Duration:** ${report.elapsedMs} ms`);
  lines.push(`- **Pillars Run:** ${report.pillarsRun.join(', ')}`);
  lines.push(
    `- **Controls:** ${s.passed} PASS / ${s.failed} FAIL / ${s.skipped} SKIP (${s.totalControls} total)`
  );
  lines.push(
    `- **Findings:** CRITICAL=${s.severities.CRITICAL}, HIGH=${s.severities.HIGH}, MEDIUM=${s.severities.MEDIUM}, LOW=${s.severities.LOW}, INFO=${s.severities.INFO}`
  );
  lines.push('');

  lines.push('## Pillar Summary');
  lines.push('');
  lines.push('| Pillar | PASS | FAIL | SKIP | CRIT | HIGH | MED | LOW |');
  lines.push('| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |');
  for (const [pillar, info] of Object.entries(report.byPillar)) {
    lines.push(
      `| ${info.label} (\`${pillar}\`) | ${info.pass} | ${info.fail} | ${info.skip} | ${info.findings.CRITICAL} | ${info.findings.HIGH} | ${info.findings.MEDIUM} | ${info.findings.LOW} |`
    );
  }
  lines.push('');

  lines.push('## OWASP Standards Compliance Scorecards');
  lines.push('');
  for (const std of STANDARD_KEYS) {
    const card = report.scorecards[std.key];
    if (!card) continue;
    lines.push(`### ${card.label} — ${card.compliancePercent}% (${card.passed}/${card.evaluated} evaluated passing)`);
    lines.push('');
    lines.push('| Category | PASS | FAIL | SKIP |');
    lines.push('| --- | ---: | ---: | ---: |');
    for (const item of card.items) {
      lines.push(`| \`${item.ref}\` | ${item.pass} | ${item.fail} | ${item.skip} |`);
    }
    lines.push('');
  }

  lines.push('## External OSS Scanners & Tooling');
  lines.push('');
  lines.push('| Tool | Status | Detail |');
  lines.push('| --- | --- | --- |');
  for (const t of report.tools ?? []) {
    lines.push(`| \`${t.name}\` | ${t.status} | ${(t.detail ?? '').replaceAll('|', '\\|')} |`);
  }
  lines.push('');

  lines.push('## Controls Register');
  lines.push('');
  lines.push('| Control | Pillar | Severity | Status | Title | Detail |');
  lines.push('| --- | --- | --- | --- | --- | --- |');
  for (const c of report.controls) {
    const meta = CONTROL_BY_ID.get(c.id);
    const title = (meta?.title ?? c.id).replaceAll('|', '\\|');
    const detail = (c.detail ?? '').replaceAll('|', '\\|').replaceAll('\n', ' ');
    lines.push(`| \`${c.id}\` | \`${c.pillar}\` | ${meta?.severity ?? 'INFO'} | **${c.status}** | ${title} | ${detail} |`);
  }
  lines.push('');

  lines.push('## Findings');
  lines.push('');
  if (report.findings.length === 0) {
    lines.push('No non-compliant findings detected.');
  } else {
    for (const f of report.findings) {
      const loc = f.file ? ` (\`${f.file}${f.line ? `:${f.line}` : ''}\`)` : '';
      lines.push(`- **[${f.severity}] \`${f.controlId}\`**${loc}: ${f.message}`);
      if (f.remediation) {
        lines.push(`  - *Remediation:* ${f.remediation}`);
      }
    }
  }
  lines.push('');
  return lines.join('\n');
}

export function renderSarifReport(report) {
  const usedControlIds = new Set(report.findings.map((f) => f.controlId));
  const rules = [];
  for (const id of usedControlIds) {
    const meta = CONTROL_BY_ID.get(id);
    rules.push({
      id,
      name: meta?.title ?? id,
      shortDescription: { text: meta?.title ?? id },
      fullDescription: { text: meta?.remediation ?? meta?.title ?? id },
      help: { text: meta?.remediation ?? 'Review and remediate finding.' },
      defaultConfiguration: { level: severityToSarifLevel(meta?.severity ?? 'MEDIUM') },
      properties: {
        tags: [
          'security',
          meta?.pillar ?? 'general',
          ...(meta?.cwe ? [meta.cwe] : [])
        ]
      }
    });
  }

  const results = report.findings.map((f) => {
    const item = {
      ruleId: f.controlId,
      level: severityToSarifLevel(f.severity),
      message: { text: `${f.title ? `${f.title}: ` : ''}${f.message}` }
    };
    if (f.file) {
      item.locations = [
        {
          physicalLocation: {
            artifactLocation: { uri: f.file },
            ...(f.line ? { region: { startLine: f.line } } : {})
          }
        }
      ];
    }
    return item;
  });

  const sarif = {
    $schema: 'https://json.schemastore.org/sarif-2.1.0.json',
    version: '2.1.0',
    runs: [
      {
        tool: {
          driver: {
            name: 'edge-foundation-security-toolkit',
            version: report.version,
            informationUri: 'https://github.com/hoanghai1212/edge-foundation',
            rules
          }
        },
        results
      }
    ]
  };
  return `${JSON.stringify(sarif, null, 2)}\n`;
}
