// Ações de cobrança do admin da plataforma (role "desenvolvedor"):
//   { action: "change_plan", church_id, plan_id }  troca o plano de uma igreja com o mês pago
//   { action: "charge", change_id, cents }         gera a fatura avulsa da diferença
import { createClient } from "npm:@supabase/supabase-js@2";
import { asaas, corsHeaders, json } from "../_shared/asaas.ts";
import { changePaidPlan, DIFF_PREFIX, isPaidUp, planTooSmall, syncCustomerDoc } from "../_shared/planos.ts";

const admin = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  { auth: { persistSession: false } },
);

const MIN_CENTS = 500; // menor cobrança aceita pelo Asaas
const STUCK_MS = 2 * 60 * 1000;

type Payment = { id: string; invoiceUrl: string; value: number; deleted?: boolean };

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Método não permitido." }, 405);

  try {
    const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
    const { data: userData, error: userErr } = await admin.auth.getUser(token);
    if (userErr || !userData.user) return json({ error: "Faça login novamente." }, 401);
    const { data: profile } = await admin.from("profiles").select("role").eq("id", userData.user.id).single();
    if (profile?.role !== "desenvolvedor") return json({ error: "Acesso restrito." }, 403);

    const body = await req.json().catch(() => ({}));
    if (body.action === "change_plan") return await changePlan(body, userData.user.id);
    if (body.action === "charge") return await charge(body, userData.user.id);
    return json({ error: "Ação inválida." }, 400);
  } catch (err) {
    console.error(err);
    return json({ error: err instanceof Error ? err.message : "Erro inesperado." }, 500);
  }
});

async function changePlan({ church_id, plan_id }: { church_id?: string; plan_id?: string }, userId: string) {
  const [{ data: plan }, { data: sub }] = await Promise.all([
    admin.from("plans").select("*").eq("id", plan_id ?? "").eq("active", true).maybeSingle(),
    admin.from("church_subscriptions").select("*").eq("church_id", church_id ?? "").maybeSingle(),
  ]);
  if (!plan || !sub) return json({ error: "Igreja ou plano inválido." }, 400);
  if (!isPaidUp(sub) || !sub.asaas_subscription_id) {
    return json({ error: "Só dá para trocar por aqui o plano de quem está com o mês pago. Antes disso, a própria igreja escolhe outro plano." }, 400);
  }
  if (sub.plan_id === plan.id) return json({ error: `O plano ${plan.name} já é o atual.` }, 400);
  const tooSmall = await planTooSmall(admin, sub.church_id, plan);
  if (tooSmall) return json({ error: tooSmall }, 400);

  return json({ ok: true, ...(await changePaidPlan(admin, { sub, plan, userId, byPlatform: true })) });
}

async function charge({ change_id, cents }: { change_id?: string; cents?: number }, userId: string) {
  const { data: change } = await admin
    .from("plan_changes")
    .select("*, plans!plan_changes_to_plan_fkey(name, price_cents), churches(name)")
    .eq("id", change_id ?? "").maybeSingle();
  if (!change) return json({ error: "Troca de plano não encontrada." }, 400);
  const max = change.plans.price_cents;
  if (!Number.isInteger(cents) || cents! < MIN_CENTS || cents! > max) {
    return json({ error: `O valor deve ficar entre R$ 5,00 e R$ ${(max / 100).toFixed(2).replace(".", ",")} (um mês do plano).` }, 400);
  }

  const { data: sub } = await admin
    .from("church_subscriptions").select("asaas_customer_id").eq("church_id", change.church_id).single();
  if (!sub?.asaas_customer_id) return json({ error: "Esta igreja ainda não tem cadastro no Asaas." }, 400);

  // Reserva a diferença: dois cliques não geram duas faturas. Uma reserva
  // abandonada (falha no meio) pode ser retomada depois de 2 minutos.
  const stuck = new Date(Date.now() - STUCK_MS).toISOString();
  const { data: claimed, error: claimErr } = await admin
    .from("plan_changes").update({ status: "gerando" })
    .eq("id", change.id)
    .or(`status.eq.pendente,and(status.eq.gerando,updated_at.lt."${stuck}")`)
    .select("id");
  if (claimErr) throw new Error(claimErr.message);
  if (!claimed?.length) return json({ error: "Esta diferença já foi cobrada, dispensada ou está sendo gerada." }, 409);

  const reference = `${DIFF_PREFIX}${change.id}`;
  let payment: Payment | undefined;
  try {
    // Se uma tentativa anterior chegou a criar a fatura, aproveita a mesma.
    const { data: existing } = await asaas<{ data: Payment[] }>(`/payments?externalReference=${reference}`);
    payment = existing?.find((p) => !p.deleted);
    if (!payment) {
      await syncCustomerDoc(admin, {
        churchId: change.church_id, churchName: change.churches.name, customerId: sub.asaas_customer_id, userId,
      });
      payment = await asaas<Payment>("/payments", {
        method: "POST",
        body: {
          customer: sub.asaas_customer_id,
          billingType: "UNDEFINED",
          value: cents! / 100,
          dueDate: new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10),
          description: `Gestão Igreja — diferença da mudança para o plano ${change.plans.name}`,
          externalReference: reference,
        },
      });
    }
  } catch (err) {
    // Recusa do Asaas (4xx): nada foi criado, libera para nova tentativa. Em falha de
    // rede não dá para saber, então a reserva fica e a retomada consulta o Asaas antes.
    if (err instanceof Error && /^Asaas 4\d\d/.test(err.message)) {
      await admin.from("plan_changes").update({ status: "pendente" }).eq("id", change.id).eq("status", "gerando");
    }
    throw err;
  }

  // O webhook pode ter marcado como paga antes; não rebaixa o status.
  const charged = { asaas_payment_id: payment.id, invoice_url: payment.invoiceUrl, charged_cents: Math.round(payment.value * 100) };
  const { error: saveErr } = await admin.from("plan_changes")
    .update({ ...charged, status: "cobrada" }).eq("id", change.id).eq("status", "gerando");
  if (saveErr) throw new Error(saveErr.message);
  return json({ ok: true, invoiceUrl: payment.invoiceUrl });
}
