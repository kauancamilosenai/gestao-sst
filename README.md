# Gestão SST

Sistema de gestão de empreiteiras, colaboradores, histórico de vínculos e documentos de SST. A interface do template foi mantida; a aplicação é servida pela API Node.js e persiste os registros no PostgreSQL.

## Funcionalidades

- Cadastro e desligamento de empreiteiras e colaboradores.
- Histórico de transferências entre empreiteiras.
- Documentos por colaborador, com validade padrão de dois anos e validade manual opcional.
- Indicadores do painel e contagem mensal de treinamentos.
- Registro básico de auditoria das operações feitas pela API.
- Login individual com sessão em cookie HttpOnly, SameSite Strict e expiração após 8 horas.
- Troca da própria senha; a alteração encerra as outras sessões da conta.
- Níveis de acesso Administrador, Gestor e Consulta, verificados também pela API. Administradores gerenciam contas e excluem registros; Gestores criam e atualizam cadastros; Consulta só visualiza dados.
- Criação e gerenciamento de contas somente por administradores; novas contas começam como Consulta.

## Requisitos locais

- Node.js 20 ou mais recente.
- Docker Desktop para subir PostgreSQL local, ou outra instância PostgreSQL.

## Executar localmente

Na raiz do projeto, copie `server/.env.example` para `server/.env` e personalize `ADMIN_NAME`, `ADMIN_EMAIL` e `ADMIN_PASSWORD` com uma senha forte de pelo menos 12 caracteres. Não compartilhe nem publique esse arquivo.

```powershell
docker compose up -d db
cd server
npm ci
npm run dev
```

Na primeira inicialização a API cria o esquema e a primeira conta configurada em `.env`. A interface autenticada abre em `http://localhost:3000`. O protótipo HTML original está preservado em `prototype/`.

Se você já tiver PostgreSQL, configure `DATABASE_URL` em `server/.env` e pule o Docker. Use `PGSSL=true` para uma conexão TLS com certificado válido e, quando necessário, informe o certificado raiz por `PGSSL_CA`.

## Publicar para a equipe

A configuração para o site já hospedado no Vercel usa Vercel Functions para servir a interface e a API, e Supabase para PostgreSQL em São Paulo. O banco começa vazio; registros locais não são enviados por este procedimento.

### 1. Criar o PostgreSQL no Supabase

1. Crie um projeto e escolha **South America (São Paulo)**.
2. Defina uma senha forte para o banco e guarde-a em um gerenciador de senhas.
3. Abra **Connect** e copie a conexão **Transaction pooler**, indicada para funções serverless como a API no Vercel.
4. Guarde a URL com segurança. Ela contém a senha do banco; nunca a coloque no GitHub.

### 2. Configurar o projeto Vercel

O repositório inclui o ponto de entrada Express do Vercel e publica as funções na região `gru1` (São Paulo). No projeto conectado ao GitHub:

1. Confirme que **Root Directory** está na raiz do repositório (`.`).
2. Em **Settings → Environment Variables**, adicione para o ambiente **Production**:
   - `DATABASE_URL`: URL do **Transaction pooler** copiada do Supabase, com a senha preenchida e caracteres especiais codificados.
   - `PGSSL`: `true`.
   - `ADMIN_NAME`: nome do primeiro usuário.
   - `ADMIN_EMAIL`: e-mail usado no primeiro login.
   - `ADMIN_PASSWORD`: senha forte com pelo menos 12 caracteres.
3. Salve e publique novamente a implantação de produção da branch `main`.

Não coloque esses valores no GitHub nem os envie por mensagem. O Vercel mantém os segredos nas configurações do projeto.

Na primeira chamada da API após o deploy, o servidor cria as tabelas e a conta inicial a partir das variáveis `ADMIN_*`. Entre no domínio do seu projeto Vercel com esse e-mail e senha; depois use **Adicionar usuário** para cadastrar a equipe e escolher o nível de acesso.

> O aplicativo não manda convites nem oferece recuperação de senha por e-mail. Entregue a senha inicial por canal privado; cada pessoa pode trocá-la depois do login. Somente administradores podem criar contas e alterar níveis de acesso.

### Dados e backup

O banco local existente permanece na máquina e não é enviado neste procedimento. A instância Supabase começa vazia, com apenas o esquema e a conta inicial. Configure e confira backups no painel do provedor antes de usar dados reais; mantenha os dados pessoais fora do repositório GitHub.

