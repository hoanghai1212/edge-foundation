export const SEVERITY_RANK = {
  CRITICAL: 4,
  HIGH: 3,
  MEDIUM: 2,
  LOW: 1,
  INFO: 0
};

export const VALID_THRESHOLDS = ['critical', 'high', 'medium', 'low', 'none'];

export function normalizeSeverity(severity) {
  const upper = String(severity ?? 'INFO').toUpperCase();
  return Object.prototype.hasOwnProperty.call(SEVERITY_RANK, upper) ? upper : 'INFO';
}

export function meetsThreshold(severity, threshold = 'high') {
  const normThreshold = String(threshold ?? 'high').toLowerCase();
  if (normThreshold === 'none') return false;
  const thresholdKey = normThreshold.toUpperCase();
  const minRank = SEVERITY_RANK[thresholdKey];
  if (minRank === undefined) return false;
  return SEVERITY_RANK[normalizeSeverity(severity)] >= minRank;
}

export function normalizeRelPath(filePath) {
  if (!filePath) return undefined;
  return String(filePath).replaceAll('\\', '/').replace(/^\.\//, '');
}

export function createFinding({
  controlId,
  pillar,
  severity,
  title,
  message,
  file,
  line,
  cwe,
  remediation,
  evidence
}) {
  return {
    controlId,
    pillar,
    severity: normalizeSeverity(severity),
    title,
    message,
    file: normalizeRelPath(file),
    line: Number.isInteger(line) && line > 0 ? line : undefined,
    cwe: cwe || undefined,
    remediation: remediation || undefined,
    evidence: evidence || undefined
  };
}

export function createControlResult({
  id,
  pillar,
  status,
  detail,
  findingsCount = 0
}) {
  const allowed = new Set(['PASS', 'FAIL', 'SKIP']);
  const normalizedStatus = allowed.has(status) ? status : 'SKIP';
  return {
    id,
    pillar,
    status: normalizedStatus,
    detail: detail || '',
    findingsCount
  };
}

export function summarizeSeverities(findings) {
  const counts = { CRITICAL: 0, HIGH: 0, MEDIUM: 0, LOW: 0, INFO: 0, total: 0 };
  for (const f of findings) {
    const sev = normalizeSeverity(f.severity);
    counts[sev] += 1;
    counts.total += 1;
  }
  return counts;
}
