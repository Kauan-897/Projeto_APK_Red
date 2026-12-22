// Troca de plano com o mês já pago e documento de cobrança.
// Usado por asaas-checkout (igreja) e asaas-admin (admin da plataforma).
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { asaas, isValidCpfOrCnpj } from "./asaas.ts";

export type Plan = { id: string; name: string; price_cents: number; member_limit: number | null };
export type Subscription = {
  church_id: string;
  plan_id: string | null;
  status: string;
  current_period_end: string | null;
  asaas_customer_id: string | null;
  asaas_subscription_id: string | null;
};

/** Prefixo da referência no Asaas: diferencia da mensalidade, cuja referência é o id da igreja. */
export const DIFF_PREFIX = "diferenca:";

export const isPaidUp = (sub: Subscription | null) =>
  sub?.status === "active" && sub.current_period_end !== null &&
  new Date(sub.current_period_end).getTime() > Date.now();

/** Diferença proporcional aos dias que faltam (mês de 30 dias). Espelha src/lib/saas.js. */
export function planDiffCents(fromCents: number, toCents: number, paidUntil: string): number {
  const days = Math.ceil((new Date(paidUntil).getTime() - Date.now()) / 86400000);
  return Math.max(0, Math.round((toCents - fromCents) * Math.min(30, Math.max(0, days)) / 30));
}

/** Mensagem de erro quando o plano não comporta os membros atuais; senão null. */
export async function planTooSmall(admin: SupabaseClient, churchId: string, plan: Plan): Promise<string | null> {
  const { count, error } = await admin
    .from("profiles").select("id", { count: "exact", head: true }).eq("church_id", churchId);
  if (error) throw new Error(error.message);
  return plan.member_limit !== null && (count ?? 0) > plan.member_limit
    ? `A igreja tem ${count} membros; o plano ${plan.name} comporta ${plan.member_limit}.`
    : null;
}

/** Deixa o cliente do Asaas com o documento registrado (ou registra o que já está lá). */
export async function syncCustomerDoc(
  admin: SupabaseClient,
  { churchId, churchName, customerId, userId }: { churchId: string; churchName: string; customerId: string; userId: string },
) {
  const { data: billing, error } = await admin
    .from("church_billing").select("doc").eq("church_id", churchId).maybeSingle();
  if (error) throw new Error(error.message);
  const customer = await asaas<{ cpfCnpj?: string }>(`/customers/${customerId}`);
  const current = (customer.cpfCnpj ?? "").replace(/\D/g, "");
  if (!billing) {
    // Assinou antes de o documento ser registrado aqui.
    if (!isValidCpfOrCnpj(current)) return;
    const { error: saveErr } = await admin.from("church_billing")
      .upsert({ church_id: churchId, doc: current, set_by: userId }, { onConflict: "church_id", ignoreDuplicates: true });
    if (saveErr) throw new Error(saveErr.message);
  } else if (billing.doc !== current) {
    // O admin da plataforma corrigiu o documento.
    await asaas(`/customers/${customerId}`, { method: "PUT", body: { name: churchName, cpfCnpj: billing.doc } });
  }
}

/** Troca o plano de quem está com o mês pago e registra a diferença a cobrar. */
export async function changePaidPlan(
  admin: SupabaseClient,
  { sub, plan, userId, byPlatform }: { sub: Subscription; plan: Plan; userId: string; byPlatform: boolean },
) {
  const { data: from } = await admin.from("plans").select("price_cents").eq("id", sub.plan_id).maybeSingle();
  const diff = planDiffCents(from?.price_cents ?? 0, plan.price_cents, sub.current_period_end!);

  // Registra antes: nenhuma troca acontece sem ficar anotada.
  const { data: change, error } = await admin.from("plan_changes").insert({
    church_id: sub.church_id,
    from_plan: sub.plan_id,
    to_plan: plan.id,
    changed_by: userId,
    by_platform: byPlatform,
    suggested_cents: diff,
    status: diff > 0 ? "pendente" : "sem_diferenca",
  }).select("id").single();
  if (error) throw new Error(error.message);

  try {
    await asaas(`/subscriptions/${sub.asaas_subscription_id}`, {
      method: "PUT",
      body: {
        value: plan.price_cents / 100,
        description: `Gestão Igreja — plano ${plan.name}`,
        updatePendingPayments: true,
      },
    });
    const { error: saveErr } = await admin
      .from("church_subscriptions").update({ plan_id: plan.id }).eq("church_id", sub.church_id);
    if (saveErr) throw new Error(saveErr.message);
  } catch (err) {
    await admin.from("plan_changes").delete().eq("id", change.id);
    throw err;
  }
  return { change_id: change.id as string, suggested_cents: diff };
}
