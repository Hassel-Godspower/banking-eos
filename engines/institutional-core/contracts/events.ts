export interface DomainEventV1<TPayload extends Record<string, unknown> = Record<string, unknown>> {
  id: string;
  type: string;
  version: 1;
  institutionId: string;
  aggregateId: string;
  occurredAt: string;
  actorId: string;
  correlationId: string;
  payload: TPayload;
}
export type InstitutionCreatedV1 = DomainEventV1<{
  code: string;
  institutionType: string;
  countryCode: string;
}>;
export type InstitutionLifecycleChangedV1 = DomainEventV1<{
  previousStatus: string;
  status: string;
}>;
