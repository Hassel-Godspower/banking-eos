# Security Architecture

Baseline: MFA and SSO integration; RBAC plus ABAC; least privilege; privileged access controls; device/session controls; encryption in transit and at rest; secrets manager; network segmentation; secure development; protected audit; vulnerability management; backup integrity and recovery drills.

Separate identity, job position, role, authority and resource scope. Titles do not grant unrestricted access. Enforce segregation of duties: creators cannot automatically approve their own high-risk work; administrators cannot silently erase audit evidence; sensitive access changes require traceable authorization.

Audit authentication, permission changes, sensitive reads/downloads/shares, approvals, workflow/configuration changes, integration activation, administrative actions and security events. Protect integrity with restricted append permissions, cryptographic verification and independent copies.
