import { Inject, Injectable } from '@nestjs/common';
import type { CreateJobSourceInput, JobSource } from '@alter-ego/shared';
import { AuditRepository, JobSourceRepository, MailImportRepository } from '@alter-ego/storage';
import type { AuthorizationContext } from '../authorization/authorization-context';
import { requireOwner } from '../authorization/authorization-context';
import { notFound, validation } from '../errors';
import { DomainsService } from '../domains/domains.service';

/**
 * LinkedIn-assisted job source. Per the LinkedIn User Agreement and Apply
 * Connect policy, this module performs NO scraping, login, or automated UI
 * submission. It accepts a user-pasted LinkedIn job link or a LinkedIn
 * job-alert email imported from Gmail, prepares tailored application materials
 * (a jobs case + job_application draft), and hands LinkedIn submission off to
 * the owner. `attemptedAt` vs `confirmedAt` are recorded truthfully and
 * separately — an attempted handoff is never presented as a confirmed
 * submission.
 */
@Injectable()
export class JobSourceService {
  constructor(
    @Inject(JobSourceRepository) private readonly sources: JobSourceRepository,
    @Inject(MailImportRepository) private readonly imports: MailImportRepository,
    @Inject(AuditRepository) private readonly audit: AuditRepository,
    private readonly domains: DomainsService,
  ) {}

  list(ctx: AuthorizationContext): JobSource[] {
    requireOwner(ctx);
    return this.sources.list();
  }

  /** Registers a user-pasted LinkedIn link or an imported LinkedIn job alert. */
  create(ctx: AuthorizationContext, input: CreateJobSourceInput): JobSource {
    requireOwner(ctx);
    if (input.kind === 'linkedin_link' && !isLinkedInUrl(input.ref)) {
      throw validation('a linkedin_link source must reference an https:// linkedin.com URL');
    }
    if (input.kind === 'linkedin_alert' && !this.imports.getById(input.ref)) {
      throw validation('a linkedin_alert source must reference an imported Gmail message');
    }
    const source = this.sources.create({
      kind: input.kind,
      ref: input.ref,
      title: input.title ?? null,
      role: input.role,
    });
    this.audit.record({
      actor: 'owner',
      action: 'job_source.created',
      decision: 'allow',
      targetType: 'job_source',
      targetId: source.id,
      reason: `${input.kind} for role ${input.role}`,
    });
    return source;
  }

  /**
   * Prepares tailored application materials: opens a jobs case and composes a
   * job_application draft. The draft is the owner's to review/approve; nothing
   * is submitted here. The draft body never labels the placeholder material as
   * a submitted or confirmed application.
   */
  prepare(ctx: AuthorizationContext, id: string): JobSource {
    requireOwner(ctx);
    const source = this.sources.getById(id);
    if (!source) {
      throw notFound('job source', id);
    }
    if (source.caseId) {
      return source;
    }
    const caseRecord = this.domains.createCase(ctx, {
      goalId: null,
      domain: 'jobs',
      payload: { role: source.role, location: 'see source' },
    });
    this.domains.createDraft(ctx, caseRecord.id, {
      kind: 'job_application',
      subject: `Application: ${source.role}${source.title ? ` at ${source.title}` : ''}`,
      body: `Draft application materials for ${source.role}.\nSource: ${source.ref}\nReview and tailor before the owner submits; nothing has been submitted.`,
      recipient: 'owner',
      target: source.ref,
    });
    this.sources.linkCase(id, caseRecord.id);
    this.sources.markPrepared(id);
    return this.sources.getById(id) as JobSource;
  }

  /** Hands LinkedIn submission off to the owner (records the attempt). */
  handOff(ctx: AuthorizationContext, id: string): JobSource {
    requireOwner(ctx);
    this.requireSource(id);
    const updated = this.sources.markHandedOff(id);
    if (!updated) {
      throw notFound('job source', id);
    }
    this.audit.record({
      actor: 'owner',
      action: 'job_source.handed_off',
      decision: 'allow',
      targetType: 'job_source',
      targetId: id,
      reason: 'LinkedIn submission handed to owner (attempted, not automated)',
    });
    return updated;
  }

  /** The owner reports they submitted on LinkedIn themselves. */
  markSubmitted(ctx: AuthorizationContext, id: string): JobSource {
    requireOwner(ctx);
    this.requireSource(id);
    const updated = this.sources.markSubmittedByOwner(id);
    if (!updated) {
      throw notFound('job source', id);
    }
    return updated;
  }

  /** The owner confirms the submission outcome (attempted → confirmed). */
  confirm(ctx: AuthorizationContext, id: string): JobSource {
    requireOwner(ctx);
    const source = this.requireSource(id);
    if (source.attemptedAt === null) {
      throw validation('cannot confirm a job source that was never attempted');
    }
    const updated = this.sources.markConfirmed(id);
    if (!updated) {
      throw notFound('job source', id);
    }
    this.audit.record({
      actor: 'owner',
      action: 'job_source.confirmed',
      decision: 'allow',
      targetType: 'job_source',
      targetId: id,
      reason: 'owner confirmed LinkedIn submission outcome',
    });
    return updated;
  }

  private requireSource(id: string): JobSource {
    const source = this.sources.getById(id);
    if (!source) {
      throw notFound('job source', id);
    }
    return source;
  }
}

/**
 * Conservative check that a pasted link points at an HTTPS LinkedIn URL. HTTP
 * is rejected outright, and no scraping or automated access is performed — this
 * is only a provenance guard for the stored link.
 */
export function isLinkedInUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return (
      parsed.protocol === 'https:' &&
      (parsed.hostname === 'linkedin.com' || parsed.hostname.endsWith('.linkedin.com'))
    );
  } catch {
    return false;
  }
}
