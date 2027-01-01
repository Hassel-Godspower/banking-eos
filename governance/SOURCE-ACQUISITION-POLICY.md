# Source Acquisition and Engineering Intelligence Policy

## Purpose
Systematically evaluate existing software to accelerate Banking EOS while protecting HighValue Solutions' IP, customers and distribution rights.

## Intake
For each candidate record repository/product, canonical URL, owner, exact commit/tag/release, retrieval date, purpose, maintainer activity, security posture, dependencies, licence files, notices, patent/CLA terms where relevant, provenance and reviewer.

## Reuse decisions
- Permissive licence: reuse only after confirming exact licence, notice/attribution, patent and redistribution obligations; preserve required notices and record modifications.
- Copyleft/reciprocal licence: assess source-disclosure, linking, network-use, distribution and compatibility obligations with qualified counsel before incorporation.
- Proprietary/restricted/no licence: do not copy code, assets, documentation text or protected implementation unless explicit permission grants the right. Use lawful independent research and clean-room implementation where appropriate.
- Unknown, conflicting or absent licence: treat as no permission to reuse until resolved.

## Engineering intelligence
Research may include independently observable product behaviour, public interface contracts, high-level architecture, functional requirements and general engineering concepts. Do not circumvent access controls, breach terms, obtain trade secrets, copy protected expression or use confidential materials. Where clean-room separation is required, researchers document functional requirements and implementers work without access to restricted source.

## Approval gates
No third-party code enters a release without recorded licence approval, dependency/security review, attribution/notice review, SBOM entry, tests and owner sign-off. Reassess on upgrades and distribution changes.

## Evidence
Maintain source-intake records, licence scan output, dependency tree, SBOM, commit hashes, patches, author/reviewer, approval decision and release inclusion record.
