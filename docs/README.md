# bonaa platform documentation

This documentation is organized for stakeholders, platform users, operators, and engineers. It describes the repository implementation as reviewed on 29 November 2026. Render dashboard settings and production data were not accessible for this review; deployment-specific values must be confirmed by the service owner.

## Stakeholders and product users

- [Stakeholder brief](stakeholder-brief.md): purpose, capabilities, scope, constraints, and readiness.
- [User guide](user-guide.md): sign-in, device/tank/alert workflows, and troubleshooting.

## Operators and administrators

- [Deployment guide](deployment.md): Render service setup and release checklist.
- [Operations runbook](operations-runbook.md): health checks, incident response, and recovery responsibilities.
- [Security and readiness](security-and-readiness.md): implemented controls, gaps, and next steps.

## Engineering team

- [Platform overview and architecture](architecture.md)
- [Native device ingestion and gateway setup](native-device-ingestion.md)
- [Local development](development.md)
- [API overview](api.md)
- [Data model](data-model.md)
- [Route reference](route-reference.md)
- [Scalability assessment and deployment requirements](scalability.md)

## Documentation maintenance

Keep setup instructions reproducible, never include real credentials or personal data, and date operational decisions that may change. For API details, document request/response examples from verified routes and controllers rather than inferring behavior from the UI. Update the reviewed date and known limitations when deployment or code changes.
