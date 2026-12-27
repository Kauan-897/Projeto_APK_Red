# Gestão Igreja

SaaS de gestão de igrejas: eventos, escalas, membros, ministérios e filiais.
Cada igreja é um *tenant* isolado no mesmo banco.

**Stack:** React 19 + Vite + Tailwind · Supabase (Postgres, Auth, RLS)

**Site publicado:** [projeto-apk-red.vercel.app](https://projeto-apk-red.vercel.app)

---

## Começando

Pré-requisitos: **Node 20+**, **Git** e, para rodar o banco local, **Docker Desktop**.

```bash
git clone https://github.com/Kauan-897/Projeto_APK_Red.git
cd Projeto_APK_Red
npm install
cp .env.example .env      # no PowerShell: Copy-Item .env.example .env
```

Preencha o `.env` com a URL e a *anon key* do Supabase
(*Project Settings → API*). **Nunca commite o `.env`.**

```bash
npm run dev               # http://localhost:5173
```

### Banco local (recomendado para desenvolver)

Com o Docker aberto:

```bash
npm run db:start          # sobe Postgres + Auth + Studio locais e aplica as migrations
```

O comando mostra a `API URL` e a `anon key` locais: use-as no `.env`.
O Studio fica em [http://localhost:54323](http://localhost:54323).

```bash
npm run db:reset          # recria o banco local do zero a partir das migrations
npm run db:stop
```

---

## Banco de dados: migrations

Todo o schema fica em `supabase/migrations/`, em ordem cronológica.
**Não altere o banco de produção pelo painel**: crie uma migration.

1. Faça a mudança no banco **local** (pelo Studio ou SQL).
2. Gere o arquivo: `npm run db:diff -- nome_da_mudanca`
3. Revise o SQL gerado, rode `npm run db:reset` e teste.
4. Commit + Pull Request. Depois do merge, aplique em produção:
   `npm run db:push` (requer `npx supabase link` feito uma vez).

`supabase/legacy/` guarda os scripts antigos, só como referência.

### Primeira vez aplicando em produção

`20261127000000_baseline_producao.sql` é o schema que já existia em produção
(extraído com `supabase db dump`). Ela **não** deve rodar de novo lá:

```bash
npx supabase login
npx supabase link --project-ref <ref-do-projeto>   # rode dentro da pasta do projeto
npx supabase migration repair --status applied 20261127000000
npx supabase db push
```

---

## Cargos e permissões

| Cargo | Pode |
|---|---|
| `desenvolvedor` | Admin da plataforma (dono do SaaS): vê e gerencia todas as igrejas |
| `pastor`, `admin` | Administram a própria igreja: filiais, cargos, criação de usuários |
| `lider_homem`, `lider_mulher`, `supervisor` | Eventos, escalas, ministérios e vídeos da própria igreja |
| `membro` | Vê os dados da igreja, se voluntaria em escalas, pede entrada em ministérios e grupos |

**Pequenos Grupos** (`/grupos`): pastor, admin e supervisor criam grupos e escolhem os líderes; o líder (qualquer membro)
cuida só do grupo dele: dados, pedidos de entrada e presença. O endereço e os participantes só aparecem para quem é do
grupo ou cuida dele. As tabelas `small_group*` não têm acesso direto: tudo passa pelas funções da migration.

**Backup** (`/backup`): pastor e admin baixam tudo da igreja; supervisor, só eventos, escalas e grupos. O arquivo é um `.zip`
com um CSV por assunto. O banco exige a senha digitada nos últimos 10 minutos e registra cada download. Módulo novo entra
como mais uma chave em `church_backup()`. É uma cópia para consulta, não substitui o backup do Supabase.

Regras garantidas **no banco** (RLS + triggers), não só na tela:

- Todo cadastro nasce como `membro`; o cargo enviado pelo navegador é ignorado.
- Ninguém altera o próprio cargo ou a própria igreja.
- Toda leitura e escrita é limitada à igreja do usuário.

Para tornar alguém admin da plataforma, rode no SQL Editor do Supabase:

```sql
update public.profiles set role = 'desenvolvedor' where email = 'pessoa@exemplo.com';
```

---

## SaaS: igrejas, convites e assinaturas

- **Nova igreja:** quem cria conta sem convite pode cadastrar a própria igreja e vira o pastor dela.
  Toda igreja nova ganha **14 dias de teste grátis**.
- **Membros entram só por convite:** pastor/admin geram links em **Convites** (cargo, número de usos e validade).
  Supervisor gera convites só de membro.
- **Planos por faixa de membros** na tabela `plans` (preços em centavos, editáveis sem deploy).
- **Vídeos** (`/videos`): a liderança publica links https; YouTube e Vimeo tocam dentro do app, os demais abrem em outra aba.
  Nada é carregado desses sites antes de a pessoa tocar em assistir.
- **Sem acesso** (teste vencido, pagamento atrasado há mais de 7 dias ou cancelada), a igreja fica em
  **modo somente leitura**: vê tudo, não grava nada.
- **Admin da plataforma:** no dashboard, em *Assinaturas e Testes*, estende/encurta o teste de cada igreja, libera como cortesia, troca o plano de quem está com o mês pago e cobra (ou dispensa) a diferença.

### Configurar o Asaas

1. Crie uma conta no [sandbox do Asaas](https://sandbox.asaas.com) e gere a chave da API.
2. No Supabase, em *Edge Functions → Secrets*, cadastre:
   - `ASAAS_API_KEY`: a chave da API
   - `ASAAS_BASE_URL`: `https://api-sandbox.asaas.com/v3` (em produção, `https://api.asaas.com/v3`)
   - `ASAAS_WEBHOOK_TOKEN`: um texto aleatório e longo
3. Publique as funções: `npx supabase functions deploy asaas-checkout asaas-webhook asaas-admin`
4. No Asaas, em *Integrações → Webhooks*, aponte para
   `https://<ref-do-projeto>.supabase.co/functions/v1/asaas-webhook`, usando o mesmo token do passo 2,
   com os eventos de cobrança (`PAYMENT_*`) e de assinatura (`SUBSCRIPTION_*`).

Para testar localmente: `npx supabase functions serve --env-file <arquivo-com-as-variaveis>`.

---

## LGPD

Pertencer a uma igreja revela convicção religiosa: **dado pessoal sensível** (LGPD art. 5º, II).
Por isso o app foi desenhado assim:

| Exigência | Como o app cumpre |
|---|---|
| Consentimento específico e destacado (art. 11, I) | Tela obrigatória antes de usar o app; sem ela não se cria nem se entra em igreja (garantido no banco) |
| Registro do consentimento (art. 8º) | Tabela `consents`, só de inclusão, com versão do texto e data |
| Dados de crianças (art. 14) | Consentimento próprio do responsável; revogar apaga os dados dos filhos |
| Minimização (art. 6º, III) | Membros veem só nome, foto e cargo uns dos outros; contato e dados pessoais só o titular e a liderança (permissões por coluna) |
| Direitos do titular (art. 18) | *Meus dados*: corrigir, baixar tudo em JSON, revogar, sair da igreja, excluir a conta |
| Registro das operações (art. 37) | `audit_log`: cargos, entradas/saídas, exportações, exclusões |
| Encarregado (art. 41) | Contato do encarregado por igreja, em *Meus dados* |

**Antes de vender:** preencha os dados da empresa em `src/legal/documents.js` e peça a um
advogado para revisar os textos. Ao alterar um texto, atualize a versão no arquivo **e** em
`public.legal_versions` (nova migration): todos terão de aceitar de novo.

---

## Notificações

Central de avisos dentro do app (sino no menu, atualizado em tempo real), gerados pelo banco:

- **Escalas:** membro escalado, voluntário aprovado; a liderança é avisada de voluntários e recusas
- **Ministérios:** pedido de entrada (para o líder) e aprovação (para o membro)
- **Eventos:** novo evento para toda a igreja
- **Vídeos:** novo vídeo para toda a igreja
- **Backup:** lembrete semanal ou mensal (pastor, admin e supervisor)
- **Aparelho novo:** aviso ao titular quando a conta entra em outro navegador
- **Grupos:** pedido de entrada (líder), aprovação e lembrete na véspera (participantes)
- **Lembretes diários às 9h** (pg_cron): evento amanhã, escala amanhã, teste grátis acabando
- Avisos lidos há mais de 90 dias são apagados automaticamente

Cada notificação é uma linha em `public.notifications`: é a base para enviar também por e-mail
ou push no futuro.

---

## Recuperação de senha

"Esqueci minha senha" envia um link para `/redefinir-senha`. Em produção, cadastre a URL do site
em *Supabase → Authentication → URL Configuration → Redirect URLs* (ex.: `https://seu-site.com/**`).

Para usar o app local com o banco de produção, crie `.env.producao.local` com a URL e a anon key
de produção e rode `npm run dev:producao`.

---

## Fluxo de trabalho da equipe

- Nunca commite direto na `main`: crie uma branch (`feat/...`, `fix/...`) e abra um Pull Request.
- O CI (GitHub Actions) roda lint, build e aplica as migrations num banco limpo a cada PR.
- Antes de abrir o PR: `npm run lint` e `npm run build`.

## Painel do administrador e modo suporte

- O cargo `desenvolvedor` abre `/admin`: números, igrejas, cobranças e contas. O painel mostra só a liderança e números de uso, nunca a lista de membros.
- Para ver ou corrigir dados de uma igreja, o pastor permite em **Suporte** (24 horas, pode encerrar antes). Igrejas marcadas como **de teste** abrem sem pedir.
- Quem garante isso é o banco: use sempre `my_church_id()`, `is_church_admin()` e `is_church_leader()` nas policies. **Não** acrescente `or is_platform_admin()` em tabelas com dados das igrejas.
- Tabela nova com dados de igreja: inclua o gatilho `audit_support_change` para a alteração aparecer no histórico do pastor.
- Pedidos de ajuda: o pastor escreve em **Suporte** e o admin responde na aba **Ajuda**. As tabelas `help_requests` e `help_messages` só abrem pelas funções `help_*`.
- Avisos: a aba **Avisos** envia uma notificação para a liderança ou para todos (`announce_send`), com destaque opcional no topo das telas. Dá para enviar antes só às igrejas de teste.
- Dúvidas (`/duvidas` e botão no evento): o membro maior de 18 pergunta e pelo menos dois responsáveis leem. O suporte **não** lê. As tabelas `church_question*` e `event_organizers` só abrem pelas funções `question_*` e de organizadores.
- Igreja excluída fica 30 dias na lixeira; o cron `limpar_lixeira` apaga os dados depois, sem apagar as contas das pessoas.
