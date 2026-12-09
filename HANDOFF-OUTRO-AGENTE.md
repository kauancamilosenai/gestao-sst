# Transferência de contexto — Gestão SST / Google Drive

Este documento resume o que foi conversado e implementado para que outro agente de IA possa continuar o trabalho sem reiniciar o levantamento.

## Projeto

- Repositório local: C:\Users\kauan\Documents\GitHub\App EDS
- Aplicação: Gestão SST, publicada no Vercel.
- Stack detectada: Node.js 24 (package.json), Express, PostgreSQL (pg), frontend JavaScript sem framework.
- Integração Drive: server/src/google-drive.js; interface principal: public/app.js; esquema/migrações: server/db/schema.sql.
- Antes de editar, confira git status e preserve mudanças locais existentes. O fluxo habitual de publicação é commit/push pelo GitHub Desktop; o Vercel faz deploy do repositório.

## Objetivo e regras de produto

1. O Gestão SST pode consultar/visualizar arquivos e pastas do Google Drive.
2. O Gestão SST não pode criar, editar, mover, renomear ou apagar itens no Drive. A autorização OAuth usa o escopo somente leitura https://www.googleapis.com/auth/drive.readonly.
3. Itens criados diretamente no Gestão SST são registros internos do sistema. Sua edição não deve alterar o Drive.
4. O Drive conectado é uma única conta OAuth compartilhada pela integração. É importante que o administrador conecte a conta que recebeu acesso às pastas da empresa ou que o proprietário compartilhe com ela as pastas adequadas.
5. A configuração das pastas de funcionários e das obras é exclusiva do administrador. Os demais cargos só consultam as pastas que o administrador selecionou.
6. Funcionários ativos e desligados têm pastas configuradas separadamente por obra. A verificação geral na lista de empreiteiras deve considerar somente funcionários ativos; pastas de desligados são ignoradas nesse resumo.

## Organização conhecida do Google Drive

O caminho usado para descobrir as empreiteiras é:

Compartilhados comigo → *ASSESSORIA EDS → **EMPRESAS DE ASSESSORIA → EMPREITEIRA

- Dentro de EMPREITEIRA, cada pasta representa uma empreiteira.
- *ENCERRADAS - ASSESSORIA contém as empreiteiras encerradas. As demais pastas são empreiteiras ativas.
- Algumas empreiteiras têm uma obra e outras têm várias (até quatro no sistema).
- Para cada obra, o administrador pode configurar pasta da obra, funcionários ativos e funcionários desligados. A escolha dos dois últimos caminhos é salva para a equipe.

## Funcionalidades discutidas e desenvolvidas

### Conexão OAuth

- OAuth de aplicação Web do Google, com callback /api/drive/callback.
- No ambiente usado: https://gestao-sst-one.vercel.app/api/drive/callback.
- As variáveis esperadas no Vercel são GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REDIRECT_URI e GOOGLE_TOKEN_ENCRYPTION_KEY.
- GOOGLE_TOKEN_ENCRYPTION_KEY deve ser uma chave AES-256 com 32 bytes codificados em Base64. O token de atualização é criptografado no PostgreSQL com AES-256-GCM.
- Segredos não devem ser enviados no chat, colocados em arquivos versionados ou expostos no frontend. O .env local é ignorado pelo Git; os valores de produção ficam nas Environment Variables do Vercel.
- Alterar variáveis de ambiente no Vercel requer novo deploy. A URL de callback cadastrada no Google Cloud precisa coincidir exatamente com GOOGLE_REDIRECT_URI.
- A conta foi conectada com sucesso no histórico da conversa. A API key pública do Google não substitui OAuth para ler arquivos privados.

### Consulta e seleção de pastas

- A navegação da integração lista Meu Drive e Compartilhados comigo; as ações de conexão/navegação geral ficam disponíveis ao administrador.
- Empreiteiras do Drive são combinadas com registros internos na página Empreiteiras. Nomes normalizados são usados para ligar um registro interno a uma pasta encontrada no Drive. Pastas sem cadastro interno aparecem como empreiteiras sincronizadas somente para consulta.
- O administrador tem o botão Configurar Empreiteira, que abre uma tela dedicada.
- A configuração permite 1–4 obras, selecionar a pasta de cada obra e selecionar, dentro dela, as pastas de funcionários ativos e desligados.
- A configuração é salva no banco e compartilhada com a equipe. O Drive permanece intacto.
- Cargos inferiores não veem a tela seletora/configuradora nem a navegação geral. Eles só navegam dentro das pastas explicitamente liberadas.
- No backend, assertFolderReadableForUser confere que allowedRootId é uma pasta de funcionários selecionada em uma obra e que a pasta pedida é descendente dela.

