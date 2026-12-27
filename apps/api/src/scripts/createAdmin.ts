import bcrypt from 'bcryptjs';
import prisma from '../lib/database';
import { authSchemas } from '../middleware/validation';

/**
 * Creates the first SUPER_ADMIN. Refuses once one exists: further admins are
 * managed in the admin app, where the change is audited and needs MFA.
 */
export async function createFirstAdmin(input: { email?: string; password?: string; name?: string }) {
  const { error, value } = authSchemas.register.validate({
    email: input.email,
    password: input.password,
    name: input.name || 'Admin',
  });
  if (error) {
    throw new Error(`ADMIN_BOOTSTRAP_EMAIL / ADMIN_BOOTSTRAP_PASSWORD: ${error.message}`);
  }
  if (await prisma.user.findFirst({ where: { adminRole: 'SUPER_ADMIN', isDeleted: false } })) {
    throw new Error('A super admin already exists. Use the admin app to manage admins.');
  }
  if (await prisma.user.findUnique({ where: { email: value.email } })) {
    // Never promote silently: somebody else may have registered this address.
    throw new Error('This e-mail address is already registered. Use another one.');
  }

  return prisma.user.create({
    data: {
      name: value.name,
      email: value.email,
      passwordHash: await bcrypt.hash(value.password, 12),
      emailVerified: true,
      emailVerifiedAt: new Date(),
      isStaff: true,
      adminRole: 'SUPER_ADMIN',
    },
  });
}

if (require.main === module) {
  // Environment variables, so the password does not end up in the process list.
  createFirstAdmin({
    email: process.env.ADMIN_BOOTSTRAP_EMAIL,
    password: process.env.ADMIN_BOOTSTRAP_PASSWORD,
    name: process.env.ADMIN_BOOTSTRAP_NAME,
  })
    .then(() => console.log('Super admin created. Sign in to the admin app and set up MFA.'))
    .catch((error) => {
      console.error(error instanceof Error ? error.message : error);
      process.exitCode = 1;
    })
    .finally(() => prisma.$disconnect());
}
