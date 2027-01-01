#!/usr/bin/env bash
set -euo pipefail
required=(README.md NOTICE.md docs/MASTER-ARCHITECTURE.md docs/PRODUCT-REQUIREMENTS.md docs/ENGINE-REGISTRY.md docs/MODULE-REGISTRY.md docs/ENGINEERING-STANDARDS.md docs/IMPLEMENTATION-ROADMAP.md architecture/DATABASE-ARCHITECTURE.md architecture/API-ARCHITECTURE.md architecture/EVENT-ARCHITECTURE.md architecture/SECURITY-ARCHITECTURE.md architecture/INTEGRATION-ARCHITECTURE.md architecture/DEPLOYMENT-ARCHITECTURE.md governance/SOURCE-ACQUISITION-POLICY.md governance/IP-AND-PROVENANCE.md governance/COMPONENT-INTAKE-TEMPLATE.md tests/FOUNDATION-ACCEPTANCE.md)
for f in "${required[@]}"; do [[ -s "$f" ]] || { echo "Missing or empty: $f" >&2; exit 1; }; done
for f in docs/adr/*.md; do [[ -s "$f" ]] || { echo "Empty ADR: $f" >&2; exit 1; }; done
echo "Banking EOS foundation validation passed."
