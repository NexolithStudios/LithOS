#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/9032abadc269ab6975cf3cf1474be1485ef7657b17b2a6f0a0ac6e3893dcff0d/contract';
import endContract from '../../snapshots/9032abadc269ab6975cf3cf1474be1485ef7657b17b2a6f0a0ac6e3893dcff0d/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/cd4f6e5e6c48fac6115701afa5a11e2046c35b8ce8215667a63db1075398c592/contract';
import startContract from '../../snapshots/cd4f6e5e6c48fac6115701afa5a11e2046c35b8ce8215667a63db1075398c592/contract.json' with { type: 'json' };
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
      this.createSchema({ schema: 'nexus' }),
      this.createTable({
        schema: 'nexus',
        table: 'member_profiles',
        columns: [
          col('bio', 'text', {
            notNull: true,
            default: lit(''),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('level', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('serverId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('userId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('xp', 'int4', { notNull: true, default: lit(0), codecRef: { codecId: 'pg/int4@1' } }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression('member_profiles_xp_4ad922ee', sql`xp >= 0`),
        ],
      }),
      this.createTable({
        schema: 'nexus',
        table: 'settings',
        columns: [
          col('channelId', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('quietChannelIds', 'text[]', {
            notNull: true,
            default: lit([]),
            codecRef: { codecId: 'pg/text@1', many: true },
          }),
          col('rules', 'jsonb', { notNull: true, codecRef: { codecId: 'pg/jsonb@1' } }),
          col('serverId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [
          primaryKey(['serverId']),
          checkExpression(
            'settings_quietChannelIds_elem_not_null_69318538',
            sql`array_position("quietChannelIds", NULL) IS NULL`,
          ),
        ],
      }),
      this.createTable({
        schema: 'nexus',
        table: 'xp_entries',
        columns: [
          col('amount', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('createdAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('projectId', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
          col('reference', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('serverId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('source', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('takenBackAt', 'timestamptz(3)', {
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('userId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression('xp_entries_amount_2ce36fec', sql`amount >= 0`),
          checkExpression(
            'xp_entries_source_check_86556724',
            sql`"source" IN ('report', 'fix', 'idea', 'task', 'feedback', 'chat')`,
          ),
        ],
      }),
      this.addUnique({
        schema: 'nexus',
        table: 'member_profiles',
        constraint: 'member_profiles_serverId_userId_key',
        columns: ['serverId', 'userId'],
      }),
      this.addUnique({
        schema: 'nexus',
        table: 'xp_entries',
        constraint: 'xp_entries_serverId_userId_source_reference_key',
        columns: ['serverId', 'userId', 'source', 'reference'],
      }),
      this.createIndex({
        schema: 'nexus',
        table: 'member_profiles',
        index: 'member_profiles_serverId_idx_cfc44675',
        columns: ['serverId'],
      }),
      this.createIndex({
        schema: 'nexus',
        table: 'member_profiles',
        index: 'member_profiles_serverId_xp_idx_37a201cf',
        columns: ['serverId', 'xp'],
      }),
      this.createIndex({
        schema: 'nexus',
        table: 'xp_entries',
        index: 'xp_entries_projectId_idx_a96e4d92',
        columns: ['projectId'],
      }),
      this.createIndex({
        schema: 'nexus',
        table: 'xp_entries',
        index: 'xp_entries_reference_idx_313dc7c9',
        columns: ['reference'],
      }),
      this.createIndex({
        schema: 'nexus',
        table: 'xp_entries',
        index: 'xp_entries_serverId_createdAt_idx_d83c80b8',
        columns: ['serverId', 'createdAt'],
      }),
      this.createIndex({
        schema: 'nexus',
        table: 'xp_entries',
        index: 'xp_entries_serverId_idx_cfc44675',
        columns: ['serverId'],
      }),
      this.addForeignKey({
        schema: 'nexus',
        table: 'member_profiles',
        foreignKey: {
          name: 'member_profiles_serverId_fkey',
          columns: ['serverId'],
          references: { schema: 'platform', table: 'servers', columns: ['id'] },
          onDelete: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'nexus',
        table: 'settings',
        foreignKey: {
          name: 'settings_serverId_fkey',
          columns: ['serverId'],
          references: { schema: 'platform', table: 'servers', columns: ['id'] },
          onDelete: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'nexus',
        table: 'xp_entries',
        foreignKey: {
          name: 'xp_entries_projectId_fkey',
          columns: ['projectId'],
          references: { schema: 'core', table: 'projects', columns: ['id'] },
          onDelete: 'setNull',
        },
      }),
      this.addForeignKey({
        schema: 'nexus',
        table: 'xp_entries',
        foreignKey: {
          name: 'xp_entries_serverId_fkey',
          columns: ['serverId'],
          references: { schema: 'platform', table: 'servers', columns: ['id'] },
          onDelete: 'cascade',
        },
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
