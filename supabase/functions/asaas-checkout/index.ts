// Cria a assinatura da igreja no Asaas e devolve o link da fatura (Pix, boleto
// ou cartão), ou troca o plano de quem já assina.
// O CPF/CNPJ só é aceito na primeira vez; depois vale o registrado em church_billing.
// Chamada pelo app logado: supabase.functions.invoke('asaas-checkout', { body: { plan_id, cpf_cnpj } })
import { createClient } from "npm:@supabase/supabase-js@2";
import { asaas, corsHeaders, isValidCpfOrCnpj, json } from "../_shared/asaas.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const admin = createClient(SUPABASE_URL, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false },
});

const onlyDigits = (s: string) => (s ?? "").replace(/\D/g, "");

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Método não permitido." }, 405);

  try {
    // Quem está chamando?
    const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
    const { data: userData, error: userErr } = await admin.auth.getUser(token);
    if (userErr || !userData.user) return json({ error: "Faça login novamente." }, 401);
    const user = userData.user;

    const { data: profile } = await admin
      .from("profiles")
      .select("id, role, church_id, full_name, email")
      .eq("id", user.id)
      .single();
    if (!profile?.church_id || !["pastor", "admin"].includes(profile.role)) {
      return json({ error: "Apenas o pastor ou admin da igreja pode contratar o plano." }, 403);
    }

    const { plan_id, cpf_cnpj } = await req.json().catch(() => ({}));
    const { data: plan } = await admin.from("plans").select("*").eq("id", plan_id).eq("active", true).single();
    if (!plan) return json({ error: "Plano inválido." }, 400);

    // O plano precisa comportar os membros atuais.
    const { count } = await admin
      .from("profiles")
      .select("id", { count: "exact", head: true })
      .eq("church_id", profile.church_id);
    if (plan.member_limit !== null && (count ?? 0) > plan.member_limit) {
      return json({ error: `Sua igreja tem ${count} membros; o plano ${plan.name} comporta ${plan.member_limit}.` }, 400);
    }

    const [{ data: church }, { data: sub }] = await Promise.all([
      admin.from("churches").select("id, name").eq("id", profile.church_id).single(),
      admin.from("church_subscriptions").select("*").eq("church_id", profile.church_id).single(),
    ]);

    const paidUntil = sub?.current_period_end ? new Date(sub.current_period_end) : null;
    const isPaid = sub?.status === "active" && paidUntil !== null && paidUntil.getTime() > Date.now();
    if (isPaid && sub?.plan_id === plan.id) {
      return json({ error: `O plano ${plan.name} já é o plano atual da igreja.` }, 400);
    }

    // 1. Cliente no Asaas (um por igreja), sempre com o documento registrado
    const { data: billing, error: billingErr } = await admin
      .from("church_billing").select("doc").eq("church_id", profile.church_id).maybeSingle();
    if (billingErr) throw new Error(billingErr.message);
    const saveDoc = async (doc: string) => {
      const { error } = await admin.from("church_billing")
        .upsert({ church_id: profile.church_id, doc, set_by: user.id }, { onConflict: "church_id", ignoreDuplicates: true });
      if (error) throw new Error(error.message);
    };

    let customerId: string | null = sub?.asaas_customer_id ?? null;
    if (customerId) {
      const customer = await asaas<{ cpfCnpj?: string }>(`/customers/${customerId}`);
      const current = onlyDigits(customer.cpfCnpj ?? "");
      if (!billing) {
        // Assinou antes de o documento ser registrado aqui.
        if (isValidCpfOrCnpj(current)) await saveDoc(current);
      } else if (billing.doc !== current) {
        // O admin da plataforma corrigiu o documento.
        await asaas(`/customers/${customerId}`, { method: "PUT", body: { name: church!.name, cpfCnpj: billing.doc } });
      }
    } else {
      const doc = billing?.doc ?? onlyDigits(cpf_cnpj);
      if (!isValidCpfOrCnpj(doc)) {
        return json({ error: "Informe um CPF ou CNPJ válido para a cobrança." }, 400);
      }
      const customer = await asaas<{ id: string }>("/customers", {
        method: "POST",
        body: {
          name: church!.name,
          email: profile.email,
          cpfCnpj: doc,
          externalReference: profile.church_id,
          notificationDisabled: false,
        },
      });
      customerId = customer.id;
      // Guarda já o cliente: se algo falhar adiante, a nova tentativa não cria outro.
      await admin.from("church_subscriptions").update({ asaas_customer_id: customerId }).eq("church_id", profile.church_id);
      await saveDoc(doc);
    }

    const value = plan.price_cents / 100;
    const description = `Gestão Igreja — plano ${plan.name}`;

    // 2. Assinatura mensal (troca o valor se já existir)
    // Assinatura cancelada não existe mais no Asaas: cria outra.
    let subscriptionId: string | null = sub?.status === "canceled" ? null : sub?.asaas_subscription_id ?? null;
    if (subscriptionId) {
      await asaas(`/subscriptions/${subscriptionId}`, {
        method: "PUT",
        body: { value, description, updatePendingPayments: true },
      });
    } else {
      const today = new Date().toISOString().slice(0, 10);
      const created = await asaas<{ id: string }>("/subscriptions", {
        method: "POST",
        body: {
          customer: customerId,
          billingType: "UNDEFINED", // o pagador escolhe Pix, boleto ou cartão
          value,
          nextDueDate: today,
          cycle: "MONTHLY",
          description,
          externalReference: profile.church_id,
        },
      });
      subscriptionId = created.id;
    }

    const { error: saveErr } = await admin
      .from("church_subscriptions")
      .update({
        plan_id: plan.id,
        asaas_customer_id: customerId,
        asaas_subscription_id: subscriptionId,
        // Voltou depois de cancelar: aguarda o pagamento (e não cria outra assinatura na próxima tentativa).
        ...(sub?.status === "canceled" ? { status: "past_due" } : {}),
      })
      .eq("church_id", profile.church_id);
    if (saveErr) throw new Error(saveErr.message);

    // 3. Mês já pago: o plano muda agora e o novo valor vem na próxima fatura.
    if (isPaid) return json({ ok: true, changed: true, invoiceUrl: null });

    // Senão, devolve a fatura em aberto (a vencida primeiro).
    const { data: payments } = await asaas<{ data: { invoiceUrl: string; status: string }[] }>(
      `/subscriptions/${subscriptionId}/payments`,
    );
    const open = payments?.find((p) => p.status === "OVERDUE") ?? payments?.find((p) => p.status === "PENDING");
    return json({ ok: true, changed: false, invoiceUrl: open?.invoiceUrl ?? null });
  } catch (err) {
    console.error(err);
    return json({ error: err instanceof Error ? err.message : "Erro inesperado." }, 500);
  }
});
