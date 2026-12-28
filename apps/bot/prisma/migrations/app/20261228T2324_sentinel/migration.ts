#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/495d55b74a787737492b8dfa1221d6723e9a84bbc4baef38062f51a0db9f59ad/contract';
import endContract from '../../snapshots/495d55b74a787737492b8dfa1221d6723e9a84bbc4baef38062f51a0db9f59ad/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/5d194d2ddbab3027c732c1f7907e9e40eb94d6c9d3b6e0a05efa7620e3499c89/contract';
import startContract from '../../snapshots/5d194d2ddbab3027c732c1f7907e9e40eb94d6c9d3b6e0a05efa7620e3499c89/contract.json' with { type: 'json' };
import {
  Migration,
  MigrationCLI,
  checkExpression,
  col,
  fn,
  lit,
  primaryKey,
  sql,
} from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.createSchema({ schema: 'sentinel' }),
      this.createTable({
        schema: 'sentinel',
        table: 'appeals',
        columns: [
          col('answer', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('caseId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('createdAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('decidedAt', 'timestamptz(3)', {
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('reviewerId', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('status', 'text', {
            notNull: true,
            default: lit('waiting'),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('text', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression(
            'appeals_status_check_55b4ff72',
            sql`"status" IN ('waiting', 'accepted', 'declined')`,
          ),
        ],
      }),
      this.createTable({
        schema: 'sentinel',
        table: 'case_events',
        columns: [
          col('actorId', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('after', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('before', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('caseId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('createdAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('entryId', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('summary', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'sentinel',
        table: 'cases',
        columns: [
          col('closedAt', 'timestamptz(3)', {
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('createdAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('evidence', 'jsonb', { codecRef: { codecId: 'pg/jsonb@1' } }),
          col('expiresAt', 'timestamptz(3)', {
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('kind', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('memberId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('memberName', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('moderatorId', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('number', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('points', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('reason', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('serverId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('source', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('status', 'text', {
            notNull: true,
            default: lit('attempted'),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('told', 'bool', {
            notNull: true,
            default: lit(false),
            codecRef: { codecId: 'pg/bool@1' },
          }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression(
            'cases_kind_check_9206fe05',
            sql`"kind" IN ('warning', 'timeout', 'kick', 'ban')`,
          ),
          checkExpression(
            'cases_source_check_8d361e01',
            sql`"source" IN ('command', 'discord', 'escalation')`,
          ),
          checkExpression(
            'cases_status_check_3a7fc004',
            sql`"status" IN ('attempted', 'active', 'done', 'revoked')`,
          ),
        ],
      }),
      this.createTable({
        schema: 'sentinel',
        table: 'escalation_steps',
        columns: [
          col('days', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('kind', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('minutes', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
          col('points', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('serverId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression(
            'escalation_steps_kind_check_9206fe05',
            sql`"kind" IN ('warning', 'timeout', 'kick', 'ban')`,
          ),
        ],
      }),
      this.createTable({
        schema: 'sentinel',
        table: 'settings',
        columns: [
          col('channelId', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('createdAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('serverId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['serverId'])],
      }),
      this.addUnique({
        schema: 'sentinel',
        table: 'appeals',
        constraint: 'appeals_caseId_key',
        columns: ['caseId'],
      }),
      this.addUnique({
        schema: 'sentinel',
        table: 'case_events',
        constraint: 'case_events_entryId_key',
        columns: ['entryId'],
      }),
      this.addUnique({
        schema: 'sentinel',
        table: 'cases',
        constraint: 'cases_serverId_number_key',
        columns: ['serverId', 'number'],
      }),
      this.addUnique({
        schema: 'sentinel',
        table: 'escalation_steps',
        constraint: 'escalation_steps_serverId_points_key',
        columns: ['serverId', 'points'],
      }),
      this.createIndex({
        schema: 'sentinel',
        table: 'case_events',
        index: 'case_events_caseId_idx_f7093793',
        columns: ['caseId'],
      }),
      this.createIndex({
        schema: 'sentinel',
        table: 'cases',
        index: 'cases_memberId_idx_76b3c263',
        columns: ['memberId'],
      }),
      this.createIndex({
        schema: 'sentinel',
        table: 'cases',
        index: 'cases_serverId_idx_cfc44675',
        columns: ['serverId'],
      }),
      this.createIndex({
        schema: 'sentinel',
        table: 'cases',
        index: 'cases_serverId_memberId_idx_5cf6b24b',
        columns: ['serverId', 'memberId'],
      }),
      this.createIndex({
        schema: 'sentinel',
        table: 'escalation_steps',
        index: 'escalation_steps_serverId_idx_cfc44675',
        columns: ['serverId'],
      }),
      this.addForeignKey({
        schema: 'sentinel',
        table: 'appeals',
        foreignKey: {
          name: 'appeals_caseId_fkey',
          columns: ['caseId'],
          references: { schema: 'sentinel', table: 'cases', columns: ['id'] },
          onDelete: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'sentinel',
        table: 'case_events',
        foreignKey: {
          name: 'case_events_caseId_fkey',
          columns: ['caseId'],
          references: { schema: 'sentinel', table: 'cases', columns: ['id'] },
          onDelete: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'sentinel',
        table: 'cases',
        foreignKey: {
          name: 'cases_serverId_fkey',
          columns: ['serverId'],
          references: { schema: 'platform', table: 'servers', columns: ['id'] },
          onDelete: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'sentinel',
        table: 'escalation_steps',
        foreignKey: {
          name: 'escalation_steps_serverId_fkey',
          columns: ['serverId'],
          references: { schema: 'platform', table: 'servers', columns: ['id'] },
          onDelete: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'sentinel',
        table: 'settings',
        foreignKey: {
          name: 'settings_serverId_fkey',
          columns: ['serverId'],
          references: { schema: 'platform', table: 'servers', columns: ['id'] },
          onDelete: 'cascade',
        },
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