## Rotas da API

- `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me`, `POST /api/auth/users`, `PATCH /api/auth/password`
- `GET /api/health` (status do servidor e banco; sem autenticação)
- `GET/POST /api/contractors`, `PATCH /api/contractors/:id/status`
- `GET/POST /api/employees`, `PATCH /api/employees/:id/status`
- `POST /api/employees/:id/transfer`, `GET /api/employees/:id/history`
- `GET/POST /api/employees/:id/documents`, `PATCH /api/documents/:id/expiry`
- `GET /api/dashboard`, `GET /api/audit`

Datas da API usam `AAAA-MM-DD`. Ao criar documento, omitir `expiresOn` calcula dois anos depois da emissão; enviar `expiresOn` marca a validade como manual. Marque `isTraining: true` nos documentos emitidos por treinamento para incluí-los no painel mensal.

## Próximas melhorias

- Gestão/desativação de contas e recuperação de senha.
- Automatização dos e-mails de vencimento.
- Migração manual e deliberada dos registros locais, caso seja autorizada no futuro.

## Google Drive somente leitura

O Gestão SST pode consultar os itens do Google Drive, abrir pastas e visualizar arquivos que a conta conectada já consegue acessar. A integração usa somente a permissão OAuth `drive.readonly`: não cria, envia, renomeia, move nem exclui arquivos ou pastas no Drive. Os registros de documentos criados pelo formulário pertencem somente ao banco do Gestão SST.

Para configurar a conexão:

1. No Google Cloud, habilite a **Google Drive API**, configure a tela de consentimento OAuth e crie um cliente OAuth do tipo **Aplicativo da Web** com acesso autorizado para `http://localhost:3000/api/drive/callback` e para o endereço de produção terminado em `/api/drive/callback`.
2. Configure `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` e `GOOGLE_REDIRECT_URI` em `server/.env` local e nas variáveis protegidas do Vercel.
3. Gere `GOOGLE_TOKEN_ENCRYPTION_KEY` com `node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))"`, diferente em cada ambiente, e guarde-a com segurança. Ela criptografa o refresh token OAuth que fica no PostgreSQL.
4. Entre no sistema como Administrador, clique em **Conectar Drive** e autorize a conta. Em seguida, use a busca e navegação de pastas para consultar itens e abrir arquivos com as permissões dessa conta.

O estado OAuth é de uso único e expira em dez minutos. O refresh token é armazenado criptografado com AES-256-GCM; tokens Google não são enviados ao navegador. A integração atual lista itens e abre os links fornecidos pelo Drive; os links continuam sujeitos às permissões da conta conectada. Não há cópia de arquivos do Drive para o banco do Gestão SST.

### Avisos automáticos por Gmail

A conexão Gmail é independente da conexão Drive e individual por usuário. Cada pessoa conecta a própria conta em Configurações → Gmail e notificações; seus envios manuais e testes saem dessa conta. O envio automático usa a conta do administrador que ativou ou salvou por último o agendamento. Solicita `gmail.send` para envio e `openid`/`userinfo.email` para identificar a conta, sem leitura da caixa de entrada. Habilite a Gmail API no Google Cloud e adicione `http://localhost:3000/api/gmail/callback` e `https://SEU-DOMINIO/api/gmail/callback` como URIs de redirecionamento autorizados no cliente OAuth. Configure `GOOGLE_GMAIL_REDIRECT_URI` localmente e no Vercel com a URL correspondente ao ambiente.

O OAuth `gmail.send` é um escopo sensível e pode exigir verificação do app para uso amplo; enquanto o app estiver em teste, somente usuários de teste cadastrados no consentimento OAuth poderão autorizar. Configure `CRON_SECRET` nas variáveis do Vercel com um segredo aleatório forte e faça um novo deploy. O agendamento diário roda às 09:00 no horário de Brasília; na frequência semanal, envia às segundas-feiras. Em Configurações, informe destinatários, antecedência e frequência e marque **Ativar envio automático**. O padrão é desligado.

Cada resumo usa documentos internos mais recentes e a leitura atual das pastas de funcionários ativos/PJ no Drive, respeitando as regras de validade por empreiteira. Empreiteiras ignoradas, colaboradores desligados e documentos da pasta de ficha de registro não entram nos avisos de vencimento. Os destinatários adicionais são incluídos em cópia oculta. O agendamento registra cada período para evitar envios repetidos se a execução for chamada novamente.

