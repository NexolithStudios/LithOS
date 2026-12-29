#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/495d55b74a787737492b8dfa1221d6723e9a84bbc4baef38062f51a0db9f59ad/contract';
import startContract from '../../snapshots/495d55b74a787737492b8dfa1221d6723e9a84bbc4baef38062f51a0db9f59ad/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/cd4f6e5e6c48fac6115701afa5a11e2046c35b8ce8215667a63db1075398c592/contract';
import endContract from '../../snapshots/cd4f6e5e6c48fac6115701afa5a11e2046c35b8ce8215667a63db1075398c592/contract.json' with { type: 'json' };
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
      this.dropCheckConstraint({
        schema: 'sentinel',
        table: 'cases',
        constraint: 'cases_source_check_8d361e01',
      }),
      this.createTable({
        schema: 'sentinel',
        table: 'automod_rules',
        columns: [
          col('discordRuleId', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('kind', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('mode', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('serverId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('settings', 'jsonb', { notNull: true, codecRef: { codecId: 'pg/jsonb@1' } }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression(
            'automod_rules_kind_check_adfbd28e',
            sql`"kind" IN ('spam', 'links', 'gate', 'raid', 'words', 'flagged', 'mentions', 'suspected')`,
          ),
          checkExpression(
            'automod_rules_mode_check_185c3e65',
            sql`"mode" IN ('off', 'watch', 'enforce')`,
          ),
        ],
      }),
      this.createTable({
        schema: 'sentinel',
        table: 'link_rules',
        columns: [
          col('allowed', 'bool', { notNull: true, codecRef: { codecId: 'pg/bool@1' } }),
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('serverId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('site', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'sentinel',
        table: 'raid_incidents',
        columns: [
          col('decidedById', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('endedAt', 'timestamptz(3)', {
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('pausedUntil', 'timestamptz(3)', {
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('serverId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('startedAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('status', 'text', {
            notNull: true,
            default: lit('open'),
            codecRef: { codecId: 'pg/text@1' },
          }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression(
            'raid_incidents_status_check_0c667393',
            sql`"status" IN ('open', 'over', 'dismissed', 'cleared')`,
          ),
        ],
      }),
      this.createTable({
        schema: 'sentinel',
        table: 'raid_joins',
        columns: [
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('joinedAt', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('memberId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('raidId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.addColumn({
        schema: 'sentinel',
        table: 'cases',
        column: col('rule', 'text', { codecRef: { codecId: 'pg/text@1' } }),
      }),
      this.addColumn({
        schema: 'sentinel',
        table: 'settings',
        column: col('holdingRoleId', 'text', { codecRef: { codecId: 'pg/text@1' } }),
      }),
      this.addColumn({
        schema: 'sentinel',
        table: 'settings',
        column: col('skippedChannelIds', 'text[]', {
          notNull: true,
          default: lit([]),
          codecRef: { codecId: 'pg/text@1', many: true },
        }),
      }),
      this.addUnique({
        schema: 'sentinel',
        table: 'automod_rules',
        constraint: 'automod_rules_discordRuleId_key',
        columns: ['discordRuleId'],
      }),
      this.addUnique({
        schema: 'sentinel',
        table: 'automod_rules',
        constraint: 'automod_rules_serverId_kind_key',
        columns: ['serverId', 'kind'],
      }),
      this.addCheckConstraint({
        schema: 'sentinel',
        table: 'cases',
        constraint: 'cases_rule_check_f437709b',
        expression: sql`"rule" IN ('spam', 'links', 'gate', 'raid', 'words', 'flagged', 'mentions', 'suspected')`,
      }),
      this.addCheckConstraint({
        schema: 'sentinel',
        table: 'cases',
        constraint: 'cases_source_check_c4291a56',
        expression: sql`"source" IN ('command', 'discord', 'escalation', 'rule')`,
      }),
      this.addUnique({
        schema: 'sentinel',
        table: 'link_rules',
        constraint: 'link_rules_serverId_site_key',
        columns: ['serverId', 'site'],
      }),
      this.addUnique({
        schema: 'sentinel',
        table: 'raid_joins',
        constraint: 'raid_joins_raidId_memberId_key',
        columns: ['raidId', 'memberId'],
      }),
      this.addCheckConstraint({
        schema: 'sentinel',
        table: 'settings',
        constraint: 'settings_skippedChannelIds_elem_not_null_3f0b6626',
        expression: sql`array_position("skippedChannelIds", NULL) IS NULL`,
      }),
      this.createIndex({
        schema: 'sentinel',
        table: 'automod_rules',
        index: 'automod_rules_serverId_idx_cfc44675',
        columns: ['serverId'],
      }),
      this.createIndex({
        schema: 'sentinel',
        table: 'link_rules',
        index: 'link_rules_serverId_idx_cfc44675',
        columns: ['serverId'],
      }),
      this.createIndex({
        schema: 'sentinel',
        table: 'raid_incidents',
        index: 'raid_incidents_serverId_idx_cfc44675',
        columns: ['serverId'],
      }),
      this.createIndex({
        schema: 'sentinel',
        table: 'raid_joins',
        index: 'raid_joins_raidId_idx_996eeca9',
        columns: ['raidId'],
      }),
      this.addForeignKey({
        schema: 'sentinel',
        table: 'automod_rules',
        foreignKey: {
          name: 'automod_rules_serverId_fkey',
          columns: ['serverId'],
          references: { schema: 'platform', table: 'servers', columns: ['id'] },
          onDelete: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'sentinel',
        table: 'link_rules',
        foreignKey: {
          name: 'link_rules_serverId_fkey',
          columns: ['serverId'],
          references: { schema: 'platform', table: 'servers', columns: ['id'] },
          onDelete: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'sentinel',
        table: 'raid_incidents',
        foreignKey: {
          name: 'raid_incidents_serverId_fkey',
          columns: ['serverId'],
          references: { schema: 'platform', table: 'servers', columns: ['id'] },
          onDelete: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'sentinel',
        table: 'raid_joins',
        foreignKey: {
          name: 'raid_joins_raidId_fkey',
          columns: ['raidId'],
          references: { schema: 'sentinel', table: 'raid_incidents', columns: ['id'] },
          onDelete: 'cascade',
        },
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
