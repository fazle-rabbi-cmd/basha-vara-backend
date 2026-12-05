import { ApplicationStatus } from '@prisma/client';

export type ApplicationActor = 'TENANT' | 'LANDLORD' | 'ADMIN' | 'SYSTEM';

interface TransitionRule {
  from: ApplicationStatus;
  to: ApplicationStatus;
  allowedActors: ApplicationActor[];
}

export const APPLICATION_TRANSITIONS: TransitionRule[] = [
  { from: ApplicationStatus.SUBMITTED, to: ApplicationStatus.UNDER_REVIEW, allowedActors: ['LANDLORD'] },
  { from: ApplicationStatus.SUBMITTED, to: ApplicationStatus.SHORTLISTED, allowedActors: ['LANDLORD'] },
  { from: ApplicationStatus.SUBMITTED, to: ApplicationStatus.SELECTED, allowedActors: ['LANDLORD'] },
  { from: ApplicationStatus.SUBMITTED, to: ApplicationStatus.REJECTED, allowedActors: ['LANDLORD'] },
  { from: ApplicationStatus.SUBMITTED, to: ApplicationStatus.WITHDRAWN, allowedActors: ['TENANT'] },
  { from: ApplicationStatus.SUBMITTED, to: ApplicationStatus.WAITLISTED, allowedActors: ['SYSTEM'] },
  { from: ApplicationStatus.UNDER_REVIEW, to: ApplicationStatus.SHORTLISTED, allowedActors: ['LANDLORD'] },
  { from: ApplicationStatus.UNDER_REVIEW, to: ApplicationStatus.SELECTED, allowedActors: ['LANDLORD'] },
  { from: ApplicationStatus.UNDER_REVIEW, to: ApplicationStatus.REJECTED, allowedActors: ['LANDLORD'] },
  { from: ApplicationStatus.UNDER_REVIEW, to: ApplicationStatus.WITHDRAWN, allowedActors: ['TENANT'] },
  { from: ApplicationStatus.UNDER_REVIEW, to: ApplicationStatus.WAITLISTED, allowedActors: ['SYSTEM'] },
  { from: ApplicationStatus.SHORTLISTED, to: ApplicationStatus.SELECTED, allowedActors: ['LANDLORD'] },
  { from: ApplicationStatus.SHORTLISTED, to: ApplicationStatus.REJECTED, allowedActors: ['LANDLORD'] },
  { from: ApplicationStatus.SHORTLISTED, to: ApplicationStatus.WITHDRAWN, allowedActors: ['TENANT'] },
  { from: ApplicationStatus.SHORTLISTED, to: ApplicationStatus.WAITLISTED, allowedActors: ['SYSTEM'] },
  { from: ApplicationStatus.WAITLISTED, to: ApplicationStatus.SELECTED, allowedActors: ['SYSTEM'] },
  { from: ApplicationStatus.WAITLISTED, to: ApplicationStatus.WITHDRAWN, allowedActors: ['TENANT'] },
  { from: ApplicationStatus.SELECTED, to: ApplicationStatus.EXPIRED, allowedActors: ['SYSTEM'] },
  { from: ApplicationStatus.SELECTED, to: ApplicationStatus.WITHDRAWN, allowedActors: ['TENANT'] },
];

export class ApplicationStateMachine {
  static normalize(status: ApplicationStatus): ApplicationStatus {
    if (status === ApplicationStatus.ACCEPTED || status === ApplicationStatus.ESCROW_PENDING) {
      return ApplicationStatus.SELECTED;
    }

    return status;
  }

  static canTransition(
    from: ApplicationStatus,
    to: ApplicationStatus,
    actor: ApplicationActor,
  ): boolean {
    const normalizedFrom = this.normalize(from);
    const normalizedTo = this.normalize(to);
    if (normalizedFrom === normalizedTo) return false;

    const rule = APPLICATION_TRANSITIONS.find(
      (item) => item.from === normalizedFrom && item.to === normalizedTo,
    );
    return Boolean(rule && (rule.allowedActors.includes(actor) || actor === 'ADMIN'));
  }

  static getAllowedTransitions(
    from: ApplicationStatus,
    actor: ApplicationActor,
  ): ApplicationStatus[] {
    const normalizedFrom = this.normalize(from);
    return APPLICATION_TRANSITIONS
      .filter((rule) => rule.from === normalizedFrom && (rule.allowedActors.includes(actor) || actor === 'ADMIN'))
      .map((rule) => rule.to);
  }

  static getAllowedSources(
    to: ApplicationStatus,
    actor: ApplicationActor,
  ): ApplicationStatus[] {
    const normalizedTo = this.normalize(to);
    return APPLICATION_TRANSITIONS
      .filter((rule) => rule.to === normalizedTo && (rule.allowedActors.includes(actor) || actor === 'ADMIN'))
      .map((rule) => rule.from);
  }
}