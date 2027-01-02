# Customer PostgreSQL SOP Revision Adapter

`PostgresSopRevisionSource` retrieves the exact SOP revision referenced by a task from `workforce_governance.sop_definitions`. It sets `app.institution_id` transaction-locally before the RLS-protected query, verifies institution/SOP/revision identity, checks the relational status against the immutable JSON definition, and runs the domain validator before returning it. Missing, malformed or mismatched revisions fail closed and prevent task submission.

The adapter expects the JSONB `definition` column to contain the complete versioned `SopDefinition` contract. SOP revisions must be immutable after publication; corrections should create a new revision rather than edit an existing one.
