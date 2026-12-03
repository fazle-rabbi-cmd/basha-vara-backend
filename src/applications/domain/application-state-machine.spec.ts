import { describe, expect, it } from 'vitest';
import { ApplicationStatus } from '@prisma/client';
import { ApplicationStateMachine } from './application-state-machine.js';

describe('ApplicationStateMachine', () => {
  it('normalizes legacy accepted and escrow-pending states to selected', () => {
    expect(ApplicationStateMachine.normalize(ApplicationStatus.ACCEPTED)).toBe(ApplicationStatus.SELECTED);
    expect(ApplicationStateMachine.normalize(ApplicationStatus.ESCROW_PENDING)).toBe(ApplicationStatus.SELECTED);
    expect(ApplicationStateMachine.canTransition(
      ApplicationStatus.ACCEPTED,
      ApplicationStatus.EXPIRED,
      'SYSTEM',
    )).toBe(true);
  });

  it('allows the landlord review path', () => {
    expect(ApplicationStateMachine.canTransition(
      ApplicationStatus.SUBMITTED,
      ApplicationStatus.UNDER_REVIEW,
      'LANDLORD',
    )).toBe(true);
    expect(ApplicationStateMachine.canTransition(
      ApplicationStatus.UNDER_REVIEW,
      ApplicationStatus.SHORTLISTED,
      'LANDLORD',
    )).toBe(true);
    expect(ApplicationStateMachine.canTransition(
      ApplicationStatus.SHORTLISTED,
      ApplicationStatus.SELECTED,
      'LANDLORD',
    )).toBe(true);
  });

  it('allows tenant withdrawals only from active application states', () => {
    expect(ApplicationStateMachine.canTransition(
      ApplicationStatus.SUBMITTED,
      ApplicationStatus.WITHDRAWN,
      'TENANT',
    )).toBe(true);
    expect(ApplicationStateMachine.canTransition(
      ApplicationStatus.SELECTED,
      ApplicationStatus.WITHDRAWN,
      'TENANT',
    )).toBe(true);
    expect(ApplicationStateMachine.canTransition(
      ApplicationStatus.REJECTED,
      ApplicationStatus.WITHDRAWN,
      'TENANT',
    )).toBe(false);
  });

  it('allows system waitlisting, promotion, and deadline expiry', () => {
    expect(ApplicationStateMachine.canTransition(
      ApplicationStatus.SHORTLISTED,
      ApplicationStatus.WAITLISTED,
      'SYSTEM',
    )).toBe(true);
    expect(ApplicationStateMachine.canTransition(
      ApplicationStatus.WAITLISTED,
      ApplicationStatus.SELECTED,
      'SYSTEM',
    )).toBe(true);
    expect(ApplicationStateMachine.canTransition(
      ApplicationStatus.SELECTED,
      ApplicationStatus.EXPIRED,
      'SYSTEM',
    )).toBe(true);
  });

  it('rejects unauthorized, skipped, terminal, and self transitions', () => {
    expect(ApplicationStateMachine.canTransition(
      ApplicationStatus.SUBMITTED,
      ApplicationStatus.SELECTED,
      'TENANT',
    )).toBe(false);
    expect(ApplicationStateMachine.canTransition(
      ApplicationStatus.REJECTED,
      ApplicationStatus.SELECTED,
      'LANDLORD',
    )).toBe(false);
    expect(ApplicationStateMachine.canTransition(
      ApplicationStatus.SUBMITTED,
      ApplicationStatus.SUBMITTED,
      'LANDLORD',
    )).toBe(false);
  });

  it('returns the actions available to an actor', () => {
    expect(ApplicationStateMachine.getAllowedTransitions(
      ApplicationStatus.SUBMITTED,
      'TENANT',
    )).toEqual([ApplicationStatus.WITHDRAWN]);
    expect(ApplicationStateMachine.getAllowedTransitions(
      ApplicationStatus.SUBMITTED,
      'LANDLORD',
    )).toContain(ApplicationStatus.SELECTED);
  });

  it('returns eligible source statuses for automatic waitlisting', () => {
    expect(ApplicationStateMachine.getAllowedSources(
      ApplicationStatus.WAITLISTED,
      'SYSTEM',
    )).toEqual([
      ApplicationStatus.SUBMITTED,
      ApplicationStatus.UNDER_REVIEW,
      ApplicationStatus.SHORTLISTED,
    ]);
  });
});