### Ficha do colaborador do Drive

- Na lista de uma pasta de funcionários ativos/desligados, cada subpasta de pessoa abre uma ficha individual (“Acesso completo”), inspirada na ficha de colaboradores manuais.
- A ficha mostra nome, empreiteira, obra, estado ativo/desligado e pastas/arquivos. Os arquivos são visualizados por link quando disponível; as ações são somente leitura.
- Na raiz da ficha, as linhas de cada pasta/tipo de documento mostram a data mais recente encontrada nos arquivos dentro da pasta e se está válida, inválida, sem data, em revisão ou com análise parcial. O resumo superior usa esses status.
- Regra de escopo: só validar pastas de tipo de documento cujo nome começa com um dígito de 0 a 9. Pastas com qualquer outro primeiro caractere recebem “Ignorado” e seus documentos não participam da validade, nem no resumo da empreiteira.
- Regra especial da pasta número 1: quando o nome começa com o token `1` exato seguido de separador (ponto, espaço, hífen, sublinhado, parêntese ou ordinal), por exemplo `1. FICHA REGISTRO`, não conferir data. É válida se tiver qualquer arquivo em sua árvore e inválida se estiver vazia. Pastas `10`, `10000` etc. continuam na regra normal por data.
- Em nomes de arquivos, o sistema tenta reconhecer datas como 17.06.2024, 17/06/2024, 17-06-2024 e 2024-06-17. Também reconhece anos com dois dígitos (17 06 24, interpretados como 2024).
- A data identificada é tratada como data de emissão; a validade é calculada em dois anos. Após a data limite, o documento é classificado como inválido.
- A validade considera somente o arquivo com a data de emissão mais recente para cada tipo de documento inferido do nome. Versões anteriores do mesmo tipo aparecem como históricas na ficha e não afetam o resumo.
- Nome sem data reconhecível fica como “Sem data”/“Revisar”, sem presunção de validade. Se todos os arquivos de um tipo não tiverem data, esse tipo fica para revisão.

### Validade na lista de empreiteiras

- Na tabela Empreiteiras existe uma coluna “VALIDADE · FUNCIONÁRIOS ATIVOS”.
- O backend consulta as pastas de funcionários ativos selecionadas em cada obra, percorre subpastas recursivamente e agrega apenas o arquivo com a data mais recente por tipo de documento inferido do nome. Ele ignora deliberadamente as pastas de funcionários desligados e versões anteriores.
- A coluna mostra estados como “Tudo válido”, “Inválido”, “Revisar”, “Verificação parcial”, “Sem documentos”, “Não configurado”, “Verificando…” e falha de verificação, com contagens complementares.
- Se faltar configuração de pasta ativa para alguma obra, não se deve dizer “Tudo válido”: o resultado é parcial.
- A página pode analisar todas as empreiteiras. O navegador mantém até duas empreiteiras em processamento simultâneo; a varredura do servidor percorre até seis pastas simultaneamente. O botão global Atualizar dados recomeça a verificação.
- A resposta usa Cache-Control: no-store; os resultados de validade não são persistidos no banco. O status é calculado a cada varredura e pode levar tempo se a árvore for grande.

## Rotas relevantes

No arquivo server/src/google-drive.js:

- GET /api/drive/status — configuração/conexão.
- GET /api/drive/connect — inicia OAuth (somente admin).
- GET /api/drive/callback — callback OAuth.
- DELETE /api/drive/connection — desconecta a conta (somente admin).
- GET /api/drive/files — lista conteúdo de uma pasta; cargos inferiores precisam de allowedRootId válido.
- GET /api/drive/contractors — descobre empreiteiras no caminho compartilhado.
- GET /api/drive/contractor-folders e PUT /api/drive/contractor-folders — lê/salva quantidade de obras e seleção das pastas; gravação somente admin.
- GET /api/drive/employee-folder-statuses — agrega validade das pastas de pessoa dentro da pasta de funcionários aberta.
- GET /api/drive/folder-validity — recebe uma lista de IDs de pastas de tipos de documentos, percorre arquivos/subpastas e devolve a data mais recente e a validade para cada uma; aplica a mesma autorização de descendente da pasta liberada.
- GET /api/drive/contractor-validity — agrega validade das pastas de funcionários ativos configuradas para as obras de uma empreiteira.
- GET /api/drive/files/:id e GET /api/drive/search — consultas diretas/busca geral com restrição administrativa.

