# TECLAR — back-end

API do TECLAR em NestJS + Prisma, sobre o MySQL local (`teclardb_v10`).
O que cada rota recebe e devolve está no `CONTRATO-API.md`, na raiz do
repositório.

**Rotas prontas: todas as do contrato.** As quatro de `/auth`; as dez do
Solo (campanha, lições, sessões com XP, histórico, indicadores e
estatísticas); as de turmas (listar, criar, detalhe, PATCH, código novo e
as três de atribuições); as cinco de alunos da turma; as cinco da
biblioteca de exercícios (o `DELETE /exercicios/:id` arquiva, não apaga) e as
duas dos exercícios do sistema (`GET /exercicios/sistema` e
`POST /exercicios/sistema/:id/copiar`);
as duas de sessões; as quatro de relatórios; as seis do próprio aluno
(histórico, resumo, salas, sala, meu desempenho e o ranking); as oito de
Configurações > Conta (`PATCH /conta`, `POST /conta/senha` e
PUT/GET/DELETE de `/conta/foto` e `/aluno/foto`, em
`src/autenticacao/perfil.controller.ts`), mais `GET /turmas/:id/alunos/:alunoId/foto`
(o professor lê a foto dos alunos dele); e as seis de
administração (categorias e parâmetros). Testes de fumaça, com o back no
ar e o seed aplicado: `npm run test:auth`, `test:solo`, `test:turmas`,
`test:atribuicoes`, `test:alunos`, `test:exercicios`, `test:sessoes`,
`test:relatorios`, `test:aluno`, `test:ranking` e `test:administracao`.
`npm run test:seed` roda o seed duas vezes e confere que só a demonstração
volta ao começo.

### Contas de teste (`npm run limpar-testes`)

O seed não apaga as contas do cadastro, e os testes criam contas pelo
cadastro. `npm run limpar-testes` apaga só as contas de e-mail
`teste-…@teclar.dev` ou `solo-…@teclar.dev` e tudo o que é delas (turmas,
alunos, exercícios, sessões, campanhas). A demonstração e as lições do Solo
ficam. Antes de apagar, mostra o banco-alvo e quantas contas vão sair, e só
segue confirmado:

- `--local`: só com o banco nesta máquina (localhost, 127.0.0.1, ::1);
- `--confirmar=<host>/<banco>`: qualquer banco, escrito igual ao que o
  script mostra;
- sem nada, num terminal: pergunta o `<host>/<banco>`.

As 12 suítes e o `js/nucleo/api.back.check.mjs` rodam o
`limpar-testes -- --local` sozinhos no fim (passando ou falhando), pelo
`test/limpar-no-fim.mjs`.

**Regra:** suíte ou `api.back.check` rodados contra a produção (o TiDB)
deixam as contas lá — o `--local` recusa banco remoto. Logo depois, rode no
TiDB, com o `DATABASE_URL` dele só no ambiente:

```
npm run limpar-testes -- --confirmar=<host-do-tidb>/teclardb_v10
```

## Swagger

