---
id: INFRA-003
title: "6-Pillar Security Scan Toolkit, SBOM, Pre-commit Hook & GitHub Security Gate"
module: infra
status: done
priority: high
type: feature
pr: ""
updatedAt: "2026-12-31"
files:
  - scripts/security/sec-cli.mjs
  - scripts/security/lib/controls-catalog.mjs
  - scripts/security/pre-commit-sec.mjs
  - scripts/security/sec-sbom.mjs
  - scripts/security/sec-images.mjs
  - .github/workflows/security.yml
  - docs/SECURITY_BASELINE.md
symbols:
  - runStaticScanner
  - runInfraScanner
  - runDepsScanner
  - runOwaspDeepScanner
  - runVerifySuiteScanner
  - runLiveProbeScanner
  - renderSarifReport
---

## Goal
Package a zero-dependency (plus optional OSS scanner augmentation) 6-pillar security scan toolkit covering Secret/SAST, Infra/Docker/DB, Supply Chain/CVE/SBOM, Deep OWASP (Top 10/API/ASVS/LLM), Verify Harness, and Live Defensive Probe with SARIF 2.1.0 output and `.github/workflows/security.yml`.
