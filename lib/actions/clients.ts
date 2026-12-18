"use server";
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { activeActor } from "@/lib/care-service";
import { saveResident } from "@/lib/care-residents";
export async function createClient(formData: FormData) {
  const user = await requireUser();
  await saveResident(await activeActor(user.id), Object.fromEntries(formData));
  revalidatePath("/care");
  revalidatePath("/clients");
}
