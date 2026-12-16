# Site de Barbearia (demonstrativo) — Neon + Netlify

Site demonstrativo de portfólio pra vender a barbearias: página da loja,
agendamento online de verdade, **login só do dono**, agenda, edição de
serviços/preços/barbeiros e **faturamento por dia/semana/mês**.
Pagamento está **preparado e desligado** (`payment_enabled = false`).

Conteúdo de exemplo: "Navalha & Estilo". Quando fechar um cliente, troca os
dados na área do dono (ou cria outra loja no banco) e liga o pagamento com as
credenciais dele.

## Arquitetura

```
Navegador ── index.html + app.js (público) / admin.html + admin.js (dono, em /admin)
                 │  fetch /api/*
                 ▼
        netlify/functions/api.mjs               (Netlify Functions)
                 │  @neondatabase/serverless
                 ▼
        Neon Postgres (DATABASE_URL só em env)
```

- **Público (sem login):** ver loja/serviços/barbeiros, horários livres,
  agendar. Conflito de horário é barrado no banco por uma constraint de
  exclusão — dois clientes no mesmo horário com o mesmo barbeiro não passam,
  nem clicando no mesmo segundo.
- **Dono (login):** agenda (confirmar/concluir/cancelar), faturamento,
  editar loja/serviços/preços/barbeiros. Senha com hash scrypt, sessão em
  cookie `httpOnly + Secure + SameSite=Lax`, token guardado com hash no banco.
- **Multi-loja:** tudo tem `shop_id`; o site aponta pra loja pelo slug
  (`?loja=slug` ou env `SHOP_SLUG`). Dá pra rodar vários demonstrativos no
  mesmo banco e exportar só os dados de um cliente quando fechar.

## Passo a passo pra colocar no ar (grátis)

### 1. Neon (banco)

1. Crie conta em <https://neon.tech> e um projeto na região **São Paulo
   (`aws-sa-east-1`)** — ela existe no gratuito e a região **não dá pra
   trocar depois** de criar o projeto.
2. No projeto, abra **SQL Editor**, cole o conteúdo de
   [`db/schema.sql`](db/schema.sql) inteiro e rode. Ele cria as tabelas e o
   seed da loja demo. Pode rodar de novo sem apagar nada.
3. Em **Connect**, copie a connection string **pooled** (a que tem `-pooler`
   no host). Ela é **secreta** — quem tem ela tem o banco inteiro.

### 2. Netlify (site + API)

1. Suba este repositório no GitHub e conecte no Netlify
   (**Add new site → Import an existing project**), ou arraste a pasta no
   deploy manual. O `netlify.toml` já configura publish e functions.
2. Em **Site settings → Environment variables**, cadastre:
   - `DATABASE_URL` = connection string do Neon (passo 1.3)
   - `SETUP_TOKEN` = um texto longo e secreto inventado por você
   - `SHOP_SLUG` = `navalha-estilo` (opcional)
3. Faça o deploy. O site abre no domínio `*.netlify.app` que o Netlify der.

### 3. Criar o login do dono

1. Abra o painel em **`/admin`** (link discreto "Entrar" no site). Na primeira vez aparece o formulário
   "Criar login do dono".
2. Preencha nome, e-mail, senha (mín. 8 caracteres) e o mesmo `SETUP_TOKEN`
   que você cadastrou no Netlify.
3. Pronto: o cadastro fecha sozinho depois do primeiro dono. Se quiser,
   apague/rotacione o `SETUP_TOKEN` no Netlify depois disso.

### Rodar local (opcional)

```bash
npm install
cp .env.example .env   # preencha DATABASE_URL e SETUP_TOKEN
npx netlify dev        # sobe site + functions em localhost
npm test               # testes da lógica pura (sem banco)
```

## Limites do gratuito (conferido em dez/2026)

- **Neon Free:** 100 projetos, 1 GB de banco por projeto, sem cartão. O
  compute dorme após 5 min parado e **acorda sozinho** na próxima consulta
  (menos de 1s) — não pausa igual ao Supabase. Se estourar a cota mensal de
  compute/egress, suspende até o mês seguinte em vez de cobrar.
- **Netlify Free (contas novas, plano por créditos):** 300 créditos/mês
  compartilhados entre **todos** os sites da conta, com limite duro e sem
  cobrança surpresa. O gargalo não é visita (este site tem ~61 KB de
  HTML/CSS/JS, então mil visitas gastam poucos créditos de banda/requests):
  é **deploy de produção, que custa 15 créditos cada** — ou seja, no máximo
  ~20 por mês somando todos os demonstrativos, e se os créditos acabarem,
  todos os sites da conta pausam até o ciclo seguinte. **Deploy Preview e
  branch deploy custam 0**: teste tudo em preview/branch e só publique em
  produção quando estiver pronto, agrupando mudanças em vez de subir a cada
  ajuste. Com barbearia + lanchonete + portfólio, 1 deploy de produção por
  semana em cada um já consome ~240 dos 300 créditos.
- Pra um cliente real com movimento, o caminho é subir o plano do Neon/
  Netlify ou migrar o banco dele pra uma conta própria.

## Pagamento (preparado, desligado)

Hoje `shops.payment_enabled = false`: nada de pagamento aparece pro cliente.
A tabela `payments` e a rota `POST /api/payments/webhook` já existem como
estrutura. Pra ligar Pix (ex.: Mercado Pago) num cliente fechado:

1. Criar a conta do provedor **no nome do cliente** e gerar as credenciais dele.
2. Guardar as chaves **só em env do Netlify** (nunca no código/front).
3. Implementar na function: criar cobrança (sinal ou valor total) ao agendar,
   webhook validando a assinatura do provedor, gravar em `payments` e marcar
   o agendamento como confirmado/pago.
4. `UPDATE shops SET payment_enabled = true WHERE slug = '...';`

## Segurança — o que nunca fazer

- **Nunca** colar a `DATABASE_URL` no front, no GitHub ou em print. Ela só
  vive em env do Netlify (e no seu `.env` local, que o `.gitignore` cobre).
- Não compartilhar o `SETUP_TOKEN` depois de criar o dono.
- Preço do agendamento é gravado no ato (`price_cents`): mudar preço depois
  não altera faturamento antigo.
