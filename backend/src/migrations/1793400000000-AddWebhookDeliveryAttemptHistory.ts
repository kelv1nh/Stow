import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddWebhookDeliveryAttemptHistory1793400000000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "webhook_delivery_logs"
      ADD COLUMN IF NOT EXISTS "attempt_history" jsonb NOT NULL DEFAULT '[]'
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "webhook_delivery_logs"
      DROP COLUMN IF EXISTS "attempt_history"
    `);
  }
}
