import { DEMO_EMAIL, resetDemoData, seedDemoIfMissing } from '../server/lib/demo';
import { closeDb, get } from '../server/lib/db';

async function main(): Promise<void> {
  const existing = await get<{ id: string }>('SELECT id FROM users WHERE email = ?', DEMO_EMAIL);
  const shouldReset = process.argv.includes('--reset');

  if (!existing) {
    await seedDemoIfMissing();
    console.log(`Demo account created: ${DEMO_EMAIL}`);
  } else if (shouldReset) {
    await resetDemoData(existing.id);
    console.log(`Demo account reset with fresh sample data: ${DEMO_EMAIL}`);
  } else {
    console.log(`Demo account already exists: ${DEMO_EMAIL}`);
    console.log('Run "npm run reset-demo" to rebuild it with fresh sample data.');
  }
}

main()
  .then(() => closeDb())
  .catch(async (error: unknown) => {
    console.error(error);
    await closeDb();
    process.exitCode = 1;
  });
