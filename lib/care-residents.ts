import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from './prisma';
import { clientSchema } from './validation';
import { nextResidentId } from './resident-id';
import { admin, audit, type Actor } from './care-service';

// Updates the existing Client row used by CBHS, care plans, notes and reports.
export async function saveResident(actor: Actor, input: unknown) {
  admin(actor);
  const { id, expectedUpdatedAt, ...data } = clientSchema.extend({
    name: z.string().trim().min(2).max(100),
    id: z.string().min(1).optional(),
    expectedUpdatedAt: z.string().datetime().optional(),
  }).parse(input);
  if (id && !expectedUpdatedAt) throw new Error('Reload the resident record before editing.');
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      return await prisma.$transaction(async tx => {
        if (id) {
          const changed = await tx.client.updateMany({ where: { id, updatedAt: new Date(expectedUpdatedAt!) }, data });
          if (!changed.count) throw new Error('This resident was changed by another user. Reload before saving.');
          await audit(tx, actor, 'UPDATE_CLIENT', id);
          return tx.client.findUniqueOrThrow({ where: { id } });
        }
        const existing = await tx.client.findMany({ select: { clientId: true } });
        const clientId = nextResidentId(existing.map(c => c.clientId));
        const resident = await tx.client.create({ data: { ...data, clientId } });
        await audit(tx, actor, 'CREATE_CLIENT', resident.id);
        return resident;
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError) {
        if (error.code === 'P2002' && String(error.meta?.target).includes('medicaidId')) throw new Error('That Medicaid ID already belongs to another resident.');
        if (attempt < 4 && ['P2002', 'P2034', 'P1008'].includes(error.code)) continue;
      }
      throw error;
    }
  }
  throw new Error('Unable to save resident. Please try again.');
}
