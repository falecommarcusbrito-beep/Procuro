# Procuro — Quem procura, acha.

Aplicativo web do **Procuro**, um marketplace reverso brasileiro: a pessoa posta o que procura comprar ou contratar (produto ou serviço) e quem tem o produto ou presta o serviço responde com o preço. A negociação e o pagamento acontecem **fora do aplicativo**, direto no WhatsApp. Não há pagamento dentro do app.

> **Slogan:** “Quem procura, acha.” — “Poste o que procura. Quem tem, responde.”

## O que o app faz

- **Publicar pedido:** tipo (produto/serviço), título, categoria, descrição, cidade/UF, orçamento opcional em R$, flag “Preciso logo”, nome e WhatsApp. A tela de publicação avisa que publicar significa concordar com os Termos e a Política de Privacidade e que nome e WhatsApp ficarão visíveis.
- **Respostas:** nome/loja, mensagem, preço opcional e WhatsApp. Não aceita resposta para pedido inexistente ou já encerrado.
- **Filtros:** tipo (Tudo/Produtos/Serviços), busca por texto, UF, categoria (depende do tipo), “Mostrar pedidos já atendidos” e ordenação (recentes, urgentes, menor/maior orçamento).
- **WhatsApp:** links `wa.me` com mensagem pré-preenchida nos pedidos e nas respostas.
- **Contas e login:** nome, WhatsApp, e-mail (obrigatório) e senha, com código de 6 números e sessão. Pedidos publicados logado ficam ligados à conta. Só o dono pode fechar, editar, renovar ou excluir o pedido (verificado no servidor). Pedidos antigos sem conta podem ser reivindicados por uma conta verificada com o mesmo WhatsApp.
- **Meus pedidos:** tela com os pedidos da conta, sino/contador de avisos e lista de avisos de novas respostas.
- **Denúncias:** botão em cada pedido e resposta; com **3 denúncias** o conteúdo é escondido automaticamente. Limite anti-spam de publicações por número de WhatsApp (5/hora, 20/dia).
- **Fotos:** até 3 por pedido e 1 por resposta, exibidas no cartão e no detalhe.
- **Avaliações:** o dono do pedido avalia quem respondeu de 1 a 5 estrelas; a reputação (média e quantidade) aparece nas respostas.
- **Editar/excluir resposta:** pelo autor ou pelo dono do pedido.
- **Compartilhar:** botão por pedido com link `#/pedido/nº`, que abre direto no pedido.
- **Expiração:** pedidos expiram automaticamente após **30 dias** e podem ser renovados pelo dono.
- **Páginas legais:** Política de Privacidade, Termos de Uso e Dicas de Segurança, ligadas no rodapé. A política explica que a conta guarda e-mail e senha (a senha só em forma embaralhada — hash) e para que o e-mail é usado.
- **Verificação:** código de 6 números válido por 30 minutos. Envio por **WhatsApp primeiro** (API oficial da Meta, com modelo de autenticação aprovado); **e-mail como reserva automática** se o WhatsApp falhar; se nenhum dos dois enviar, o código aparece na tela com aviso, para ninguém ficar travado.
- **Configuração do WhatsApp (administrador):** link no rodapé. O dono cola o token da Meta, o ID do número e o nome do modelo — guardados só no servidor, protegidos por uma senha de administrador criada no primeiro salvamento, nunca mostrados de volta na tela. Inclui botão de envio de teste e um guia curto de onde pegar cada dado na Meta.
- **Banco de dados vazio:** o app nasce sem nenhum pedido, resposta ou usuário. Não há dados de demonstração.

## Tecnologias

Node.js 22+ (usa o `node:sqlite` embutido — sem módulos nativos), Express, `bcryptjs`, `nodemailer`, `multer`. Frontend em HTML/CSS/JS puro, sem build. Banco SQLite em um único arquivo.

## Estrutura

```
procuro-deploy/
├── server.js            # backend: API, auth, verificação, WhatsApp, moderação
├── public/
│   ├── index.html       # página principal (SPA)
│   ├── app.js           # roteamento e telas
│   └── style.css        # estilos
├── uploads/             # fotos enviadas (criado em execução; não versionar)
├── package.json
├── Dockerfile
├── render.yaml          # blueprint do Render (plano gratuito — leia os limites abaixo)
├── .env.example         # variáveis de ambiente (sem segredos)
└── README.md
```

## Rodar localmente

Pré-requisitos: Node.js 22.5 ou mais recente.

```bash
cd procuro-deploy
npm install
cp .env.example .env   # opcional; sem SMTP o código aparece na tela com aviso
npm start
```

Abra http://localhost:3000.