## Banco de dados

No server/db/schema.sql:

- google_drive_connection guarda o refresh token criptografado, conta conectada e administrador que conectou.
- google_drive_contractor_folders guarda configurações por ID de pasta da empreiteira.
- work_count aceita 1–4.
- work_folders é JSONB; cada entrada usa estrutura semelhante a:

    {
      "index": 1,
      "folderId": "id-da-pasta-da-obra",
      "folderName": "Nome da obra",
      "activeFolderId": "id-funcionarios-ativos",
      "activeFolderName": "FUNCIONÁRIOS",
      "inactiveFolderId": "id-funcionarios-desligados",
      "inactiveFolderName": "FUNCIONÁRIOS DESLIGADOS"
    }

- O schema inclui migração de valores antigos para a estrutura por obra. Verifique as migrações antes de mexer nas colunas legadas.

## Histórico de problemas operacionais

- Callback acessado diretamente sem os parâmetros code e state retornava “Parâmetros OAuth inválidos”; isso é esperado se não vier do fluxo de autorização iniciado pelo sistema.
- Houve redirect_uri_mismatch; o URI autorizado no Google Cloud e GOOGLE_REDIRECT_URI precisavam coincidir. “Origens JavaScript autorizadas” é só a origem, sem /api/drive/callback.
- O app OAuth em modo de teste bloqueia contas que não estejam cadastradas como testadoras.
- A Vercel mostrou aviso de Node 26 nas configurações versus engines node 24.x; o package.json faz Node 24 prevalecer.
- A Vercel Hobby apresentou limite de 12 Serverless Functions em um build anterior. Se um deploy falhar, confira esse limite, configuração Root Directory e logs do build antes de mexer no código.
- Usuário relatou itens do Drive que não apareciam, e informou que as hipóteses iniciais (mais de 100 itens, subpastas e Shared Drive) não se aplicavam ao caso. A causa concreta não foi identificada; peça um exemplo de pasta e nome de arquivo e compare a pasta exata e a conta OAuth conectada.

## Limitações e verificações antes de alterar

- A listagem comum de pasta usa listDriveFiles com pageSize=100 e a rota de navegação retorna uma página por vez. A função recursiva de validade usa listAllDriveFiles e pagina internamente. Se voltar a haver itens ausentes na navegação, implemente paginação também no endpoint/cliente de listagem.
- As chamadas files.list atuais não passam explicitamente supportsAllDrives/includeItemsFromAllDrives. Se confirmar que os itens estão em um Shared Drive, investigue esses parâmetros e permissões.
- A verificação recursiva tem limites defensivos de profundidade/quantidade e pode retornar “Verificação parcial”. Não transforme resultado parcial em sucesso.
- Pastas de documentos sem nome começando por dígito devem permanecer excluídas das verificações; não basta ocultar o estado no frontend, o backend também aplica o filtro.
- O parse de data depende do padrão do nome do arquivo. Confirme nomes reais antes de ampliar regex para evitar interpretar números de matrícula, versão ou CNPJ como datas.
- A comparação é feita com a data atual informada pelo frontend. O backend deve continuar validando formatos de data e limitando a árvore para evitar consulta ilimitada.
- OAuth está limitado a leitura; não introduza escopos de escrita ou upload/delete sem mudança explícita do requisito do usuário.

## Estado conhecido dos arquivos e checagens

- Arquivos principais recentes: public/app.js, server/src/google-drive.js, server/db/schema.sql.
- Nas últimas alterações foram executados node --check public/app.js, node --check server/src/google-drive.js e git diff --check; passaram. Não foram executados testes automatizados.
- Antes de prometer que a nova funcionalidade já está no site, confira o commit, o deploy atual do Vercel e teste com uma empreiteira/pasta real. A varredura geral pode demorar em árvores grandes.

## Instrução ao próximo agente

Comece conferindo o repositório e as alterações pendentes. Preserve o requisito de Drive somente leitura e o controle de acesso por pasta selecionada. Se o próximo pedido envolver a varredura geral, mantenha a regra confirmada pelo usuário: analisar somente funcionários ativos.
