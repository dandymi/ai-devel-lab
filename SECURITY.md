# Security Policy

## Reporting a vulnerability

Do not open public issues for security vulnerabilities.
Contact the maintainer privately (Daniele Maraschi) and describe:

- the affected component;
- steps to reproduce the problem;
- any proof of concept (without sensitive data).

## Project security rules

- **No secrets in the repository**: `.env`, SSH keys, API keys and tokens must never be committed.
- `.env` and secret files must have `600` permissions on the server machine.
- Service ports must not be exposed on `0.0.0.0`: only `127.0.0.1` or tailnet IP.
- When in doubt, rotate the compromised credential before any other action.

## Supported versions

Only the latest release (`main`) receives security updates.