- O banco `procuro.db` é criado automaticamente na primeira execução (por padrão, na pasta do projeto; ajuste com `DATA_DIR`).
- Para testar o cadastro sem configurar e-mail: crie a conta e o código de 6 números aparece na tela de confirmação com aviso — é o comportamento previsto quando nenhum envio está configurado.
- A tela **Configuração do WhatsApp** fica no rodapé do app. No primeiro salvamento, crie a senha do administrador (mínimo 6 caracteres).

## Variáveis de ambiente

| Variável | Obrigatória | Padrão | Para que serve |
|---|---|---|---|
| `PORT` | Não | `3000` | Porta do servidor (o Render define sozinho). |
| `HOST` | Não | `0.0.0.0` | Endereço de escuta do servidor. |
| `DATA_DIR` | Não | pasta do projeto | Pasta do banco SQLite e dos uploads. No Render com disco, use `/data`. |
| `DATABASE_PATH` | Não | `<DATA_DIR>/procuro.db` | Caminho completo do arquivo do banco. |
| `UPLOADS_DIR` | Não | `<DATA_DIR>/uploads` | Pasta das fotos enviadas. |
| `BASE_URL` | Não | — | URL pública do app (ex.: o endereço do Render). Usada nos links compartilhados. |
| `SMTP_HOST` | Não | — | Servidor SMTP para enviar o código por e-mail. Sem ele, o código vai na tela com aviso. |
| `SMTP_PORT` | Não | `587` | Porta do SMTP. |
| `SMTP_SECURE` | Não | `false` | `true` para SMTP com TLS implícito (porta 465). |
| `SMTP_USER` | Não | — | Usuário do SMTP (geralmente o próprio e-mail). |
| `SMTP_PASS` | Não | — | Senha ou senha de aplicativo do SMTP. |
| `SMTP_FROM` | Não | = `SMTP_USER` | Remetente exibido nos e-mails. |

O envio por **WhatsApp (Meta Cloud API) não usa variável de ambiente**: token, ID do número e nome do modelo são colados na tela “Configuração do WhatsApp” dentro do app.

## Publicar no Render (passo a passo)

### 1. Criar as contas

