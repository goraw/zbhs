import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { prisma } from './prisma';
import { admin, audit, checkClient, clientScope, type Actor } from './care-service';
import { dateSchema } from './care';

export function handoffScope(actor: Actor): Prisma.CareHandoffWhereInput {
  return actor.role === 'SUPER_ADMIN' ? {} : { OR: [{ clientId: null }, { client: clientScope(actor) }] };
}
const noteSchema = z.object({
  clientId: z.string().nullable(), title: z.string().trim().min(3).max(160),
  body: z.string().trim().min(5).max(4000), date: dateSchema,
  shift: z.enum(['DAY', 'EVENING', 'NIGHT']),
  category: z.enum(['SHIFT_UPDATE', 'CARE_OBSERVATION', 'FAMILY_VISITOR', 'FOLLOW_UP']),
  followUp: z.boolean(),
});
export async function createHandoff(actor: Actor, input: unknown) {
  const data = noteSchema.parse(input);
  return prisma.$transaction(async tx => {
    if (data.clientId) await checkClient(tx, actor, data.clientId);
    const note = await tx.careHandoff.create({ data: { ...data, staffId: actor.id } });
    await audit(tx, actor, 'CREATE_CARE_HANDOFF', note.id);
    return note;
  });
}
export async function acknowledgeHandoff(actor: Actor, id: string) {
  return prisma.$transaction(async tx => {
    if (!await tx.careHandoff.findFirst({ where: { id, ...handoffScope(actor) } })) throw new Error('Shift note not found or access denied.');
    await tx.careHandoffAcknowledgement.upsert({ where: { handoffId_userId: { handoffId: id, userId: actor.id } }, create: { handoffId: id, userId: actor.id }, update: {} });
    await audit(tx, actor, 'ACKNOWLEDGE_CARE_HANDOFF', id);
  });
}
export async function resolveHandoff(actor: Actor, id: string) {
  admin(actor);
  return prisma.$transaction(async tx => {
    const changed = await tx.careHandoff.updateMany({ where: { id, followUp: true, resolvedAt: null }, data: { resolvedAt: new Date(), resolvedBy: actor.id } });
    if (!changed.count) throw new Error('Follow-up is already resolved or unavailable.');
    await audit(tx, actor, 'RESOLVE_CARE_HANDOFF', id);
  });
}
export async function saveCareProfile(actor: Actor, input: unknown) {
  admin(actor);
  const { clientId, ...data } = z.object({
    clientId: z.string(), room: z.string().trim().max(80), careSummary: z.string().trim().max(4000),
    diet: z.string().trim().max(2000), mobility: z.string().trim().max(2000),
    allergies: z.string().trim().max(2000), fallRisk: z.enum(['UNKNOWN', 'LOW', 'MODERATE', 'HIGH']),
  }).parse(input);
  await prisma.$transaction(async tx => {
    await checkClient(tx, actor, clientId);
    await tx.careResidentProfile.upsert({ where: { clientId }, create: { clientId, ...data }, update: data });
    await audit(tx, actor, 'UPDATE_CARE_PROFILE', clientId);
  });
}
