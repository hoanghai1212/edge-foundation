import { CONTROL_BY_ID } from '../lib/controls-catalog.mjs';
import { createControlResult, createFinding } from '../lib/types.mjs';

function isLoopbackUrl(rawUrl) {
  try {
    const u = new URL(rawUrl);
    return ['127.0.0.1', 'localhost', '::1', '[::1]'].includes(u.hostname);
  } catch {
    return false;
  }
}

function makeFinding(id, message, severityOverride) {
  const meta = CONTROL_BY_ID.get(id);
  return createFinding({
    controlId: id,
    pillar: 'probe',
    severity: severityOverride ?? meta?.severity ?? 'HIGH',
    title: meta?.title ?? id,
    message,
    cwe: meta?.cwe,
    remediation: meta?.remediation
  });
}

async function safeFetch(url, options = {}, timeoutMs = 3000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal, redirect: 'manual' });
  } finally {
    clearTimeout(timer);
  }
}

function hasDisclosureLeak(bodyText) {
  return /at\s+\S+\s+\(.*:\d+:\d+\)|postgres(?:ql)?:\/\/|GATEWAY_HMAC_SECRET|BEGIN\s+(?:RSA\s+)?PRIVATE\s+KEY/i.test(
    bodyText
  );
}

export async function runLiveProbeScanner({
  baseUrl = 'http://127.0.0.1:8787',
  apiUrl = 'http://127.0.0.1:8080',
  requireLive = false,
  allowRemote = false
} = {}) {
  const controls = [];
  const findings = [];
  const tools = [];

  if (!allowRemote && (!isLoopbackUrl(baseUrl) || (apiUrl && !isLoopbackUrl(apiUrl)))) {
    const msg = 'Refusing to probe non-loopback target without --allow-remote';
    findings.push(makeFinding('SEC-PROBE-001', msg, 'HIGH'));
    for (const id of [
      'SEC-PROBE-001',
      'SEC-PROBE-002',
      'SEC-PROBE-003',
      'SEC-PROBE-004',
      'SEC-PROBE-005',
      'SEC-PROBE-006',
      'SEC-PROBE-007'
    ]) {
      controls.push(createControlResult({ id, pillar: 'probe', status: id === 'SEC-PROBE-001' ? 'FAIL' : 'SKIP', detail: msg, findingsCount: id === 'SEC-PROBE-001' ? 1 : 0 }));
    }
    return { pillar: 'probe', controls, findings, tools };
  }

  const gwBase = baseUrl.replace(/\/+$/, '');
  const rustBase = apiUrl ? apiUrl.replace(/\/+$/, '') : '';

  // Probe gateway availability
  let gwHealth = null;
  try {
    gwHealth = await safeFetch(`${gwBase}/health`, {}, 2000);
  } catch {
    gwHealth = null;
  }

  if (!gwHealth) {
    const detail = `target offline (${gwBase})`;
    tools.push({ name: 'live-probe (gateway)', status: requireLive ? 'fail' : 'skipped', detail });
    if (requireLive) {
      findings.push(makeFinding('SEC-PROBE-001', `Edge Gateway unreachable at ${gwBase} (--require-live)`));
      controls.push(createControlResult({ id: 'SEC-PROBE-001', pillar: 'probe', status: 'FAIL', detail, findingsCount: 1 }));
    } else {
      controls.push(createControlResult({ id: 'SEC-PROBE-001', pillar: 'probe', status: 'SKIP', detail }));
    }
    for (const id of ['SEC-PROBE-002', 'SEC-PROBE-003', 'SEC-PROBE-004', 'SEC-PROBE-005', 'SEC-PROBE-006']) {
      controls.push(createControlResult({ id, pillar: 'probe', status: 'SKIP', detail }));
    }
  } else {
    tools.push({ name: 'live-probe (gateway)', status: 'pass', detail: `reachable (${gwBase})` });

    // SEC-PROBE-001: security headers
    const capRes = await safeFetch(`${gwBase}/api/v1/capabilities`);
    const requiredHeaders = [
      'content-security-policy',
      'x-content-type-options',
      'referrer-policy',
      'cross-origin-opener-policy',
      'cross-origin-resource-policy',
      'permissions-policy'
    ];
    const missing = requiredHeaders.filter((h) => !capRes.headers.get(h));
    if (missing.length > 0) {
      findings.push(makeFinding('SEC-PROBE-001', `Missing response header(s): ${missing.join(', ')}`));
    }
    controls.push(
      createControlResult({
        id: 'SEC-PROBE-001',
        pillar: 'probe',
        status: missing.length === 0 ? 'PASS' : 'FAIL',
        detail: missing.length === 0 ? 'All 6 security headers served' : `Missing: ${missing.join(', ')}`,
        findingsCount: missing.length > 0 ? 1 : 0
      })
    );

    // SEC-PROBE-002: Cache-Control: no-store
    const cc = capRes.headers.get('cache-control') ?? '';
    const ccOk = cc.toLowerCase().includes('no-store');
    if (!ccOk) {
      findings.push(makeFinding('SEC-PROBE-002', `Expected Cache-Control: no-store on /api/v1/capabilities, got "${cc}"`));
    }
    controls.push(
      createControlResult({
        id: 'SEC-PROBE-002',
        pillar: 'probe',
        status: ccOk ? 'PASS' : 'FAIL',
        detail: ccOk ? `Cache-Control: ${cc}` : `Got "${cc || '(none)'}"`,
        findingsCount: ccOk ? 0 : 1
      })
    );

    // SEC-PROBE-003: CORS untrusted origin rejection
    const corsRes = await safeFetch(`${gwBase}/api/v1/capabilities`, {
      headers: { Origin: 'https://evil.example' }
    });
    const acao = corsRes.headers.get('access-control-allow-origin');
    const corsOk = !acao || acao !== 'https://evil.example';
    if (!corsOk) {
      findings.push(makeFinding('SEC-PROBE-003', 'Untrusted Origin https://evil.example was reflected in Access-Control-Allow-Origin'));
    }
    controls.push(
      createControlResult({
        id: 'SEC-PROBE-003',
        pillar: 'probe',
        status: corsOk ? 'PASS' : 'FAIL',
        detail: corsOk ? 'Untrusted Origin not reflected' : `Reflected: ${acao}`,
        findingsCount: corsOk ? 0 : 1
      })
    );

    // SEC-PROBE-004: path traversal rejection
    const travRes = await safeFetch(`${gwBase}/api/v1/storage/..%2F..%2Fetc%2Fpasswd`);
    const travOk = travRes.status === 400 || travRes.status === 404;
    if (!travOk) {
      findings.push(makeFinding('SEC-PROBE-004', `Path traversal returned unexpected HTTP ${travRes.status}`));
    }
    controls.push(
      createControlResult({
        id: 'SEC-PROBE-004',
        pillar: 'probe',
        status: travOk ? 'PASS' : 'FAIL',
        detail: `HTTP ${travRes.status}`,
        findingsCount: travOk ? 0 : 1
      })
    );

    // SEC-PROBE-005: unregistered AI useCaseId rejected cleanly
    const aiRes = await safeFetch(`${gwBase}/api/v1/ai/complete`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ useCaseId: '__sec_probe_invalid__', prompt: 'ping' })
    });
    const aiBody = await aiRes.text();
    const aiOk = aiRes.status === 400 && !hasDisclosureLeak(aiBody);
    if (!aiOk) {
      findings.push(makeFinding('SEC-PROBE-005', `Unexpected AI rejection (HTTP ${aiRes.status}) or disclosure leak`));
    }
    controls.push(
      createControlResult({
        id: 'SEC-PROBE-005',
        pillar: 'probe',
        status: aiOk ? 'PASS' : 'FAIL',
        detail: `HTTP ${aiRes.status}, no disclosure leak`,
        findingsCount: aiOk ? 0 : 1
      })
    );

    // SEC-PROBE-006: error disclosure check on 404
    const nfRes = await safeFetch(`${gwBase}/api/v1/nonexistent-probe`);
    const nfBody = await nfRes.text();
    const nfOk = !hasDisclosureLeak(nfBody);
    if (!nfOk) {
      findings.push(makeFinding('SEC-PROBE-006', '404 response disclosed stack trace or sensitive internals'));
    }
    controls.push(
      createControlResult({
        id: 'SEC-PROBE-006',
        pillar: 'probe',
        status: nfOk ? 'PASS' : 'FAIL',
        detail: nfOk ? `HTTP ${nfRes.status}, clean response` : 'Disclosure detected',
        findingsCount: nfOk ? 0 : 1
      })
    );
  }

  // SEC-PROBE-007: Rust API direct HMAC enforcement
  if (!rustBase) {
    controls.push(createControlResult({ id: 'SEC-PROBE-007', pillar: 'probe', status: 'SKIP', detail: 'No --api-url provided' }));
  } else {
    let rustHealth = null;
    try {
      rustHealth = await safeFetch(`${rustBase}/health`, {}, 2000);
    } catch {
      rustHealth = null;
    }

    if (!rustHealth) {
      const detail = `target offline (${rustBase})`;
      tools.push({ name: 'live-probe (rust-api)', status: requireLive ? 'fail' : 'skipped', detail });
      if (requireLive) {
        findings.push(makeFinding('SEC-PROBE-007', `Rust API unreachable at ${rustBase} (--require-live)`));
        controls.push(createControlResult({ id: 'SEC-PROBE-007', pillar: 'probe', status: 'FAIL', detail, findingsCount: 1 }));
      } else {
        controls.push(createControlResult({ id: 'SEC-PROBE-007', pillar: 'probe', status: 'SKIP', detail }));
      }
    } else {
      tools.push({ name: 'live-probe (rust-api)', status: 'pass', detail: `reachable (${rustBase})` });
      const unsignedRes = await safeFetch(`${rustBase}/items`);
      const forgedRes = await safeFetch(`${rustBase}/items`, {
        headers: {
          'x-gw-timestamp': String(Math.floor(Date.now() / 1000)),
          'x-gw-nonce': 'probe-forged-nonce',
          'x-gw-signature': '00'.repeat(32),
          'x-tenant-id': '00000000-0000-0000-0000-000000000001',
          'x-auth-subject': 'probe-user',
          'x-auth-permissions': 'items:read'
        }
      });
      const expiredRes = await safeFetch(`${rustBase}/items`, {
        headers: {
          'x-gw-timestamp': '1000000000',
          'x-gw-nonce': 'probe-expired-nonce',
          'x-gw-signature': '00'.repeat(32),
          'x-tenant-id': '00000000-0000-0000-0000-000000000001',
          'x-auth-subject': 'probe-user',
          'x-auth-permissions': 'items:read'
        }
      });
      const apiOk =
        unsignedRes.status === 401 &&
        forgedRes.status === 401 &&
        expiredRes.status === 401;
      if (!apiOk) {
        findings.push(
          makeFinding(
            'SEC-PROBE-007',
            `Expected 401 for unsigned/forged/expired HMAC requests, got ${unsignedRes.status}/${forgedRes.status}/${expiredRes.status}`
          )
        );
      }
      controls.push(
        createControlResult({
          id: 'SEC-PROBE-007',
          pillar: 'probe',
          status: apiOk ? 'PASS' : 'FAIL',
          detail: `unsigned=${unsignedRes.status}, forged=${forgedRes.status}, expired=${expiredRes.status}`,
          findingsCount: apiOk ? 0 : 1
        })
      );
    }
  }

  return { pillar: 'probe', controls, findings, tools };
}