1. Crie uma conta no **GitHub** (https://github.com), se ainda não tiver, e suba esta pasta como um repositório (ex.: `procuro`).
   ```bash
   git init && git add . && git commit -m "Procuro"
   git remote add origin https://github.com/SEU-USUARIO/procuro.git
   git push -u origin main
   ```
   Não envie o arquivo `.env` (ele está no `.gitignore`) nem o `procuro.db`.
2. Crie uma conta no **Render** (https://render.com) — pode entrar com a conta do GitHub.

### 2. Criar o serviço web

1. No painel do Render: **New → Web Service**.
2. Escolha **Build and deploy from a Git repository** e selecione o repositório `procuro`.
3. O Render detecta o `render.yaml` (Blueprint) e sugere as configurações. Confira:
   - **Name:** `procuro`
   - **Runtime:** Docker
   - **Plan:** Free
   - **Dockerfile Path:** `./Dockerfile`
4. Em **Environment Variables**, configure (ou deixe para depois):
   - `BASE_URL` = o endereço que o Render vai gerar (ex.: `https://procuro.onrender.com`) — você pode preencher depois que o serviço existir.
   - SMTP (`SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`) — veja a observação sobre e-mail no plano gratuito abaixo.
5. Clique em **Create Web Service**. O primeiro deploy leva alguns minutos. O endereço gratuito aparece no topo da página do serviço.

### 3. Conferir

Abra o endereço do Render e teste: página inicial, criar conta (o código aparece na tela com aviso se não houver SMTP), publicar um pedido e responder.

### 4. Domínio próprio (a definir depois)

O endereço gratuito do Render (ex.: `https://procuro.onrender.com`) funciona como endereço inicial — **não é preciso comprar nada para começar**. Quando o domínio próprio for definido:

1. Registre o domínio no provedor de sua preferência (o domínio ainda será escolhido — nenhum foi comprado até aqui).
2. No Render, abra o serviço → **Settings → Custom Domains → Add Custom Domain** e digite o domínio.
3. O Render mostra os registros de DNS para criar no provedor do domínio (geralmente um registro `CNAME` apontando para o endereço do Render). Crie os registros e aguarde a propagação.
4. Depois que o domínio estiver ativo no Render, ajuste a variável `BASE_URL` para o domínio próprio.

## ⚠️ Limites do plano gratuito do Render — leia antes de publicar

O plano gratuito **não persiste o banco de dados**:

- **Sem disco persistente:** o validador do Render rejeita disco no plano gratuito, e o sistema de arquivos é efêmero. O arquivo do SQLite (`procuro.db`) e as fotos enviadas **são apagados a cada reinício, redeploy ou hibernação** do serviço. O serviço gratuito também **hiberna após ~15 minutos sem uso** (a primeira visita depois disso demora ~30 s para acordar).
- **Postgres gratuito do Render expira:** o banco Postgres gratuito do Render dura 30 dias e depois é apagado, então não serve como solução permanente gratuita.
- **E-mail SMTP bloqueado no plano gratuito:** o Render bloqueia saída nas portas 25, 465 e 587 no plano gratuito. Ou seja, mesmo com SMTP configurado, **o e-mail do código de verificação não sai** — o app cai no comportamento de emergência e mostra o código na tela com aviso. Para enviar e-mail de verdade no plano gratuito, use um provedor por HTTPS (ex.: API da Resend ou do SendGrid) — isso exige uma pequena mudança no código (trocar o transporte do `nodemailer` pela API) — ou suba para um plano pago.

**Conclusão:** o plano gratuito serve para testar e divulgar, mas **não é adequado para o app em produção** com contas e pedidos reais, porque os dados somem.

### Alternativa A (recomendada para produção): plano Starter pago (~US$ 7/mês)

1. No `render.yaml`, troque `plan: free` por `plan: starter`.
2. Descomente o bloco `disk:` (disco de 1 GB em `/data`) e a variável `DATA_DIR=/data`.
3. Faça o deploy novamente. O SQLite e as fotos passam a persistir, o serviço não hiberna e as portas SMTP são liberadas.

### Alternativa B (gratuita, com mudança no código): Turso (SQLite na nuvem)

O [Turso](https://turso.tech) oferece banco SQLite hospedado com plano gratuito sem expiração, compatível com o SQL já usado:

1. Crie uma conta no Turso e um banco; anote `TURSO_DATABASE_URL` e `TURSO_AUTH_TOKEN`.
2. **Mudança necessária no código:** trocar o `node:sqlite` (`DatabaseSync`) pelo cliente `@libsql/client` (`@libsql/client` fala com o Turso e com arquivo local). O SQL das tabelas é o mesmo; só muda a camada de conexão e as chamadas `prepare/run/all/get` para a API do libSQL. As variáveis de ambiente passam a ser `TURSO_DATABASE_URL` e `TURSO_AUTH_TOKEN`, e o `render.yaml` não precisa de disco.
3. **Fotos continuam efêmeras** no plano gratuito do Render — para persistir fotos, use um armazenamento de objetos (ex.: Cloudflare R2, gratuito até 10 GB/mês) e troque o `multer` (disco local) por upload para o R2. Sem isso, as fotos somem a cada reinício, mesmo com o banco no Turso.

### Alternativa C (gratuita, com mudança no código): Postgres externo

Use um Postgres gratuito sem expiração (ex.: [Neon](https://neon.tech), plano gratuito). **Mudança necessária:** trocar `node:sqlite` pelo cliente `pg`, adaptar a criação das tabelas (tipos `SERIAL`, `BOOLEAN`, `TIMESTAMP`) e as consultas com parâmetros (`$1` em vez de `?`). É uma migração maior que a do Turso. As fotos têm o mesmo problema da alternativa B.

## Configurar o envio por WhatsApp (Meta Cloud API)

1. No **Meta Business Suite** (business.facebook.com), crie o portfólio da empresa e a conta do WhatsApp Business.
2. Cadastre um número de telefone **dedicado ao app** (um número já ativo no WhatsApp pessoal não pode ser migrado direto para a API) e anote o **ID do número** (Phone Number ID).
3. Crie um modelo de mensagem da categoria **Authentication** com o código, ex.: “Seu código do Procuro é {{1}}.”, e aguarde a aprovação da Meta. Anote o **nome do modelo**.
4. Em **Configurações do negócio → Usuários → Usuários do sistema**, crie um usuário do sistema com a permissão `whatsapp_business_messaging` e gere o **token** permanente.
5. No app, abra o link **Configuração do WhatsApp** no rodapé, cole token, ID do número e nome do modelo, crie a senha do administrador e salve. Use o botão **Enviar código de teste** para confirmar que a mensagem chega.

Ordem de envio do código: **WhatsApp primeiro** → **e-mail como reserva** → **código na tela com aviso** se nenhum dos dois enviar.

## Segurança

- Senhas de conta e a senha do administrador do WhatsApp são guardadas apenas como hash (`bcrypt`) — nunca em texto claro e nunca devolvidas pela API.
- Token da Meta e ID do número ficam só no servidor (tabela `whatsapp_config`) e a API só devolve “tem/não tem”, nunca os valores.
- Só o dono do pedido (conta logada) pode editar, renovar, encerrar ou excluir — a verificação é feita no servidor.
- Não há pagamento dentro do app, e o nome de nenhum outro marketplace aparece no aplicativo.