Com o back no ar: **http://localhost:3000/api/docs**
(o JSON do OpenAPI fica em http://localhost:3000/api/docs-json).

Para testar uma rota com cadeado: faça o `POST /api/auth/login` pelo
próprio Swagger, copie o `token` da resposta e cole em **Authorize**.

O Swagger não é montado a partir do código do back: ele mostra o
`back/openapi.json`, que o `gerar-contrato.mjs` (na raiz) gera do mesmo
`js/nucleo/api.ts` que gera o `CONTRATO-API.md`. Por isso documenta as 50
rotas do contrato a partir do contrato, e não do código. Mudou o
contrato, ou implementou uma rota? Na raiz do repositório:

```bash
npm run contrato
```

Ao implementar uma rota, ponha a chamada dela (ex.: `'conta.rp'`) na lista
`ROTAS_IMPLEMENTADAS` do `gerar-contrato.mjs` e rode o comando acima: o
"(ainda não implementada)" sai do resumo dela.

O contrato tem 55 chamadas, e o Swagger mostra 51 rotas: o
`PATCH /turmas/:id` serve a quatro chamadas (renomear, trocar a capa,
arquivar, desarquivar) e o `GET /turmas` a duas (com e sem
`?ativa=false`). Cada uma dessas aparece uma vez, com as variantes
dentro.

## Primeira vez

Precisa de Node 20+ e do MySQL rodando com o banco `teclardb_v10` já
criado pelo `DB_Teclar_v10.sql` (na raiz do repositório).

- **Instalação do zero** (o caminho normal): `DB_Teclar_v10.sql` e depois
  os passos abaixo. Já traz tudo, inclusive `licoes_por_nivel`,
  `TentativaID` e os CHECKs das medidas.
- **`teclardb_v10` já criado antes desses complementos:** rode uma vez o
  `ALTER_v10_complementos.sql` (o próprio arquivo diz como conferir os
  dados antes dos CHECKs) e depois o passo 2.
- **`teclardb_v10` já criado antes da senha provisória do aluno:** rode
  uma vez o `ALTER_v10_senha_provisoria.sql` e depois o passo 2.
- **`teclardb_v10` já criado antes da foto de perfil:** rode uma vez o
  `ALTER_v10_foto.sql` (as colunas `Foto` de `users` e `alunosturmas`).
- **`teclardb_v10` já criado antes das repetições por atividade:** rode uma
  vez o `ALTER_v10_repeticoes.sql` (a coluna `Repeticoes` de `atribuicoesprof`).
- **`teclardb_v10` já criado antes do post da atividade:** rode uma vez o
  `ALTER_v10_posts.sql` (as tabelas `atribuicoesposts`, `atribuicoeslinks` e
  `atribuicoesanexos`), depois do de repetições.
- **`teclardb_v10` já criado antes do código de acesso do aluno:** rode uma
  vez o `ALTER_v10_codigo_de_acesso.sql` (em `alunosturmas`: `TokenHash`,
  `PrimeiroAcesso`, `ProfessorID`, `Data_Cadastro` vira `DataMatricula`, e o
  mesmo aluno pode estar em mais de uma turma), depois dos outros.
- **Banco v9 (`teclardb`):** não há migração. Ele só tinha dados de
  teste/demonstração; o deploy deve ser **recriado do zero** com
  `DB_Teclar_v10.sql` + `npm run seed`.

```bash
cd back
npm install

# 1. Crie o .env a partir do modelo. Troque SENHA pela senha do root do
#    MySQL e JWT_SEGREDO por um texto aleatório (o .env.example diz como gerar).
cp .env.example .env

# 2. Gere o schema do Prisma A PARTIR DO BANCO e, dele, o client.
npx prisma db pull
npx prisma generate

# 3. Ponha dados de teste no banco.
npm run seed
```

O passo 2 é obrigatório: sem o client gerado (`src/generated/prisma`, fora
do git) o back nem compila.

## Subir

```bash
npm run start:dev
```

Sobe em `http://localhost:3000/api`, e reinicia sozinho a cada arquivo
salvo. Na subida o back faz uma consulta de teste no banco: se aparecer
`Conectado ao banco.` no log, está tudo certo. Se aparecer
`Não consegui conectar ao MySQL`, confira a senha no `.env` e se o serviço
do MySQL está ligado.

O prefixo `/api` e a porta 3000 são os que o front espera
(`CONFIG.BASE_URL` em `js/config.ts`). O CORS libera só o Live Server:
`http://127.0.0.1:5500` e `http://localhost:5500`.

## Dados de teste (`npm run seed`)

**Não destrutivo**: apaga e recria só a demonstração, isto é, as três
contas do seed (pelos ids `u-1` a `u-3` ou pelos e-mails `leo@`, `prof@` e
`ana@teclar.dev`) e tudo o que pende delas: campanhas e sessões Solo,
exercícios, turmas (as do seed e qualquer outra criada nessas contas, como as
dos testes), vínculos, alunos, matrículas, atribuições e sessões. Contas
criadas pelo cadastro, e tudo ligado a elas, **não são tocadas**: dá para
rodar no banco da apresentação sem perder as contas de verdade. As 76 lições
do Solo são atualizadas no lugar (upsert), nunca apagadas, porque as sessões
Solo de qualquer conta apontam para elas. Rodar duas vezes dá a mesma demo
(`npm run test:seed` confere isso, e que uma conta do cadastro com turma,
aluno e sessões sai intacta). Categorias e Configuracoes não
são tocadas (quem as semeia é o `.sql`). Os dados são os do mock do front,
com os mesmos ids e nomes, e as 76 lições do Solo vêm do mesmo arquivo que
o mock lê (`js/nucleo/licoes.ts`).

Contas (login por e-mail):

| E-mail | Senha | Para quê |
| --- | --- | --- |
| `prof@teclar.dev` | `senha123` | Professor: dono da turma-1, da turma-2 e de 11 exercícios |
| `leo@teclar.dev` | `senha123` | Solo: tem a campanha `camp-1` (nível 1, 0 XP) |
| `ana@teclar.dev` | `senha123` | Sem campanha e sem turma (os estados vazios); a **única administradora** (`Users.Administrador`): só ela usa as rotas de escrita de categorias e parâmetros |

Alunos (login "Sou aluno": só o **código de acesso** da matrícula). O aluno
é **por matrícula** (banco v10, tabela `alunosturmas`): cada matrícula tem o
seu código, e o código diz quem entra e em qual turma. O mesmo nome em duas
turmas são duas matrículas, cada uma com o seu código e o seu histórico.
O código não diferencia maiúscula e ignora espaço e hífen ("tecana24" entra).

Os códigos são **sorteados a cada `npm run seed`**, como na importação, e o
seed imprime a lista no fim (turma — aluno — código). Perdeu a lista: o
professor emite outro na aba Alunos (ou rode o seed de novo).

| Aluno | Situação |
| --- | --- |
| Ana Pires (Reforço de digitação, turma-2) | O aluno de teste (3 sessões, nos 3 dias até ontem: 3 dias seguidos e a estrela "Mandou bem!") |
| Ana Pires (9º Ano A — Manhã, turma-1) | **Outra** Ana, outro histórico (2 sessões) |
| Ana Pires (Oficina de digitação, turma-5, de leo) | A terceira Ana |
| Davi Moreira (turma-1) | **Aguardando primeiro acesso** até entrar |

Os outros: turma-1 Caio e Marina; turma-2 Helena, Bruno, Carla, Diego,
Elisa, Fábio e Gabriela; turma-4 Igor e Júlia. A turma-8 (`P4WN8R`) está arquivada e não tem alunos.
Para ver o 403 de turma arquivada:
`UPDATE ClassesProf SET Ativa = FALSE WHERE Codigo = 'D6YG2S';` e rode o
seed de novo para voltar.

Os códigos, nomes e senhas são os do mock (`js/nucleo/mocks.ts`). As
sessões são as 9 do mock até a ses-10, mais as dos colegas da Ana na
turma-2 (Bruno a Gabriela), espalhadas pelos últimos 14 dias: o ranking da
turma-2 sai com os mesmos pontos do mock (146, 134, 132, 122, 118, 86), com
a Ana em 7º e a Helena, que nunca treinou, em 8º com "—" no relatório. Os
dias seguidos contam a partir do dia em que o seed roda: rode o seed no dia
da demonstração (no dia seguinte ainda vale; depois a sequência vira 0).
Todas as sessões do seed respeitam a liberação em ordem, e os testes sujam os
dados de demonstração: rode o seed de novo antes de mostrar a tela.

## Login e token

`POST /api/auth/login` devolve um token JWT, assinado com o `JWT_SEGREDO`
do `.env` e válido por 8 horas. Todas as outras rotas, menos cadastro e
logout, exigem o cabeçalho `Authorization: Bearer <token>`. Quem confere é
o `GuardaDoToken` (`src/autenticacao/guarda-do-token.ts`), posto em cada
controller.

As senhas são guardadas com bcrypt (biblioteca `bcryptjs`: o mesmo
algoritmo do `bcrypt`, escrito em JavaScript puro, sem compilar nada na
instalação).

## O banco manda, o Prisma segue

O `DB_Teclar_v10.sql` é a fonte da verdade do banco. Os models do
`prisma/schema.prisma` **não são escritos à mão**: saem do `db pull`.
Mudou o banco? Muda o `.sql`, roda no MySQL e repete:

```bash
npx prisma db pull
npx prisma generate
```

Por isso este projeto não usa `prisma migrate`: o que muda num banco
v10 já criado fica em `ALTER_v10_complementos.sql`.

**O nome do banco é `teclardb_v10`, em minúsculas — na URL também.** No
Windows o MySQL guarda nomes de banco e de tabela em minúsculas
(`lower_case_table_names = 1`), e o Prisma compara o banco de cada chave
estrangeira com o nome da `DATABASE_URL` diferenciando caixa. Com
`teclarDB` na URL, o `db pull` achava que as FKs eram de "outro banco"
e trazia o schema sem nenhuma relação. Em minúsculas, vêm todas, e as
rotas podem usar `include` (ex.: o aluno junto com a turma dele).
Os models também vêm em minúsculas (`users`, `alunos`...) pelo mesmo motivo.

Se um dia o `db pull` voltar sem `@relation` no schema, confira a caixa do
nome do banco no `.env` antes de qualquer outra coisa.

Para olhar as tabelas e os dados pelo Prisma, no navegador:

```bash
npx prisma studio
```

## Decisões de implementação

### Limites de tentativas (e o IP de quem pede)

Três limites, todos por IP e na **memória do processo**:

- senhas erradas no login: 5 no minuto por IP + quem tenta entrar, e a 6ª
  dá 429 (`src/autenticacao/tentativas-de-login.ts`);
- códigos de acesso errados (`POST /auth/aluno`): 20 no minuto por IP, e o
  resto do minuto dá 429 com "Muitos códigos errados seguidos..." (20, e não
  5: a turma inteira sai pelo mesmo IP da escola);
- o geral do `@nestjs/throttler`: 1000 pedidos no minuto por IP
  (`src/limite-de-tentativas.ts`).

**Em memória:** no Render free há uma instância só, então a contagem é uma
só e funciona; mas todo reinício do back (deploy, ou o Render dormir e
acordar) zera os contadores. Com mais de uma instância, cada uma contaria
sozinha: aí o contador precisa ir para o banco ou para um Redis.

**O IP:** no Render o pedido passa por três proxies (a borda da Cloudflare,
o balanceador interno do Render e um proxy local na instância), medidos em
produção. Por isso `app.set('trust proxy', 3)` no `main.ts`: req.ip é o 3º
endereço do X-Forwarded-For a partir da direita, o do cliente, e um
X-Forwarded-For falso que ele mande fica à esquerda e não conta. Com
`trust proxy 1` (até 24/11/2026), req.ip era o balanceador, que muda a cada
pedido, e nenhum limite acumulava em produção. Nunca `true` (valeria o
primeiro da lista, que o cliente escreve). Mudou a hospedagem ou o Render
mudou a frente: medir de novo antes de confiar nos limites. Localmente não
há proxy; os testes que precisam de outro IP mandam um X-Forwarded-For.

### Exercícios do sistema (a Biblioteca do professor)

As lições do Solo (ExerciciosSolo) aparecem na Biblioteca como "Exercícios do
sistema", só de leitura (`GET /exercicios/sistema`). O professor usa uma
fazendo a cópia (`POST /exercicios/sistema/:id/copiar`): uma linha nova em
ExerciciosProf, dele, com o título, o texto montado, a dificuldade e o tempo
limite da lição. Daí em diante é um exercício como os outros.

**Sem coluna nova:** a cópia não guarda de onde veio. O id dela é
determinístico, `sis-<lição>-<20 hex do sha256 do professor>`
(`idDaCopia`, em `src/exercicios/exercicios.service.ts`): copiar de novo cai
na mesma chave primária e devolve a mesma cópia (`jaExistia`), inclusive com
dois pedidos juntos (o segundo bate no P2002 e lê a do primeiro). Cópia
arquivada volta como estava. O modo de seleção copia o que falta e atribui
tudo no mesmo "Atribuir à turma". O seed apaga as cópias das contas da demo
com o resto dos exercícios delas, e não toca nas das contas do cadastro.

O Swagger diz só a regra de cada rota. O porquê fica aqui.

**Login e senha**

- `tipo` vem da tabela em que o back autenticou, nunca do que a tela
  mandou.
- E-mail ou senha errados dão o mesmo 401 para o login não virar um jeito
  de descobrir quem tem conta.
- A senha de conta (8+, letra e número, sem espaço nas pontas) é do
  `POST /auth/cadastro`. O aluno não tem senha: entra pelo código.
- O login apara as pontas da senha porque senha colada costuma trazer um
  espaço ou uma quebra de linha no fim. Isso só é seguro porque nenhuma
  senha válida tem espaço nas pontas: por isso o cadastro recusa esse caso
  (a tela barra antes, mas o back também precisa barrar). Uma conta criada
  com `"abc12345 "` nunca mais entraria.
- Conta não tem entrada de aluno: o aluno entra pela turma (abaixo).

**Aluno e código de acesso: o fluxo de entrada**

1. O professor importa a lista da turma (CSV) em
   `POST /turmas/:id/alunos/importar`. Cada nome novo vira matrícula
   "Aguardando primeiro acesso" (`PrimeiroAcesso` NULL), com o
   `ProfessorID` de quem importou (a FK confere o par em
   `professoresturmas`) e um código de acesso individual: 8 letras e
   números sem I, L, O, 0 e 1, sorteados no servidor. O banco guarda só o
   SHA-256 (`TokenHash`, UNIQUE); o código em texto sai só nesta resposta.
   Reimportar a mesma lista não duplica nada: quem já estava fica com a
   matrícula, o código e o histórico.
2. O aluno digita o código em `POST /auth/aluno`. O back acha a matrícula
   pelo hash, confere matrícula ativa e turma não arquivada (403
   `CONTA_INATIVA`), grava `PrimeiroAcesso` na primeira vez e devolve o
   token, que leva o aluno E a turma. Código errado: 401 `CREDENCIAIS`. O
   código vale para os próximos acessos.
3. Perdeu o código, ou ele foi para a pessoa errada: o professor emite
   outro em `POST /turmas/:id/alunos/:alunoId/codigo`. O anterior deixa de
   valer na hora; a matrícula e o histórico ficam. A mesma rota emite o
   primeiro código dos alunos de antes do código de acesso.
4. Token de aluno emitido antes do código de acesso (sem a turma) dá 401:
   o aluno entra de novo com o código.

- `POST /turmas/:id/codigo/novo` troca o código da TURMA (o que aparece em
  Configurações); ele não abre login nenhum, e os códigos de acesso dos
  alunos continuam valendo.
- O código da turma não usa I, O, 0 e 1 porque eles se confundem ao ditar.
- Turma é arquivada, nunca excluída: SessionsProf aponta para a turma com
  ON DELETE CASCADE, e apagar a turma apagaria o histórico de treino de
  todos os alunos dela.
- Aluno removido ("Remover da turma") pode entrar de novo com o código,
  mas volta como matrícula nova, sem a senha e sem o histórico antigos.
- Na v8 cada aluno é de uma turma só, então "as sessões dele" e "as sessões
  dele nesta turma" são a mesma coisa. `GET /aluno/salas` continua lista
  para a tela não mudar de forma.
- A atribuição confere todos os ids antes de gravar porque metade atribuída
  é pior que nada.
- A visão do aluno sobre as atribuições não traz contagem da turma: seria
  entregar o desempenho dos colegas.

**Ranking**

- O nome dos colegas não pode chegar ao navegador, nem escondido: por isso
  a anonimização do 4º lugar em diante é do back.
- Lição pesa mais que tudo (20 pontos): quem fez mais exercícios fica na
  frente de quem só digita rápido. O ritmo entra a 1 ponto por PPM, e cada
  dia seguido vale 5, para a constância contar. Nunca é velocidade pura.

**Solo**

- `GET /solo/campanha` sem campanha responde null, e não 404: é a primeira
  vez do jogador, e o lobby mostra o convite de começar. Um 404 obrigaria a
  tela a tratar isso dentro de um catch.
- `POST /solo/campanha` é idempotente por causa de clique duplo, aba
  duplicada e F5. Não tem corpo porque CampanhaID, NivelAtual, XPTotal,
  Data_Criacao e Ativo são do back, e JogadorID sai do token.
- "Um jogador, uma campanha" é garantido pelo banco: UNIQUE em
  `CampanhasSolo.JogadorID` (banco v10). O back tenta o INSERT direto; se o
  banco recusar (outra requisição do mesmo jogador criou primeiro), relê
  e devolve a campanha que existe, com 200. Uma consulta antes do INSERT
  não bastaria: dois pedidos simultâneos passariam os dois por ela.
- `GET /solo/missoes` não traz o texto das lições: seriam uns 30 KB que
  nenhum cartão mostra. ExerciciosSolo.NivelMinimo existe desde a v7, mas
  nenhuma rota o usa ainda (ver `naoUsadas` no `api.contrato.ts`): o
  `bloqueada` da lista sai da ordem do caminho, não do nível.
- XP e nível são calculados no back (`src/solo/xp.ts`), nunca na tela: se
  a tela mandasse o XP, bastava mandar outro número para subir de nível.
  O XP por nível vem da tabela Configuracoes (o mesmo número que
  `GET /parametros` dá ao lobby para desenhar a barra), e o XP base de
  50 é constante, igual para toda lição.
- O progresso nunca regride. Não existe tabela de "progresso por lição"
  que uma sessão ruim pudesse sobrescrever: cada treino é uma linha nova
  em SessionsSolo, o XP só soma, e "lição concluída" e "melhor marca" são
  calculadas sobre todas as sessões (concluída se ALGUMA foi; a marca é
  a maior). Refazer pior acrescenta uma tentativa e nada mais.
- A sessão e o XP são gravados numa transação, com o XP somado pelo
  banco (`increment`): duas sessões ao mesmo tempo não perdem XP.
- `GET /solo/missoes/:id` aceita token de aluno: o contrato abre essa rota
  a qualquer token, porque a lição não é de ninguém. As outras nove do
  Solo são só de conta.
- `DELETE /solo/campanhas/:id` apaga de verdade (as sessões vão junto, pelo
  CASCADE). O contrato pede exclusão lógica em categorias e exercícios,
  não aqui, e a campanha é só do jogador. Nenhuma tela chama.

**Administração**

- Administrador é a coluna `Users.Administrador` (banco v10), e não um
  perfil: a mesma conta continua jogando e dando aula. A coluna é lida do
  banco a cada pedido, e não guardada no token, para tirar o papel de
  alguém valer na hora.
- Para quem não é administrador, as rotas de escrita respondem 404 antes
  de qualquer validação: nem as regras de nome vazam.
- `PUT /parametros` confere todos os campos antes de gravar e recusa campo
  desconhecido (um `xpNivel` com erro de digitação daria a impressão de
  ter mudado o XP por nível).

**Sessões**

- `POST /sessoes` recusa com 400 um corpo que traga `usuario_id`, em vez
  de ignorar o campo. Ignorar em silêncio faria quem o mandou achar que
  escolheu o aluno, e a sessão seria gravada no dono do token.
- O campo do tempo é `tempo_gasto_segundos`, e não `tempo_segundos` como
  no guia do professor. O nome vem da coluna `Tempo_Gasto_Segundos` do
  banco, e usar o mesmo nome no banco, no back e no front evita tradução
  entre as camadas.
- `tentativa_id` (opcional) torna o envio idempotente: a fila do front
  (`filaSessoes`) gera um por tentativa, e o reenvio com o mesmo id
  devolve a sessão já gravada (no Solo, sem XP de novo). Quem garante é o
  UNIQUE do banco (por campanha no Solo, por turma + aluno na Escola), não
  uma consulta antes do INSERT. No Solo o XP sobe ANTES do INSERT, para
  travar a campanha: na ordem inversa, dois envios simultâneos davam
  deadlock pelo lock da FK.
- O banco recusa medidas fora da faixa (CHECK: precisão 0 a 100; WPM,
  acertos, erros e tempo ≥ 0) e uma sessão de aluno numa turma que não é a
  dele (FK composta `(ClassID, AlunoID)` para `alunosturmas`).
- O nível escolar sai das lições distintas concluídas:
  `nivelAtual = 1 + floor(licoes / licoes_por_nivel)` (`Configuracoes`,
  3 por padrão); repetir uma lição não sobe o nível.

- As atividades liberam em ordem (`src/sessoes/liberacao.ts`, uma regra só
  para o Solo e para o aluno; o professor não entra nela). Quem grava fora de
  ordem recebe 403 `ATIVIDADE_BLOQUEADA`: a tela só esconde, quem garante é o
  back. Não há coluna de progresso: tudo sai das sessões, e "concluída" é ter
  ao menos uma com `Concluida = true`. Tempo esgotado não libera a seguinte,
  mas continua contando em `exerciciosFeitos`.
- A ordem do Solo existe em dois lugares (`ordemDoPercurso` aqui e em
  `js/utils/percurso.ts`) porque o build do back não enxerga `js/`. O
  `testar-solo.mjs` confere o caso que os distingue da ordem do número: a 49
  vem depois da 8.

**Pendência do mock**

- O mock ainda não valida o nome no `POST /turmas` (só no PATCH); a tela
  valida antes.

## Onde fica cada coisa

| Caminho | O que é |
| --- | --- |
| `src/main.ts` | Ponto de entrada: porta, prefixo `/api`, CORS |
| `src/app.module.ts` | Junta o banco e os módulos que têm rota implementada |
| `src/swagger.ts` | Serve o `openapi.json` em `/api/docs` |
| `src/banco/` | A conexão: o client do Prisma como serviço do Nest |
| `src/autenticacao/` | O login, o token, o guard e as regras de identidade do professor (`professor-do-token.ts`) |
| `src/turmas/` | As rotas de turma do professor (listar, criar, detalhe, PATCH, código novo) e o `turmaDaConta` que alunos e atribuições usam |
| `src/atribuicoes/` | Qual exercício foi dado a qual turma (`/turmas/:id/atribuicoes`) |
| `src/alunos/` | A lista de alunos de uma turma: importar, remover, emitir código de acesso, desempenho |
| `src/exercicios/` | A biblioteca de exercícios do professor |
| `src/sessoes/` | Gravar e reler sessão; e o que as outras rotas reaproveitam: a forma da sessão e as médias (`sessao-escola.ts`), a conferência do pacote do motor (`medidas-da-sessao.ts`), os dias seguidos (`dias-seguidos.ts`) e a liberação em ordem (`liberacao.ts`) |
| `src/relatorios/` | Os quatro relatórios do professor |
| `src/ranking/` | O ranking da turma, visto pelo aluno (anonimizado aqui, no back) |
| `src/solo/` | O mundo Solo: a campanha, as lições, e o progresso (sessões, XP, histórico, indicadores, estatísticas); a conta do XP fica em `xp.ts` |
| `src/aluno/` | As telas do próprio aluno logado: histórico, resumo, salas e o relatório dele na sala |
| `src/administracao/` | Categorias e parâmetros globais, e a regra de quem é administrador |
| `openapi.json` | O Swagger, gerado do contrato — não editar à mão |
| `prisma/schema.prisma` | Gerado pelo `db pull` — não editar os models à mão |
| `prisma/seed.ts` | Os dados de teste (`npm run seed`) |
| `prisma.config.ts` | Configuração da CLI do Prisma (lê o `DATABASE_URL`) |
| `.env` | Senha do banco e segredo do JWT. Fora do git; o modelo é o `.env.example` |

## Versões

- NestJS 12, em ESM (`"type": "module"`): por isso os imports entre
  arquivos nossos terminam em `.js`, mesmo o arquivo sendo `.ts`.
- Prisma 7.10.0, fixado sem `^`. O `latest` do npm aponta para uma versão
  candidata do Prisma 8 (rc), que não é para trabalho que precisa ficar de pé.
  No Prisma 7 o client conecta por um *driver adapter*: para MySQL é o
  `@prisma/adapter-mariadb`.
