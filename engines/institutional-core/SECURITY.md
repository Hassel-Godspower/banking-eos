# BE-001 Security Notes

- All commands require an authenticated actor context and a server-side authorization decision.
- Institution scope is checked at repository lookup boundaries; callers cannot select arbitrary tenant scope from request payloads.
- Do not log access tokens, secrets, full restricted settings or unnecessary personal data.
- Lifecycle commands require an explicit reason for suspension/deactivation in production policy.
- Database credentials are supplied by deployment secrets management, never committed.
- Apply database least privilege: runtime role receives only required schema/table privileges; migration role is separate.
- Run dependency and licence scans before adding dependencies or shipping releases.
