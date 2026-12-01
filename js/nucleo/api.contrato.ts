// api.contrato.ts
// O contrato com o back: cada rota que o front chama, com corpo, resposta,
// erros e regras. O CONTRATO-API.md da raiz e o back/openapi.json são
// gerados daqui (npm run contrato); nunca edite os dois à mão. As funções
// que fazem as chamadas estão em ./api.ts. Os tipos citados (Turma,
// Sessao...) estão em ./tipos.ts.
//
// Este arquivo é só dado: nenhuma tela o importa.
//
// Formato de cada texto (template string):
//   · a 1ª linha é a frase principal;
//   · as seguintes começam com 2 espaços e continuam o texto;
//   · linha com 4 ou mais espaços é bloco (fórmula, lista alinhada).
//
// Campos de cada rota (a chave é o caminho da função em `api`, sem o
// "api.": 'auth.entrar' é api.auth.entrar):
//   rota        MÉTODO /caminho
//   corpo       a 1ª linha diz o que vai; o resto é o exemplo em JSON
//   resposta    a 1ª linha diz status e tipo; o resto é o exemplo em JSON
//   erros       um por linha: status CODIGO — quando
//   identidade  de onde sai quem pede, e o que responde quando o recurso
//               é de outra conta
//   back        o que o back calcula e a tela NÃO pode calcular
//   nota        o que mais quem implementa precisa saber
//
// Colunas: cada item começa com "Tabela.Coluna — descrição".

type Texto = string;

export interface Rota {
  rota: string;
  corpo?: Texto;
  resposta?: Texto;
  erros?: Texto;
  identidade?: Texto;
  back?: Texto;
  nota?: Texto;
}

export interface Grupo {
  nome: string;
  intro: Texto;
  rotas: Record<string, Rota>;
}

// Valem para todas as rotas.
export const convencoes: Texto[] = [
  `Toda rota, menos as públicas de /auth (login, cadastro, logout,
  turmas/:codigo e aluno), exige o cabeçalho Authorization: Bearer <token>. Token
  ausente, vencido ou inválido: 401 TOKEN_INVALIDO, e a tela volta ao login.`,
  `Corpo de erro: { "mensagem": "...", "codigo": "NAO_ENCONTRADO" }.
  A tela decide pelo status e pelo código, nunca pelo texto da mensagem.`,
  `A identidade SEMPRE sai do token. Recurso de outra conta
  responde 404, igual ao que não existe — 403 confirmaria que ele existe.
  403 TIPO_INVALIDO é só para o tipo de token errado (conta numa rota de
  aluno, aluno numa rota de conta). professorId no corpo de uma rota do
  professor é recusado com 400 DADOS_INVALIDOS, nunca ignorado.`,
  `Sucesso sem corpo (DELETE, zerar senha, logout): 204.
  Datas em ISO 8601 ("2026-10-03T14:20:00.000Z"; só a data: "2026-10-03").
  O dia (só a data, "hoje", "ontem", dias seguidos) é o do calendário de
  Brasília (UTC-3): uma sessão às 22h de 03/10 é do dia 03/10.`,
  `Média que o back não pôde calcular (sem amostra) vem null, nunca
  0: zero é informação diferente. A tela mostra "—".`,
  `Listas que crescem sem teto vêm paginadas:
  { "total": 12, "pagina": 1, "itens": [...] }. As curtas, array puro.`,
  `Limite geral por IP: 1000 requisições por minuto em cada rota. Acima
  disso, 429 MUITAS_TENTATIVAS com o cabeçalho Retry-After (segundos até
  liberar). O POST /auth/login tem também um limite de senhas erradas:
  ver a rota.`,
];

// Banco: DB_Teclar_v10.sql (+ ALTER_v10_complementos.sql em banco já criado).
// Toda coluna que o contrato usa existe nele.
//
// Tabelas da escola na v10:
//   classesprof        a turma (Codigo único, Semestre 1/2, Ativa = arquivada ou não)
//   professoresturmas  (ClassID PK, ProfessorID): o dono da turma. É o único
//                      lugar que diz de quem a turma é.
//   alunos             só o ID: o id do aluno no token (sub).
//   alunosturmas       a MATRÍCULA: (ClassID, AlunoID) com ProfessorID (FK no
//                      par de professoresturmas), Nome, TokenHash (SHA-256 do
//                      código de acesso), DataMatricula, PrimeiroAcesso e Ativo.
//                      O mesmo AlunoID pode estar em turmas diferentes.
//   sessionsprof       FK composta (ClassID, AlunoID) -> alunosturmas: a sessão
//                      nunca cruza turmas.
//
// O professor importa a lista de nomes (CSV); cada nome novo vira um ID em
// alunos + uma matrícula "Aguardando primeiro acesso" com o código de acesso
// dela. O aluno entra só com esse código: ele diz quem é e qual é a turma. A
// mesma criança em duas turmas são duas matrículas, com códigos e históricos
// separados.

// Colunas que ainda não existem no banco (o contrato já as usa).
export const colunasPendentes: Texto[] = [];

// Colunas que existem e mudam de significado.
export const colunasRedefinidas: Texto[] = [];

// Colunas que EXISTEM no banco e nenhuma rota grava. Não é esquecimento: a
// coluna está lá esperando a rota. Até ela existir, fica no valor padrão.
export const naoUsadas: Texto[] = [
  `ExerciciosSolo.NivelMinimo — nível da campanha que desbloqueia
  a lição. Nenhuma rota lê: o \`bloqueada\` de GET /solo/missoes sai da ordem
  do percurso e das sessões da campanha, não do nível.`,
  `ExerciciosSolo.XPConcessao — XP base da lição. Nenhuma rota
  lê: o XP de POST /solo/sessoes sai de uma constante do back
  (XP_BASE_MISSAO), igual para toda lição.`,
  `ExerciciosSolo.CategoriaID / ExerciciosProf.CategoriaID — FK
  para Categorias. Nenhuma rota grava nem devolve: DadosExercicio não tem
  categoria, e a resposta de /exercicios também não.`,
  `AtribuicoesProf.Prazo — data de entrega. As respostas já
  devolvem \`prazo\` (POST /turmas/:id/atribuicoes, GET /aluno/salas/:turmaId),
  mas nenhuma rota grava: vem sempre null.`,
];

// Ainda sem lugar no banco (não é coluna pedida, é decisão a tomar).
// Vazia: o papel de administrador, a última, virou Users.Administrador
// no banco v10.
export const pendencias: Texto[] = [];

export const grupos: Grupo[] = [
  {
    nome: 'Autenticação',
    intro: `Duas entradas: Users entra por e-mail e senha (POST /auth/login); alunosturmas (a matrícula)
entra só com o código de acesso individual que o professor entregou (POST /auth/aluno).
Todas menos GET /auth/eu são PÚBLICAS: nelas 401 quer dizer "credencial errada", não "sessão expirada".`,
    rotas: {
      'auth.entrar': {
        rota: 'POST /auth/login',
        corpo: `Credenciais — só conta: { email, senha }
  { "email": "prof@teclar.dev", "senha": "senha123" }`,
        resposta: `200 RespostaLogin
  { "token": "eyJhbGciOi...",
    "usuario": { "id": "u-2", "nome": "Henrique Lima", "email": "prof@teclar.dev",
                 "tipo": "conta", "campanhaAtiva": "camp-2" } }`,
        erros: `401 CREDENCIAIS — e-mail ou senha errados (a mesma mensagem para os dois)
  403 CONTA_INATIVA — a conta está desativada
  429 MUITAS_TENTATIVAS — 5 senhas erradas no mesmo minuto para o mesmo e-mail, do mesmo IP: as próximas tentativas, até com a senha certa, até o minuto passar`,
        identidade: `Pública. O token devolvido carrega o id e o tipo de quem entrou.`,
        back: `Users pelo Email (aparado e minúsculo); confere a senha com o bcrypt de SenhaHash.`,
        nota: `A senha é aparada nas pontas antes de conferir o hash. Limite de senhas
  erradas: conta só o 401 CREDENCIAIS, por IP + e-mail. Na 5ª falha em 1 minuto
  o e-mail fica bloqueado (429) até o minuto da primeira falha passar; outro
  e-mail no mesmo IP entra normalmente. Login certo não conta e zera a
  contagem. Este 429 não traz Retry-After.`,
      },
      'auth.entrarComCodigo': {
        rota: 'POST /auth/aluno',
        corpo: `{ codigo } — o código de acesso individual da matrícula (8 letras e números; maiúscula, espaço e hífen não importam)
  { "codigo": "AB12CD34" }`,
        resposta: `200 RespostaLogin — a sessão do aluno, já na turma da matrícula
  { "token": "...", "usuario": { "id": "al-9f3k2", "nome": "Ana Pires", "tipo": "aluno",
    "turmas": [{ "id": "turma-1", "nome": "9º Ano A — Manhã", "codigo": "K7M2QX" }], "temFoto": false } }`,
        erros: `401 CREDENCIAIS — o código não existe, ou o professor já emitiu outro no lugar dele
  403 CONTA_INATIVA — a matrícula foi desativada, ou a turma foi arquivada
  429 MUITAS_TENTATIVAS — 20 códigos errados no mesmo minuto, deste IP ("Muitos códigos errados seguidos...")`,
        identidade: `Pública. É a única entrada do aluno. O token leva o aluno E a turma.`,
        back: `alunosturmas pelo TokenHash = SHA-256 do código (o banco nunca guarda o código).
  Confere matrícula ativa e turma não arquivada. No primeiro acesso grava
  PrimeiroAcesso (a matrícula sai de "Aguardando primeiro acesso"). O código
  continua valendo nos próximos acessos.`,
        nota: `Os códigos errados somam num contador por IP (em memória, como o das senhas
  do login); passou de 20 no minuto, 429 até o minuto passar, mesmo com um
  código certo. Barra quem chuta códigos.`,
      },
      'auth.cadastrar': {
        rota: 'POST /auth/cadastro',
        corpo: `DadosCadastro
  { "nome": "Henrique Lima", "email": "prof@teclar.dev", "senha": "senha123" }`,
        resposta: `200 RespostaLogin — a sessão, como no login
  { "token": "...", "usuario": { "id": "u-9", "nome": "Henrique Lima",
    "email": "prof@teclar.dev", "tipo": "conta" } }`,
        erros: `400 DADOS_INVALIDOS — nome, e-mail ou senha fora da regra (a mensagem diz qual)
  409 EMAIL_EM_USO — o e-mail já tem conta`,
        identidade: `Pública.`,
        back: `Cria só a linha em Users. Nome: aparado, espaços internos reduzidos a
  um, de 2 a 150 caracteres. E-mail: aparado e minúsculo, formato
  algo@algo.algo, até 150 caracteres. Senha de CONTA: pelo menos 8
  caracteres, ao menos uma letra e um número, sem espaço no começo nem no
  fim; é gravada sem aparar. Mesma regra do front (validacao.ts) e do back
  (regras-do-cadastro.ts).`,
        nota: `A resposta traz a sessão, mas a tela a descarta: depois do cadastro a pessoa vai
  para o login com o e-mail preenchido e entra com a senha que acabou de criar.`,
      },
      'auth.eu': {
        rota: 'GET /auth/eu',
        resposta: `200 Usuario — o dono do token, na forma do login
  { "id": "u-2", "nome": "Henrique Lima", "email": "prof@teclar.dev", "tipo": "conta" }`,
        erros: `401 TOKEN_INVALIDO`,
        identidade: `O token. Não recebe id: é sempre "quem sou eu".`,
      },
      'auth.sair': {
        rota: 'POST /auth/logout',
        resposta: `204 (sem corpo)`,
        identidade: `O token, que deixa de valer. Marcada como pública: um 401
  aqui não pode derrubar a tela no meio da saída.`,
        nota: `Pode falhar em silêncio: quem apaga a sessão local é o
  sessao.sair(), que não depende desta resposta.`,
      },
    },
  },
  {
    nome: 'Conta (Configurações)',
    intro: `A parte "Conta" da página Configurações do Solo e do professor: o nome e a
senha da própria conta (Users). O id sai do token; token de aluno é 403
TIPO_INVALIDO (o aluno não tem senha: entra pelo código de acesso).
A senha atual errada é 400, e não 401: o 401 derrubaria a sessão na tela.`,
    rotas: {
      'conta.renomear': {
        rota: 'PATCH /conta',
        corpo: `{ nome } — a mesma regra do cadastro: aparado, espaços repetidos viram um, de 2 a 150 caracteres
  { "nome": "Henrique Lima" }`,
        resposta: `200 Usuario — a conta como ficou, na forma do /auth/eu
  { "id": "u-2", "nome": "Henrique Lima", "email": "prof@teclar.dev", "tipo": "conta" }`,
        erros: `400 DADOS_INVALIDOS — nome fora da regra
  403 TIPO_INVALIDO — token de aluno`,
        identidade: `O token. Não recebe id: é sempre a própria conta.`,
        back: `UPDATE Users SET Nome WHERE ID = token.`,
      },
      'conta.trocarSenha': {
        rota: 'POST /conta/senha',
        corpo: `{ senhaAtual, novaSenha } — a nova com a regra do cadastro (8+, letra e número, sem espaço nas pontas)
  { "senhaAtual": "senha123", "novaSenha": "outra2026" }`,
        resposta: `204 (sem corpo)`,
        erros: `400 DADOS_INVALIDOS — nova senha fora da regra
  400 SENHA_ATUAL_INCORRETA — a senha atual não confere
  403 TIPO_INVALIDO — token de aluno
  429 MUITAS_TENTATIVAS — 5 senhas atuais erradas seguidas (o mesmo limite do login)`,
        identidade: `O token.`,
        back: `Confere a senha atual com bcrypt e grava o hash novo em Users.SenhaHash. O token atual continua valendo.`,
      },
      'conta.enviarFoto': {
        rota: 'PUT /conta/foto',
        corpo: `{ imagem } — data URL WEBP: o navegador recorta o quadrado do meio, reduz para no máximo 256×256 e converte em WEBP de até 50 KB
  { "imagem": "data:image/webp;base64,UklGR..." }`,
        resposta: `200 Usuario — a conta como ficou, com temFoto true`,
        erros: `400 DADOS_INVALIDOS — não é WEBP, passa de 50 KB, de 256×256 ou não é quadrada
  403 TIPO_INVALIDO — token de aluno`,
        identidade: `O token: só a própria foto.`,
        back: `Confere tipo, tamanho e dimensões no cabeçalho (back/src/foto.ts) e grava em Users.Foto (MEDIUMBLOB).
  A foto nunca vem nas outras consultas: o login e o /auth/eu só dizem temFoto.`,
      },
      'conta.foto': {
        rota: 'GET /conta/foto',
        resposta: `200 ImagemDaFoto
  { "imagem": "data:image/webp;base64,UklGR..." }`,
        erros: `404 NAO_ENCONTRADO — a conta não tem foto
  403 TIPO_INVALIDO — token de aluno`,
        identidade: `O token: só a própria. A tela pede quando o usuario diz temFoto.`,
      },
      'conta.removerFoto': {
        rota: 'DELETE /conta/foto',
        resposta: `204 (sem corpo) — volta às iniciais`,
        erros: `403 TIPO_INVALIDO — token de aluno`,
        identidade: `O token: só a própria.`,
      },
    },
  },
  {
    nome: 'Solo',
    intro: `O mundo Solo é da CONTA (Users). Token de aluno em qualquer rota daqui
é 403 TIPO_INVALIDO, menos em GET /solo/missoes/:id, que serve qualquer
token. Um jogador tem UMA campanha, e ela sai do token: nenhuma rota
usada pelas telas recebe id de campanha. O progresso nunca regride: cada
treino é uma linha nova, o XP só soma, e "lição concluída" e "melhor
marca" olham todas as sessões — refazer uma lição pior não as desfaz.`,
    rotas: {
      'solo.campanhaAtual': {
        rota: 'GET /solo/campanha',
        resposta: `200 Campanha | null — null quando o jogador ainda não começou
  { "campanhaId": "camp-1", "jogadorId": "u-1", "nivelAtual": 4, "xpTotal": 669 }`,
        erros: `403 TIPO_INVALIDO — token de aluno`,
        identidade: `O token (JogadorID). Não recebe id.`,
        nota: `null é estado (primeira vez no Solo), não falha.`,
      },
      'solo.criarCampanha': {
        rota: 'POST /solo/campanha',
        corpo: `Nenhum.`,
        resposta: `200 Campanha — a nova (nível 1, 0 XP) ou a que já existia
  { "campanhaId": "camp-7", "jogadorId": "u-3", "nivelAtual": 1, "xpTotal": 0 }`,
        erros: `403 TIPO_INVALIDO — token de aluno`,
        identidade: `O token (JogadorID).`,
        back: `Idempotente: quem já tem campanha recebe a que existe, sem criar outra.`,
        nota: `Sem corpo: todas as colunas de CampanhasSolo vêm do back ou do token.`,
      },
      'solo.campanha': {
        rota: 'GET /solo/campanhas/:id',
        resposta: `200 Campanha
  { "campanhaId": "camp-1", "jogadorId": "u-1", "nivelAtual": 4, "xpTotal": 669 }`,
        erros: `404 NAO_ENCONTRADO — não existe, ou é de outra conta (o mesmo 404)
  403 TIPO_INVALIDO — token de aluno`,
        identidade: `O token. Só o dono lê: campanha cujo JogadorID não é a
  conta do token responde 404, nunca 403.`,
        nota: `Nenhuma tela usa: as telas pedem a campanha do token em
  GET /solo/campanha, sem id.`,
      },
      'solo.apagarCampanha': {
        rota: 'DELETE /solo/campanhas/:id',
        resposta: `204 (sem corpo)`,
        erros: `404 NAO_ENCONTRADO — não existe, ou é de outra conta (o mesmo 404)
  403 TIPO_INVALIDO — token de aluno`,
        identidade: `O token. Só o dono apaga: campanha cujo JogadorID não é a
  conta do token responde 404, nunca 403.`,
        nota: `Nenhuma tela usa.`,
      },
      'solo.missoes': {
        rota: 'GET /solo/missoes',
        resposta: `200 Missao[] — as 76 lições, na ordem do percurso, SEM o texto
  [{ "exerciseId": "solo-001", "ordem": 1, "nivel": 1,
     "titulo": "Lição 01 — Linha-guia", "dificuldade": "facil",
     "repeticoes": 1, "tempoLimiteSegundos": 180, "tamanhoCaracteres": 179,
     "bloqueada": false }]`,
        erros: `404 NAO_ENCONTRADO — a conta ainda não tem campanha`,
        identidade: `O token (precisa ter campanha). Não recebe id.`,
        back: `\`bloqueada\`: as lições abrem na ordem do caminho (agrupada por nível, como
  em js/utils/percurso.ts, e não pelo número da lição). Só a primeira não
  concluída fica aberta; as concluídas (ao menos uma sessão com
  concluida = true) continuam abertas; tempo esgotado não libera a seguinte.
  ExerciciosSolo.NivelMinimo não é lido. Quem agrupa por nível é a tela.`,
        nota: `Aceita filtros em query string, mas nenhuma tela manda. O texto da lição
  não vem na lista.`,
      },
      'solo.missao': {
        rota: 'GET /solo/missoes/:id',
        resposta: `200 MissaoDetalhe — a lição com o texto
  { "exerciseId": "solo-001", "ordem": 1, "nivel": 1,
    "titulo": "Lição 01 — Linha-guia", "dificuldade": "facil",
    "repeticoes": 1, "tempoLimiteSegundos": 180, "tamanhoCaracteres": 179,
    "texto": "asdfg asdfg … asdfg" }
  O texto já é o bloco inteiro: a frase do professor 3 vezes, separada por
  espaço, digitada de uma vez com um cronômetro só (repeticoes = 1).`,
        erros: `404 NAO_ENCONTRADO — lição inexistente`,
        identidade: `Qualquer token válido. As lições são conteúdo semeado,
  iguais para todos: não há recurso "de outra conta" aqui.`,
      },
      'solo.registrarSessao': {
        rota: 'POST /solo/sessoes',
        corpo: `DadosSessaoTreino — o que o motor mediu, mais a lição
  { "exercicio_id": "solo-009", "wpm": 38, "precisao": 95, "acertos": 304,
    "erros": 3, "tempo_gasto_segundos": 96, "concluida": true,
    "tentativa_id": "0b6c…" }
  tentativa_id (opcional, 1 a 100 caracteres): a fila de envio gera um por
  tentativa; reenviar o mesmo id na mesma campanha devolve 200 com a sessão já gravada, sem somar XP de novo (o UNIQUE no banco garante isso até com envios simultâneos).`,
        resposta: `200 RespostaSessaoSolo — o id abre a tela de resultado
  { "id": "hs-11", "xpGanho": 74, "xpTotal": 743, "nivelAtual": 4,
    "subiuDeNivel": false, "recordePessoal": true }`,
        erros: `400 DADOS_INVALIDOS — o corpo traz campanha_id, jogadorId, usuario_id, alunoId ou professorId (a campanha sai do token); falta exercicio_id; wpm fora de 0 a 999,99, precisao fora de 0 a 100, acertos, erros ou tempo_gasto_segundos que não é inteiro ≥ 0, ou concluida que não é booleano; tentativa_id vazio, com mais de 100 caracteres ou com caractere de controle; ou sessão impossível (trapaça): concluída com menos de 3 s, wpm acima de 250, ou wpm que não bate com os acertos e o tempo (as mesmas regras de POST /sessoes)
  403 TIPO_INVALIDO — token de aluno
  403 ATIVIDADE_BLOQUEADA — a lição ainda está bloqueada (ver GET /solo/missoes); nada é gravado
  404 NAO_ENCONTRADO — sem campanha, ou lição inexistente`,
        identidade: `O token: a sessão vai para a campanha DO TOKEN. campanha_id no
  corpo é recusado com 400, nunca ignorado — com ele, dava para gravar XP
  na campanha de outro jogador.`,
        back: `XP ganho (concluída: XP_BASE_MISSAO + bônus proporcional à
  precisão; não concluída: 30% do base), o novo XPTotal, o nível
  (recalculado do XP), subiuDeNivel e recordePessoal (PPM maior que o
  melhor anterior NESTA lição). A tela não calcula XP nem nível.
    xpGanho     concluída: 50 + round(50 × precisao/100 × 0,5); senão round(50 × 0,3) = 15
    nivelAtual  floor(XPTotal / xp_por_nivel) + 1   (xp_por_nivel de Configuracoes: 200)
  A sessão e o XP são gravados juntos, numa transação. Sessão com menos de
  1 s (tempo 0) é gravada com PPM 0, como em POST /sessoes: sem velocidade
  mensurável, e o PPM alto não vira recorde.`,
      },
      'solo.historico': {
        rota: 'GET /solo/historico',
        resposta: `200 Paginado<SessaoSolo> — as sessões da campanha
  { "total": 10, "pagina": 1, "itens": [
    { "id": "hs-10", "exerciseId": "solo-015", "wpm": 41, "precisao": 92,
      "tempoSegundos": 84, "acertos": 46, "erros": 4, "concluida": true,
      "xpGanho": 73, "data": "2026-10-02T21:10:00.000Z" } ] }`,
        erros: `404 NAO_ENCONTRADO — a conta ainda não tem campanha`,
        identidade: `O token. Não recebe id: era /solo/campanhas/:id/historico,
  e um id de campanha na URL é um caminho para o histórico de outra pessoa.`,
        nota: `Aceita filtros em query string; as telas não mandam nenhum.`,
      },
      'solo.indicadores': {
        rota: 'GET /solo/indicadores',
        resposta: `200 IndicadoresSolo
  { "campanhaId": "camp-1", "nivelAtual": 4, "xpTotal": 669, "sessoesTotais": 10,
    "wpmMedio": 35, "precisaoMedia": 91, "melhorWpm": 41 }`,
        erros: `404 NAO_ENCONTRADO — a conta ainda não tem campanha`,
        identidade: `O token. Não recebe id.`,
        back: `Médias só das sessões concluídas, inteiras; null sem nenhuma
  (nunca 0). melhorWpm considera todas as sessões.`,
      },
      'solo.estatisticas': {
        rota: 'GET /solo/estatisticas',
        resposta: `200 EstatisticasSolo
  { "campanhaId": "camp-1", "licoesConcluidas": 5, "melhorWpm": 41, "melhorPrecisao": 96,
    "porLicao": [{ "exerciseId": "solo-015", "titulo": "Lição 15 — Vocabulário real",
      "nivel": 3, "tentativas": 2, "melhorWpm": 41, "melhorPrecisao": 92,
      "ultimaVez": "2026-10-02T21:10:00.000Z" }] }`,
        erros: `404 NAO_ENCONTRADO — a conta ainda não tem campanha`,
        identidade: `O token. Não recebe id.`,
        back: `licoesConcluidas = lições DISTINTAS com sessão concluída; o
  agregado por lição (tentativas, melhores marcas, última vez) com o
  JOIN em ExerciciosSolo para título e nível. Lição nunca tentada não
  aparece.`,
        nota: `Nível e XP não vêm aqui (são de /solo/campanha). Sequência de
  dias e evolução a tela deriva das datas e dos PPM do histórico.`,
      },
    },
  },
  {
    nome: 'Turmas (professor)',
    intro: `Mundo ESCOLA, lado do professor. A turma é da conta do token
(professoresturmas.ProfessorID): token de aluno é 403 TIPO_INVALIDO, e turma de
OUTRA conta responde 404 NAO_ENCONTRADO — o mesmo de turma que não
existe, para não confirmar a quem tenta ids que ela existe.`,
    rotas: {
      'turmas.listar': {
        rota: 'GET /turmas',
        resposta: `200 Turma[] — só as com ativa = true, array puro (lista curta)
  [{ "id": "turma-1", "codigo": "K7M2QX", "professorId": "u-2", "nome": "9º Ano A — Manhã",
     "totalAlunos": 4, "totalExercicios": 3,
     "periodo": "2026 · 1º semestre", "capaSemente": 7001, "ativa": true,
     "dataCriacao": "2026-02-01" }]`,
        erros: `403 TIPO_INVALIDO — token de aluno`,
        identidade: `O token: vínculo em professoresturmas (ProfessorID = conta do token).`,
        back: `totalAlunos = COUNT em alunosturmas (ClassID = turma, Ativo = TRUE) e
  totalExercicios = COUNT em AtribuicoesProf, filtrando por Turmas.Ativa.
  \`periodo\` vem pronto e \`codigo\` é ClassesProf.Codigo.`,
      },
      'turmas.listarArquivadas': {
        rota: 'GET /turmas?ativa=false',
        resposta: `200 Turma[] — só as arquivadas (Turmas.Ativa = false), mesma forma de item de GET /turmas
  [{ "id": "turma-8", "codigo": "P4WN8R", "professorId": "u-2", "nome": "8º Ano B — 2025",
     "totalAlunos": 0, "totalExercicios": 0,
     "periodo": "2025 · 2º semestre", "capaSemente": 7823, "ativa": false,
     "dataCriacao": "2025-08-04" }]`,
        erros: `403 TIPO_INVALIDO — token de aluno`,
        identidade: `O token, como em GET /turmas.`,
        nota: `É a mesma rota de listar(); só o filtro muda. Serve ao "Mostrar
  arquivadas" da tela de turmas.`,
      },
      'turmas.criar': {
        rota: 'POST /turmas',
        corpo: `{ nome, semestre, ano? } — nome com 3 a 100 caracteres; semestre (1 ou 2) obrigatório; ano opcional
  { "nome": "7º Ano C — Tarde", "ano": 2026, "semestre": 1 }`,
        resposta: `200 Turma — já na forma de um item de GET /turmas
  { "id": "turma-9", "codigo": "H3ZT6B", "professorId": "u-2", "nome": "7º Ano C — Tarde",
    "totalAlunos": 0, "totalExercicios": 0, "periodo": "2026 · 1º semestre", "ano": 2026,
    "ativa": true, "dataCriacao": "2026-10-03" }`,
        erros: `400 DADOS_INVALIDOS — nome fora de 3 a 100 caracteres ou com caracteres de controle, ano que não é inteiro, semestre ausente ou diferente de 1 e 2, ou o corpo traz professorId (o professor sai do token)
  409 TURMA_DUPLICADA — a conta já tem uma turma ATIVA com esse nome (sem diferenciar maiúscula)
  403 TIPO_INVALIDO — token de aluno`,
        identidade: `O token vira o ProfessorID. professorId no corpo é recusado com 400,
  nunca ignorado: ignorar faria quem mandou achar que escolheu o professor.`,
        back: `Nasce com Ativa = true e código de 6 caracteres de A-Z e 2-9, sem I, O, 0
  e 1, único (ClassesProf.Codigo é UNIQUE). Grava ano e semestre em
  ClassesProf.Ano e Semestre (NULL quando não vêm) e monta \`periodo\` com eles. \`ano\` vem à parte
  (sem ele quando NULL): a importação por CSV confere as linhas por ele.`,
        nota: `Sem ano e semestre, a turma vem sem \`periodo\`. O nome só é único entre as
  turmas ATIVAS da conta (a mesma regra de Categorias): turma arquivada não
  bloqueia o nome, e o professor recria "9º Ano A — Manhã" no ano seguinte.`,
      },
      'turmas.obter': {
        rota: 'GET /turmas/:id',
        resposta: `200 TurmaDetalhe — a turma mais o PPM médio
  { "id": "turma-1", "codigo": "K7M2QX", "professorId": "u-2", "nome": "9º Ano A — Manhã",
    "totalAlunos": 4, "totalExercicios": 3, "periodo": "2026 · 1º semestre",
    "capaSemente": 7001, "ativa": true, "dataCriacao": "2026-02-01", "ppmMedio": 33.3 }`,
        erros: `404 NAO_ENCONTRADO — não existe ou é de outra conta
  403 TIPO_INVALIDO — token de aluno`,
        identidade: `O token: a turma tem de ser da conta.`,
        back: `ppmMedio com 1 casa decimal, só dos alunos que treinaram (quem
  nunca treinou não entra); null se ninguém treinou.`,
      },
      'turmas.renomear': {
        rota: 'PATCH /turmas/:id',
        corpo: `{ nome } — renomear; só o campo enviado muda
  { "nome": "9º Ano A — Manhã (2026)" }`,
        resposta: `200 Turma — a turma como ficou
  { "id": "turma-1", "codigo": "K7M2QX", "professorId": "u-2", "nome": "9º Ano A — Manhã (2026)",
    "totalAlunos": 4, "totalExercicios": 3, "periodo": "2026 · 1º semestre",
    "capaSemente": 7001, "ativa": true, "dataCriacao": "2026-02-01" }`,
        erros: `400 DADOS_INVALIDOS — nome fora de 3 a 100 caracteres ou com caracteres de controle
  409 TURMA_DUPLICADA — a turma está ativa e a conta já tem OUTRA turma ativa com esse nome
  404 NAO_ENCONTRADO — não existe ou é de outra conta`,
        identidade: `O token: a turma tem de ser da conta.`,
        nota: `PATCH porque só o campo enviado muda. A tela mantém as
  contagens que já tinha: o PATCH não as recalcula.`,
      },
      'turmas.trocarCapa': {
        rota: 'PATCH /turmas/:id',
        corpo: `{ capaSemente } — inteiro; troca o desenho da capa
  { "capaSemente": 418207 }`,
        resposta: `200 Turma — a turma como ficou (mesma forma do renomear)
  { "id": "turma-1", "nome": "9º Ano A — Manhã", "capaSemente": 418207, "ativa": true }`,
        erros: `400 DADOS_INVALIDOS — capaSemente não é inteiro
  404 NAO_ENCONTRADO — não existe ou é de outra conta`,
        identidade: `O token: a turma tem de ser da conta.`,
        back: `Grava em Turmas.CapaSemente, que aceita NULL (a tela deriva uma do id).`,
      },
      'turmas.enviarCapa': {
        rota: 'PUT /turmas/:id/capa',
        corpo: `{ imagem } — WEBP em data URL, de no máximo 1200×400 e 150 KB
  { "imagem": "data:image/webp;base64,UklGR..." }`,
        resposta: `200 Turma — a turma como ficou, com temCapa true
  { "id": "turma-1", "nome": "9º Ano A — Manhã", "capaSemente": 7001, "temCapa": true, "ativa": true }`,
        erros: `400 DADOS_INVALIDOS — não é WEBP, passa de 150 KB ou de 1200×400
  404 NAO_ENCONTRADO — não existe ou é de outra conta
  403 TIPO_INVALIDO — token de aluno`,
        identidade: `O token: a turma tem de ser da conta.`,
        back: `Grava os bytes em ClassesProf.CapaImagem (MEDIUMBLOB), trocando a de antes.
  Quem reduz e converte é o navegador (js/utils/imagemDaCapa.ts); o back confere
  o tipo, o tamanho e as dimensões do cabeçalho do WEBP. A CapaSemente fica.`,
      },
      'turmas.capa': {
        rota: 'GET /turmas/:id/capa',
        resposta: `200 ImagemDaCapa
  { "imagem": "data:image/webp;base64,UklGR..." }`,
        erros: `404 NAO_ENCONTRADO — sem imagem, não existe ou é de outra conta
  403 TIPO_INVALIDO — token de aluno`,
        identidade: `O token: a turma tem de ser da conta.`,
        back: `A imagem não vem em GET /turmas nem em GET /turmas/:id (lá só temCapa):
  a tela pede esta rota quando temCapa é true.`,
      },
      'turmas.removerCapa': {
        rota: 'DELETE /turmas/:id/capa',
        resposta: `204 — sem corpo (também quando a turma já não tinha imagem)`,
        erros: `404 NAO_ENCONTRADO — não existe ou é de outra conta
  403 TIPO_INVALIDO — token de aluno`,
        identidade: `O token: a turma tem de ser da conta.`,
        back: `ClassesProf.CapaImagem = NULL: a capa volta a ser o desenho da CapaSemente.`,
      },
      'turmas.arquivar': {
        rota: 'PATCH /turmas/:id',
        corpo: `{ ativa: false } — arquivar
  { "ativa": false }`,
        resposta: `200 Turma — a turma como ficou
  { "id": "turma-3", "nome": "Projeto de Extensão 2025", "ativa": false }`,
        erros: `400 DADOS_INVALIDOS — ativa não é booleano
  404 NAO_ENCONTRADO — não existe ou é de outra conta`,
        identidade: `O token: a turma tem de ser da conta.`,
        back: `Grava Turmas.Ativa = false. A turma some de GET /turmas e o
  histórico de sessões fica intacto.`,
        nota: `Não existe DELETE /turmas/:id: arquivar preserva o histórico de treino.`,
      },
      'turmas.desarquivar': {
        rota: 'PATCH /turmas/:id',
        corpo: `{ ativa: true } — desarquivar
  { "ativa": true }`,
        resposta: `200 Turma — a turma como ficou
  { "id": "turma-8", "nome": "8º Ano B — 2025", "ativa": true }`,
        erros: `400 DADOS_INVALIDOS — ativa não é booleano
  409 TURMA_DUPLICADA — já existe outra turma ativa com o nome desta (renomeie uma das duas antes)
  404 NAO_ENCONTRADO — não existe ou é de outra conta`,
        identidade: `O token: a turma tem de ser da conta.`,
        back: `Grava Turmas.Ativa = true: a turma volta a GET /turmas como estava. Como
  o nome só é único entre as ativas, desarquivar confere o nome de novo.`,
      },
      'turmas.novoCodigo': {
        rota: 'POST /turmas/:id/codigo/novo',
        corpo: `Nenhum.`,
        resposta: `200 CodigoDaTurma — o código novo
  { "codigo": "R8VD3K" }`,
        erros: `404 NAO_ENCONTRADO — não existe ou é de outra conta
  403 TIPO_INVALIDO — token de aluno`,
        identidade: `O token: a turma tem de ser da conta.`,
        back: `Gera outro código (mesma regra do POST /turmas) em ClassesProf.Codigo; o
  antigo passa a dar 401 CREDENCIAIS na hora. Quem está logado continua, e
  as senhas dos alunos não mudam.`,
        nota: `Serve para quando o código vaza.`,
      },
      'turmas.atribuicoes': {
        rota: 'GET /turmas/:id/atribuicoes',
        resposta: `200 AtribuicaoProfessor[] — o que a turma recebeu, na ordem de atribuição
  [{ "exercicioId": "ex-prof-1", "titulo": "Acentuação em foco", "dificuldade": "medio",
     "atribuidoEm": "2026-02-03", "repeticoes": 1, "temPost": true, "anexos": 1,
     "abertoEm": "2026-02-03T00:00:00.000Z", "prazo": "2026-02-20T23:59:00.000Z",
     "concluidoPor": 3, "concluidoComAtraso": 1, "totalAlunos": 4 }]`,
        erros: `404 NAO_ENCONTRADO — não existe ou é de outra conta`,
        identidade: `O token: a turma tem de ser da conta.`,
        back: `concluidoPor = alunos da turma (alunosturmas.ClassID, Ativo = TRUE) com
  sessão concluída no exercício; totalAlunos = esses alunos. A tela não conta.
  concluidoComAtraso = dos que concluíram, os que só concluíram depois do
  prazo. temPost, anexos e abertoEm vêm do post da atividade (abertoEm no
  futuro = agendada; sem post, a data da atribuição).`,
        nota: `A visão do aluno é GET /aluno/salas/:id, sem contagem da turma.`,
      },
      'turmas.atribuir': {
        rota: 'POST /turmas/:id/atribuicoes',
        corpo: `{ exercicioIds, repeticoes? } — vários de uma vez; repeticoes é { [exercicioId]: 1 a 5 }, e quem não está nele fica com 1
  { "exercicioIds": ["ex-prof-3", "ex-prof-4"], "repeticoes": { "ex-prof-3": 3 } }`,
        resposta: `200 Atribuicao[] — a lista crua de atribuições da turma, como ficou
  [{ "exerciseId": "ex-prof-1", "atribuidoEm": "2026-02-03", "prazo": null, "repeticoes": 1 },
   { "exerciseId": "ex-prof-3", "atribuidoEm": "2026-10-03", "prazo": null, "repeticoes": 3 }]`,
        erros: `400 DADOS_INVALIDOS — exercicioIds vazio, que não é lista de ids, o corpo traz professorId, ou repeticoes não é objeto, tem id fora de exercicioIds ou número que não é inteiro de 1 a 5
  404 NAO_ENCONTRADO — turma ou algum exercício não é da conta (ou está arquivado)`,
        identidade: `O token: a turma E cada exercício têm de ser da conta.`,
        back: `Confere todos os ids antes de gravar qualquer um. Repetir um já atribuído
  não duplica: a chave de AtribuicoesProf é o par (ClassID, ExerciseID). As
  repetições vão para AtribuicoesProf.Repeticoes (1 a 5, padrão 1); repetir um
  já atribuído não muda as dele (para isso, o PATCH).`,
        nota: `A resposta não traz título nem concluidoPor: a tela relê
  GET /turmas/:id/atribuicoes depois.`,
      },
      'turmas.alterarAtribuicao': {
        rota: 'PATCH /turmas/:id/atribuicoes/:exercicioId',
        corpo: `{ repeticoes } — 1 a 5
  { "repeticoes": 3 }`,
        resposta: `200 Atribuicao — a linha como ficou
  { "exerciseId": "ex-prof-3", "atribuidoEm": "2026-10-03", "prazo": null, "repeticoes": 3 }`,
        erros: `400 DADOS_INVALIDOS — sem repeticoes, número que não é inteiro de 1 a 5, ou o corpo traz professorId
  404 NAO_ENCONTRADO — turma de outra conta, ou o exercício não está atribuído a ela`,
        identidade: `O token: a turma tem de ser da conta.`,
        nota: `Vale para as próximas tentativas: as sessões já feitas ficam como foram.`,
      },
      'turmas.post': {
        rota: 'GET /turmas/:id/atribuicoes/:exercicioId/post',
        resposta: `200 PostDaAtividade — o post, ou os padrões (existe false) se ainda não há
  { "existe": true, "titulo": "Acentuação em foco", "instrucoes": "Leia **com calma**.",
    "links": [{ "titulo": "Guia", "url": "https://exemplo.org/guia" }],
    "anexos": [{ "id": "4c1e…", "nome": "roteiro.pdf", "tipo": "application/pdf", "tamanho": 81234,
      "enviadoEm": "2026-11-24T13:00:00.000Z" }],
    "abertoEm": "2026-11-25T11:00:00.000Z", "prazo": "2026-11-30T23:59:00.000Z",
    "atualizadoEm": "2026-11-24T13:00:00.000Z" }`,
        erros: `404 NAO_ENCONTRADO — turma de outra conta, ou o exercício não está atribuído a ela`,
        identidade: `O token: a turma tem de ser da conta.`,
        back: `Lê AtribuicoesPosts, AtribuicoesLinks e AtribuicoesAnexos (sem o Conteudo).
  Sem post: titulo = o do exercício, abertoEm = AtribuicoesProf.Data_Atribuicao.
  prazo = AtribuicoesProf.Prazo.`,
      },
      'turmas.salvarPost': {
        rota: 'PUT /turmas/:id/atribuicoes/:exercicioId/post',
        corpo: `DadosDoPost — cria ou edita
  { "titulo": "Acentuação em foco", "instrucoes": "Leia **com calma**.",
    "links": [{ "titulo": "Guia", "url": "https://exemplo.org/guia" }],
    "abertoEm": null, "prazo": "2026-11-30T23:59:00.000Z" }`,
        resposta: `200 PostDaAtividade — como ficou (existe true)`,
        erros: `400 DADOS_INVALIDOS — título com mais de 150 caracteres, instruções com mais de 10.000, mais de 5 links, link sem URL http(s), data que não é ISO, vencimento antes de "Aberto em", ou o corpo traz professorId
  404 NAO_ENCONTRADO — turma de outra conta, ou o exercício não está atribuído a ela`,
        identidade: `O token: a turma tem de ser da conta.`,
        back: `Grava numa transação: AtribuicoesPosts (título vazio = o do exercício;
  AbertoEm null = aberta desde a atribuição), troca os links e grava
  AtribuicoesProf.Prazo. As instruções são Markdown cru: a tela escapa
  tudo e mostra como HTML sanitizado (js/utils/markdown.ts).`,
        nota: `Com "Aberto em" no futuro, a atividade some para o aluno até lá: da
  sala, do treino (GET /exercicios/:id e POST /sessoes dão 404) e da página dela.`,
      },
      'turmas.enviarAnexo': {
        rota: 'POST /turmas/:id/atribuicoes/:exercicioId/post/anexos',
        corpo: `{ nome, conteudo } — conteudo em base64 (ou data URL), até 2 MB
  { "nome": "roteiro.pdf", "conteudo": "JVBERi0xLjQK…" }`,
        resposta: `200 AnexoDoPost
  { "id": "4c1e…", "nome": "roteiro.pdf", "tipo": "application/pdf", "tamanho": 81234,
    "enviadoEm": "2026-11-24T13:00:00.000Z" }`,
        erros: `400 DADOS_INVALIDOS — sem nome, conteudo que não é base64, mais de 2 MB, tipo que não é PDF, PNG, JPG, WEBP ou DOCX (conferido pelo conteúdo), o post já tem 3 anexos, ou o corpo traz professorId
  404 NAO_ENCONTRADO — turma de outra conta, exercício não atribuído, ou ainda não há post (salve antes)`,
        identidade: `O token: a turma tem de ser da conta.`,
        back: `O tipo sai dos primeiros bytes, nunca do nome: um .exe renomeado é recusado.
  Grava em AtribuicoesAnexos.Conteudo (MEDIUMBLOB). Só esta rota aceita corpo
  de até 3 MB (as outras, 256 KB).`,
      },
      'turmas.baixarAnexo': {
        rota: 'GET /turmas/:id/atribuicoes/:exercicioId/post/anexos/:anexoId',
        resposta: `200 ArquivoDoAnexo — o arquivo em base64
  { "nome": "roteiro.pdf", "tipo": "application/pdf", "conteudo": "JVBERi0xLjQK…" }`,
        erros: `404 NAO_ENCONTRADO — turma de outra conta, exercício não atribuído, ou anexo de outro post`,
        identidade: `O token: a turma tem de ser da conta.`,
        nota: `A tela monta o arquivo e baixa (download), sem abrir no navegador.`,
      },
      'turmas.removerAnexo': {
        rota: 'DELETE /turmas/:id/atribuicoes/:exercicioId/post/anexos/:anexoId',
        resposta: `204 (sem corpo)`,
        erros: `404 NAO_ENCONTRADO — turma de outra conta, exercício não atribuído, ou anexo de outro post`,
        identidade: `O token: a turma tem de ser da conta.`,
      },
      'turmas.removerAtribuicao': {
        rota: 'DELETE /turmas/:id/atribuicoes/:exercicioId',
        resposta: `204 (sem corpo)`,
        erros: `404 NAO_ENCONTRADO — turma de outra conta, ou o exercício não está atribuído a ela`,
        identidade: `O token: a turma tem de ser da conta.`,
        back: `Apaga a linha de AtribuicoesProf; o post, os links e os anexos vão
  junto (FK em cascata). As sessões ficam.`,
        nota: `A atribuição não tem id próprio: a remoção é pelo PAR turma +
  exercício, a chave primária de AtribuicoesProf.`,
      },
    },
  },
  {
    nome: 'Alunos (professor)',
    intro: `O professor administrando a lista de UMA turma dele. A turma tem de ser
da conta do token (senão 404); o aluno-alvo vai na URL pelo id da linha
da matrícula (alunosturmas.AlunoID), porque é sobre ELE que a ação é — não é a identidade de quem
pede, que continua saindo do token. Aluno de outra turma, mesmo da
mesma conta, é 404 aqui: o :alunoId só vale dentro do :id.

O professor cadastra os alunos importando a lista (CSV, no "Criar turma" ou
na aba Alunos). Cada matrícula nova ganha um código de acesso individual,
que o professor responsável vê sempre na aba Alunos (o banco guarda o hash,
usado no login, e o código cifrado). Ele foi para a pessoa errada: o
professor emite outro (emitirCodigo), e o anterior deixa de valer.`,
    rotas: {
      'alunos.daTurma': {
        rota: 'GET /turmas/:id/alunos',
        resposta: `200 Aluno[] — os alunos da turma, na ordem alfabética do nome
  [{ "id": "al-9f3k2", "nome": "Ana Pires", "entrouEm": "2026-02-01",
     "aguardandoPrimeiroAcesso": false, "temCodigo": true, "codigo": "AB12CD34", "totalSessoes": 12, "wpmMedio": 39,
     "precisaoMedia": 91, "ultimaAtividade": "2026-10-03T12:00:00.000Z", "temFoto": false },
   { "id": "al-2m8qd", "nome": "Davi Moreira", "entrouEm": "2026-02-24",
     "aguardandoPrimeiroAcesso": true, "temCodigo": true, "codigo": null, "totalSessoes": 0,
     "wpmMedio": null, "precisaoMedia": null, "ultimaAtividade": null, "temFoto": false }]`,
        erros: `404 NAO_ENCONTRADO — turma inexistente ou de outra conta`,
        identidade: `O token: a turma tem de ser da conta.`,
        back: `alunosturmas com ClassID = turma e Ativo = TRUE; entrouEm = DataMatricula,
  aguardandoPrimeiroAcesso = PrimeiroAcesso IS NULL, temCodigo = TokenHash IS NOT NULL,
  codigo = TokenCifrado aberto com AES-256-GCM (chave = SHA-256 de "teclar-codigos-v1:" + DATABASE_URL), ou null
  quando a matrícula não tem código ou foi emitida antes da cifra (só o hash: o
  professor reemite). Agregados prontos, null (nunca 0) para quem nunca treinou.
  Hash, cifrado e senha nunca saem.`,
      },
      'alunos.importar': {
        rota: 'POST /turmas/:id/alunos/importar',
        corpo: `{ nomes } — os nomes que o professor confirmou na prévia do CSV, numa requisição só
  { "nomes": ["Ana Pires", "Bruno Sato", "ana  pires", "", "Carla Nunes"] }`,
        resposta: `200 ResultadoImportacao — cada nome cai numa das três listas; os novos com o código
  { "adicionados": [{ "id": "al-7c1pz", "nome": "Bruno Sato", "entrouEm": "2026-10-05",
      "aguardandoPrimeiroAcesso": true, "temCodigo": true, "totalSessoes": 0,
      "wpmMedio": null, "precisaoMedia": null, "ultimaAtividade": null, "temFoto": false,
      "codigo": "AB12CD34" }],
    "jaEstavam": ["Ana Pires"],
    "falhas": [{ "nome": "ana  pires", "motivo": "Nome repetido na lista." },
               { "nome": "", "motivo": "Nome vazio." }] }`,
        erros: `400 DADOS_INVALIDOS — \`nomes\` não é uma lista, tem mais de 500 itens, ou o corpo traz professorId
  404 NAO_ENCONTRADO — turma inexistente ou de outra conta`,
        identidade: `O token: a turma tem de ser da conta, e o ProfessorID da matrícula é o do token.`,
        back: `Cada nome é aparado, com espaços internos reduzidos a um, e cai em falhas
  (vazio, item que não é texto, fora de 2 a 150 caracteres, com caracteres
  de controle, ou "Nome repetido na lista."), em
  jaEstavam (já na turma, sem distinguir maiúscula e acento: a matrícula, o
  código e o histórico ficam como estão) ou vira matrícula nova: um ID em
  alunos e a linha em alunosturmas (DataMatricula do banco, ProfessorID,
  PrimeiroAcesso NULL, TokenHash = SHA-256 de um código de 8 caracteres de
  A-Z e 2-9, sem I, L, O, 0 e 1, sorteado no servidor, e TokenCifrado = o
  mesmo código em AES-256-GCM), na mesma transação. O código em texto vai
  nesta resposta e continua na lista (GET /turmas/:id/alunos). Importação parcial é permitida, e a
  rota pode ser chamada de novo com a lista completa sem duplicar ninguém.`,
        nota: `O CSV é lido na tela (nome_aluno;ano_turma;nome_turma; a coluna senha_aluno
  de modelos antigos é descartada na leitura). Aluno removido volta como
  matrícula nova, com outro código e sem histórico.`,
      },
      'alunos.adicionar': {
        rota: 'POST /turmas/:id/alunos',
        corpo: `{ nome } — um aluno só, sem CSV ("Adicionar aluno", na aba Alunos)
  { "nome": "Bruno Sato" }`,
        resposta: `200 Aluno — a matrícula nova, "Aguardando primeiro acesso", com o código em texto
  { "id": "al-7c1pz", "nome": "Bruno Sato", "entrouEm": "2026-10-05",
    "aguardandoPrimeiroAcesso": true, "temCodigo": true, "codigo": "AB12CD34", "totalSessoes": 0,
    "wpmMedio": null, "precisaoMedia": null, "ultimaAtividade": null, "temFoto": false }`,
        erros: `400 DADOS_INVALIDOS — nome que não é texto, vazio, fora de 2 a 150 caracteres, com caracteres de controle, ou o corpo traz professorId
  404 NAO_ENCONTRADO — turma inexistente ou de outra conta
  409 ALUNO_DUPLICADO — "Já existe um aluno com esse nome nesta turma. Se for outra pessoa, acrescente o sobrenome." (sem distinguir maiúscula e acento); nada é gravado`,
        identidade: `O token: a turma tem de ser da conta, e o ProfessorID da matrícula é o do token.`,
        back: `É o POST /turmas/:id/alunos/importar com uma lista de um nome: o mesmo
  aparo do nome, as mesmas regras e a mesma matrícula nova (ID em alunos,
  linha em alunosturmas com PrimeiroAcesso NULL, TokenHash e TokenCifrado do
  código sorteado no servidor), na mesma transação. O código em texto vai
  nesta resposta e continua na lista (GET /turmas/:id/alunos).`,
      },
      'alunos.remover': {
        rota: 'DELETE /turmas/:id/alunos/:alunoId',
        resposta: `204 (sem corpo)`,
        erros: `404 NAO_ENCONTRADO — turma de outra conta, ou o aluno não é desta turma`,
        identidade: `O token: a turma tem de ser da conta (senão 404). O
  :alunoId é o aluno-ALVO — sobre quem a ação é —, e não quem pede.`,
        back: `Apaga a matrícula (alunosturmas); as sessões vão junto (SessionsProf tem ON DELETE
  CASCADE), e o ID em alunos sai se não sobrou matrícula dele. O código deixa de entrar na hora.`,
      },
      'alunos.emitirCodigo': {
        rota: 'POST /turmas/:id/alunos/:alunoId/codigo',
        corpo: `Nenhum.`,
        resposta: `200 CodigoEmitido — o código de acesso novo em texto (a lista também passa a mostrá-lo)
  { "codigo": "AB12CD34" }`,
        erros: `404 NAO_ENCONTRADO — turma de outra conta, ou o aluno não é desta turma`,
        identidade: `O token: a turma tem de ser da conta (senão 404). O
  :alunoId é o aluno-ALVO, como no DELETE.`,
        back: `Sorteia um código novo e grava o SHA-256 em TokenHash e o cifrado em
  TokenCifrado: o anterior deixa de valer na hora. O código nunca vai para log. A matrícula, PrimeiroAcesso e o histórico ficam.`,
        nota: `Emite o primeiro código dos alunos de antes do código de acesso (temCodigo
  false) ou de antes da cifra (codigo null), e troca o código que foi para a
  pessoa errada.`,
      },
      'alunos.desempenho': {
        rota: 'GET /turmas/:id/alunos/:alunoId/desempenho',
        resposta: `200 DesempenhoAluno — os agregados e as sessões do aluno
  { "alunoId": "al-9f3k2", "totalSessoes": 2, "wpmMedio": 38, "precisaoMedia": 94,
    "sessoes": [{ "id": "ses-1", "exerciseId": "ex-prof-1", "alunoId": "al-9f3k2",
      "wpm": 40, "precisao": 95, "tempoSegundos": 58, "acertos": 76, "erros": 4,
      "concluida": true, "data": "2026-02-18T14:10:00.000Z" }] }`,
        erros: `404 NAO_ENCONTRADO — turma de outra conta, ou o aluno não é desta turma`,
        identidade: `O token: a turma tem de ser da conta (senão 404). O
  :alunoId é o aluno-ALVO, como no DELETE.`,
        back: `As sessões do aluno nesta turma e os agregados sobre elas.`,
        nota: `Nenhuma tela usa (o modal de relatórios usa
  GET /turmas/:id/alunos/:alunoId/sessoes).`,
      },
      'alunos.foto': {
        rota: 'GET /turmas/:id/alunos/:alunoId/foto',
        resposta: `200 ImagemDaFoto — a foto que o aluno pôs em Configurações`,
        erros: `404 NAO_ENCONTRADO — turma de outra conta, aluno de outra turma ou aluno sem foto
  403 TIPO_INVALIDO — token de aluno`,
        identidade: `O token: o professor dono da turma. Só lê: quem troca a foto é o aluno.`,
        nota: `A lista (GET /turmas/:id/alunos) diz temFoto em cada aluno: a tela só pede a de quem tem, e
  mostra as iniciais nos outros.`,
      },
    },
  },
  {
    nome: 'Relatórios (professor)',
    intro: `pages/professor/relatorios.html e a aba Relatório da turma. Tudo sai de
SessionsProf com JOIN e chega PRONTO: nenhuma média é calculada na
tela, e toda média pode vir null — que vira "—", nunca 0. A turma tem
de ser da conta do token (senão 404); token de aluno é 403. Contam TODAS
as sessões da turma (SessionsProf.ClassID) dos alunos ativos dela,
inclusive as de exercício arquivado ou que o professor tirou da turma: o
que o aluno já fez não some do relatório por uma ação do professor.`,
    rotas: {
      'relatorios.turma': {
        rota: 'GET /turmas/:id/relatorio',
        resposta: `200 RelatorioTurma — as quatro métricas do topo
  { "turmaId": "turma-1", "totalAlunos": 4, "alunosComSessao": 3, "alunosAtivos": 2,
    "wpmMedio": 33, "precisaoMedia": 87, "exerciciosConcluidos": 5, "tentativas": 14 }`,
        erros: `404 NAO_ENCONTRADO — turma inexistente ou de outra conta`,
        identidade: `O token: a turma tem de ser da conta.`,
        back: `alunosAtivos = alunos que treinaram nos últimos 7 dias (a janela
  é do back); médias inteiras das sessões concluídas da turma, null
  sem amostra; exerciciosConcluidos = pares (aluno, exercício)
  concluídos (COUNT: zero é zero); tentativas = todas as sessões da
  turma, concluídas ou não (COUNT).`,
      },
      'relatorios.evolucao': {
        rota: 'GET /turmas/:id/relatorio/evolucao',
        resposta: `200 EvolucaoDoDia[] — a evolução da turma dia a dia; sem sessão concluída = []
  [{ "dia": "2026-10-01", "sessoes": 3, "wpmMedio": 31, "precisaoMedia": 88 },
   { "dia": "2026-10-03", "sessoes": 2, "wpmMedio": 35, "precisaoMedia": 91 }]`,
        erros: `404 NAO_ENCONTRADO — turma inexistente ou de outra conta`,
        identidade: `O token: a turma tem de ser da conta.`,
        back: `As sessões CONCLUÍDAS da turma (matrículas ativas, como as médias
  do topo), agrupadas pelo dia do calendário de Brasília, do mais antigo
  ao mais recente. Dia sem sessão concluída não aparece (não vira zero).
  Médias inteiras; null sem amostra.`,
        nota: `O gráfico de linha da aba Relatório da turma.`,
      },
      'relatorios.porAluno': {
        rota: 'GET /turmas/:id/relatorio/alunos',
        resposta: `200 RelatorioAluno[] — uma linha por aluno da turma, inclusive quem nunca treinou
  [{ "id": "al-4hx7r", "nome": "Marina Duarte Alves", "entrouEm": "2026-02-05",
     "aguardandoPrimeiroAcesso": false, "temCodigo": true, "totalSessoes": 2, "wpmMedio": 32, "precisaoMedia": 78,
     "ultimaAtividade": "2026-10-01T12:00:00.000Z",
     "exerciciosConcluidos": 2, "exerciciosAtribuidos": 3 }]`,
        erros: `404 NAO_ENCONTRADO — turma inexistente ou de outra conta`,
        identidade: `O token: a turma tem de ser da conta.`,
        back: `alunosturmas com ClassID = turma e Ativo = TRUE: a linha de GET /turmas/:id/alunos
  (agregados de todas as sessões dele na turma) mais exerciciosConcluidos
  (exercícios distintos concluídos, inclusive arquivados ou tirados da
  turma) e exerciciosAtribuidos (os que a turma tem agora). Quem nunca
  treinou: totalSessoes 0 e médias null.`,
      },
      'relatorios.porExercicio': {
        rota: 'GET /turmas/:id/relatorio/exercicios',
        resposta: `200 RelatorioExercicio[] — uma linha por exercício ATRIBUÍDO; nada atribuído = []
  [{ "exercicioId": "ex-prof-1", "titulo": "Acentuação em foco", "dificuldade": "medio",
     "atribuidoEm": "2026-02-03", "concluidoPor": 2, "totalAlunos": 4,
     "wpmMedio": 37, "precisaoMedia": 87, "estouraramTempo": 1 }]`,
        erros: `404 NAO_ENCONTRADO — turma inexistente ou de outra conta`,
        identidade: `O token: a turma tem de ser da conta.`,
        back: `Médias da turma no exercício (null enquanto ninguém concluiu);
  estouraramTempo = sessões não concluídas, e 0 sempre que o
  exercício não tem tempo limite.`,
      },
      'relatorios.sessoesDoAluno': {
        rota: 'GET /turmas/:id/alunos/:alunoId/sessoes',
        resposta: `200 Paginado<SessaoDoAluno> — as sessões do aluno, da mais recente para a mais antiga
  { "total": 2, "pagina": 1, "itens": [
    { "id": "ses-2", "exerciseId": "ex-prof-2", "alunoId": "al-9f3k2", "wpm": 36,
      "precisao": 92, "tempoSegundos": 61, "acertos": 80, "erros": 7, "concluida": true,
      "data": "2026-02-19T09:30:00.000Z", "tituloExercicio": "Números do cotidiano", "comAtraso": false } ] }`,
        erros: `404 NAO_ENCONTRADO — turma de outra conta, ou o aluno não é desta turma (não lista vazia)`,
        identidade: `O token: a turma tem de ser da conta (senão 404). O
  :alunoId é o aluno-ALVO — sobre quem a ação é —, e não quem pede.`,
        back: `A ordem (mais recente primeiro) é parte do contrato. O título
  vem do JOIN com ExerciciosProf; exercício arquivado mantém o título
  (a linha dele fica no banco). comAtraso: a sessão foi feita depois do
  vencimento (AtribuicoesProf.Prazo) do exercício nesta turma; vale igual (é
  treino), e a tela marca "Feita com atraso".`,
        nota: `Sem tamanho de página definido: vem tudo, com pagina = 1.`,
      },
    },
  },
  {
    nome: 'Biblioteca de exercícios (professor)',
    intro: `ExerciciosProf. A listagem devolve só os do professor do token; busca
e filtro de dificuldade são no cliente. Exercício de outra conta
responde 404, como o que não existe. Exercício ARQUIVADO (DELETE
/exercicios/:id, que grava ExerciciosProf.Ativo = false) também é 404 em
todas as rotas: parou de ser usado, mas a linha fica para as sessões já
feitas.`,
    rotas: {
      'exercicios.listar': {
        rota: 'GET /exercicios',
        resposta: `200 Paginado<Exercicio> — paginado no contrato; quem lê passa por desembrulhar()
  { "total": 4, "pagina": 1, "itens": [
    { "id": "ex-prof-1", "professorId": "u-2", "titulo": "Acentuação em foco",
      "texto": "...", "dificuldade": "medio", "tempoLimiteSegundos": 120, "atribuidoA": 2 } ] }`,
        erros: `403 TIPO_INVALIDO — token de aluno`,
        identidade: `O token: vínculo em professoresturmas (ProfessorID = conta do token).`,
        back: `Só os ativos (Ativo = TRUE). atribuidoA = em quantas turmas está
  atribuído (COUNT em AtribuicoesProf). A tela não conta.`,
        nota: `Sem tamanho de página definido: vem tudo, com pagina = 1.`,
      },
      'exercicios.sistema': {
        rota: 'GET /exercicios/sistema',
        resposta: `200 ExercicioDoSistema[] — as lições do Solo, na ordem do percurso
  [{ "id": "solo-001", "titulo": "Lição 01 — Linha-guia", "nivel": 1, "dificuldade": "facil",
     "tempoLimiteSegundos": 46, "texto": "asdf jklç asdf jklç", "naBiblioteca": null }]`,
        erros: `403 TIPO_INVALIDO — token de aluno`,
        identidade: `O token: qualquer conta. As lições não são de ninguém; a lista é a mesma para todos.`,
        back: `ExerciciosSolo com Ativo = TRUE, por Ordem. O texto é o montado (as repetições
  da lição num bloco só), o que o aluno digitaria. naBiblioteca = o id da cópia ATIVA
  deste professor (a tela mostra "Já está na sua biblioteca"), ou null.`,
        nota: `"Exercícios do sistema" na Biblioteca: só leitura, sem Editar nem Arquivar. Para
  usar numa turma, o professor faz uma cópia na biblioteca dele (exercicios.copiarDoSistema).`,
      },
      'exercicios.copiarDoSistema': {
        rota: 'POST /exercicios/sistema/:id/copiar',
        corpo: `nenhum.`,
        resposta: `200 CopiaDoSistema — a cópia em "Meus exercícios", pronta para editar e atribuir
  { "exercicio": { "id": "sis-solo-001-3f2a9c0d1e4b5a6f7c8d", "professorId": "u-2",
      "titulo": "Lição 01 — Linha-guia", "texto": "...", "dificuldade": "facil",
      "tempoLimiteSegundos": 46, "atribuidoA": 0 }, "jaExistia": false }`,
        erros: `404 NAO_ENCONTRADO — a lição não existe ou foi desativada
  403 TIPO_INVALIDO — token de aluno`,
        identidade: `O token: a cópia é sempre da conta logada; nunca devolve a de outra conta.`,
        back: `Numa transação, sem coluna nova em ExerciciosProf: o id da cópia é determinístico
  (sis-<lição>-<20 hex do sha256 do professor>), e a chave primária não deixa duplicar.
  Já existe ativa: devolve a mesma, jaExistia true. Arquivada: volta (Ativo = TRUE) com o
  que o professor tinha editado. Nova: título, texto, dificuldade e tempo limite da lição.
  Dois pedidos juntos: o segundo bate na chave primária e devolve a do primeiro.`,
        nota: `"Usar na minha biblioteca" na seção do sistema, e o modo de seleção, que copia o que
  falta antes de atribuir (turmas.atribuir) no mesmo "Atribuir à turma".`,
      },
      'exercicios.obter': {
        rota: 'GET /exercicios/:id?turma=:turmaId',
        resposta: `200 ExercicioDetalhe — mesma forma de um item da listagem
  { "id": "ex-prof-1", "professorId": "u-2", "titulo": "Acentuação em foco",
    "texto": "...", "dificuldade": "medio", "tempoLimiteSegundos": 120, "atribuidoA": 2 }`,
        erros: `404 NAO_ENCONTRADO — não existe, é de outra conta, está arquivado, ou (aluno) não está atribuído à turma dele`,
        identidade: `Conta: o exercício tem de ser dela; com ?turma= (o "Praticar" do professor, modo prévia), a turma tem de ser dela e o exercício atribuído a ela, e o texto e o tempo vêm com as repetições da atribuição, como para o aluno (senão 404).
  Aluno: ?turma= é a turma em que ele está treinando, que tem de ser a
  dele (alunosturmas.ClassID), e o exercício tem de estar atribuído a ela.`,
        back: `Aluno: o texto vem repetido AtribuicoesProf.Repeticoes vezes, num bloco
  só separado por espaço, e o tempoLimiteSegundos × as repetições (0 continua
  sem limite): um texto, um cronômetro, como a lição do Solo.`,
        nota: `A mesma regra vale no POST /sessoes, para o aluno descobrir na
  ABERTURA do treino, e não depois de digitar o texto inteiro.`,
      },
      'exercicios.criar': {
        rota: 'POST /exercicios',
        corpo: `DadosExercicio — o formulário inteiro
  { "titulo": "Pontuação e ritmo", "texto": "Vírgula, ponto; dois-pontos: ...",
    "dificuldade": "facil", "tempoLimiteSegundos": 0 }`,
        resposta: `200 Exercicio
  { "id": "ex-prof-8", "professorId": "u-2", "titulo": "Pontuação e ritmo",
    "texto": "Vírgula, ponto; dois-pontos: ...", "dificuldade": "facil",
    "tempoLimiteSegundos": 0, "atribuidoA": 0 }`,
        erros: `400 DADOS_INVALIDOS — título fora de 3 a 100 caracteres ou com caracteres de controle, texto fora de 20 a 2000, dificuldade fora de facil/medio/dificil, tempoLimiteSegundos que não é inteiro de 0 a 3600, ou o corpo traz professorId
  403 TIPO_INVALIDO — token de aluno`,
        identidade: `O token vira o ProfessorID. professorId no corpo é recusado com 400.`,
        back: `Os limites são os do front (LIMITES em js/utils/validacao.ts). Quebra de
  linha no texto vira espaço antes de contar e gravar, como a tela faz.`,
        nota: `tempoLimiteSegundos 0 = sem limite. A contagem de caracteres
  não tem coluna: a tela conta do texto.`,
      },
      'exercicios.atualizar': {
        rota: 'PATCH /exercicios/:id',
        corpo: `DadosExercicio — o formulário inteiro
  { "titulo": "Pontuação e ritmo", "texto": "...", "dificuldade": "medio",
    "tempoLimiteSegundos": 90 }`,
        resposta: `200 Exercicio — como ficou
  { "id": "ex-prof-2", "professorId": "u-2", "titulo": "Pontuação e ritmo",
    "texto": "...", "dificuldade": "medio", "tempoLimiteSegundos": 90, "atribuidoA": 2 }`,
        erros: `400 DADOS_INVALIDOS — as mesmas regras do POST /exercicios; os quatro campos são obrigatórios
  404 NAO_ENCONTRADO — não existe, é de outra conta ou está arquivado`,
        identidade: `O token: o exercício tem de ser da conta. professorId no corpo é recusado com 400.`,
      },
      'exercicios.excluir': {
        rota: 'DELETE /exercicios/:id',
        resposta: `204 (sem corpo)`,
        erros: `404 NAO_ENCONTRADO — não existe, é de outra conta ou já está arquivado`,
        identidade: `O token: o exercício tem de ser da conta.`,
        back: `ARQUIVA, não apaga: grava ExerciciosProf.Ativo = false e apaga as linhas de
  AtribuicoesProf dele, numa transação. Ele some da biblioteca e de todas
  as turmas; a linha de ExerciciosProf e as sessões já feitas continuam,
  então histórico e relatórios não mudam.`,
        nota: `Não é um DELETE de verdade porque o ON DELETE CASCADE de SessionsProf
  levaria as sessões dos alunos, que são o trabalho deles, não do
  professor. Não há rota para desarquivar. A tela avisa antes de confirmar.`,
      },
    },
  },
  {
    nome: 'Sessões',
    intro: `Gravar uma sessão do mundo Escola e reler uma sessão (Escola ou Solo)
na tela de resultado. A lista e o resumo das sessões do aluno são do
grupo "Aluno", em /aluno/.`,
    rotas: {
      'sessoes.registrar': {
        rota: 'POST /sessoes',
        corpo: `DadosSessaoTreino — o que o motor mediu, mais o exercício e a turma
  { "exercicio_id": "ex-prof-7", "turma_id": "turma-1", "wpm": 42, "precisao": 94,
    "acertos": 308, "erros": 9, "tempo_gasto_segundos": 88, "concluida": true,
    "tentativa_id": "0b6c…" }
  tentativa_id (opcional, 1 a 100 caracteres): a fila de envio gera um por
  tentativa; reenviar o mesmo id na mesma turma devolve 200 com a sessão já gravada (o UNIQUE no banco garante isso até com envios simultâneos).`,
        resposta: `200 RespostaSessaoEscola — a sessão gravada, o recorde e o nível escolar
  { "id": "ses-31", "exerciseId": "ex-prof-7", "alunoId": "al-9f3k2",
    "turmaId": "turma-1", "wpm": 42, "precisao": 94, "tempoSegundos": 88,
    "acertos": 308, "erros": 9, "concluida": true,
    "data": "2026-10-03T14:20:00.000Z", "recordePessoal": true,
    "nivelAtual": 2, "subiuDeNivel": true, "proximoMarco": 6 }`,
        erros: `400 DADOS_INVALIDOS — o corpo traz usuario_id, alunoId ou professorId (o aluno sai do token); falta exercicio_id ou turma_id; wpm fora de 0 a 999,99, precisao fora de 0 a 100, acertos, erros ou tempo_gasto_segundos que não é inteiro ≥ 0, ou concluida que não é booleano; tentativa_id vazio, com mais de 100 caracteres ou com caractere de controle; ou sessão impossível (trapaça): concluída com menos de 3 s, wpm acima de 250, ou wpm que não bate com os acertos e o tempo informados (margem de 10%; só conferido com tempo de 1 s para cima)
  401 TOKEN_INVALIDO — o aluno foi removido ou desativado, ou a turma dele foi arquivada, depois do login (como em GET /auth/eu)
  403 TIPO_INVALIDO — token de conta (o Solo grava em /solo/sessoes; a prévia do professor não grava)
  403 ATIVIDADE_BLOQUEADA — o exercício ainda está bloqueado (ver GET /aluno/salas/:turmaId); nada é gravado
  404 NAO_ENCONTRADO — exercício não atribuído à turma (ou arquivado), ou turma_id não é a turma do aluno`,
        identidade: `O token: o AlunoID sai dele, nunca do corpo. SessionsProf.ClassID
  recebe a turma do aluno (alunosturmas.ClassID); turma_id no corpo tem de ser ela.`,
        back: `recordePessoal (PPM maior que o melhor anterior dele no
  exercício) e os agregados do aluno, que passam a contar esta sessão.
  nivelAtual e proximoMarco pela mesma regra do GET
  /turmas/:turmaId/meu-desempenho (1 + floor(lições / licoes_por_nivel),
  lições = exercícios diferentes concluídos na turma), já contando esta
  sessão; subiuDeNivel quando ela fez o nível passar do anterior. Reenvio
  da mesma tentativa_id: o nível de agora, com subiuDeNivel e
  recordePessoal false.
  PPM, precisão, acertos e erros vêm do motor da tela e são gravados
  como chegaram; o back só confere que cabem nas colunas (WPM e Precisao
  são DECIMAL(5,2), o resto INT). Sessão com menos de 1 s (o tempo vem
  arredondado, então tempo 0) é gravada com PPM 0: sem velocidade
  mensurável, e o PPM alto não vira recorde nem puxa média. Na primeira
  sessão do aluno no exercício, o melhor anterior é 0. Exercício arquivado
  não recebe sessão nova, mas as antigas nele ficam.`,
        nota: `usuario_id, alunoId e professorId no corpo são recusados com 400,
  nunca ignorados.`,
      },
      'sessoes.obter': {
        rota: 'GET /sessoes/:id',
        resposta: `200 Sessao | SessaoSolo — a sessão gravada, com acertos e tempo
  Escola: { "id": "ses-17", "exerciseId": "ex-prof-3", "alunoId": "al-9f3k2",
    "turmaId": "turma-2", "wpm": 49, "precisao": 96, "tempoSegundos": 126,
    "acertos": 144, "erros": 6, "concluida": true, "data": "2026-10-03T12:00:00.000Z" }
  Solo: { "id": "hs-10", "exerciseId": "solo-015", "wpm": 41, "precisao": 92,
    "tempoSegundos": 84, "acertos": 46, "erros": 4, "concluida": true,
    "xpGanho": 73, "data": "2026-10-02T21:10:00.000Z" }`,
        erros: `404 NAO_ENCONTRADO — não existe, ou é de outra pessoa (o mesmo 404)`,
        identidade: `O token. Só o DONO lê: token de aluno lê só as sessões
  Escola dele (SessionsProf.AlunoID); token de conta lê só as sessões
  Solo da campanha dele (SessionsSolo da CampanhaID do token). Sessão
  de outra pessoa responde 404, nunca 403. É a rota do F5 da tela de
  resultado: sem esta regra, trocar o ?sessao= da URL mostraria o
  treino de outra pessoa.`,
        back: `Procura em SessionsProf e depois em SessionsSolo.`,
        nota: `É o que a tela de resultado lê num F5.`,
      },
    },
  },
  {
    nome: 'Aluno',
    intro: `O PRÓPRIO aluno logado: as telas de pages/aluno/. Não confundir com o
grupo "Alunos", que é o PROFESSOR administrando a turma dele.

Regras que o back cumpre em TODAS as rotas daqui:
  · O aluno sai do TOKEN (alunosturmas.AlunoID). Nenhuma rota recebe id de aluno
    na URL: não existe caminho — nem por URL editada à mão — para um
    aluno pedir o histórico, a sala ou o relatório de outro.
  · Token de conta é 403 TIPO_INVALIDO.
  · Na v10 cada AlunoID tem UMA matrícula (alunosturmas.ClassID): as listas daqui
    têm no máximo uma sala, e :turmaId que não é a dele responde 404, e
    não 403 — o 403 diria "essa turma existe, só não é sua".

\`escola.aluno\`, e não só \`aluno\`: é o aluno do mundo Escola. O Solo é
da conta, e mora em \`solo\`.`,
    rotas: {
      'escola.aluno.enviarFoto': {
        rota: 'PUT /aluno/foto',
        corpo: `{ imagem } — data URL WEBP: o navegador recorta o quadrado do meio, reduz para no máximo 256×256 e converte em WEBP de até 50 KB
  { "imagem": "data:image/webp;base64,UklGR..." }`,
        resposta: `200 Usuario — o aluno como ficou, com temFoto true`,
        erros: `400 DADOS_INVALIDOS — não é WEBP, passa de 50 KB, de 256×256 ou não é quadrada
  403 TIPO_INVALIDO — token de conta`,
        identidade: `O token: a foto da própria matrícula (o mesmo nome em outra turma é outra foto).`,
        back: `Grava em alunosturmas.Foto (MEDIUMBLOB), com a conferência de PUT /conta/foto.`,
      },
      'escola.aluno.foto': {
        rota: 'GET /aluno/foto',
        resposta: `200 ImagemDaFoto`,
        erros: `404 NAO_ENCONTRADO — sem foto
  403 TIPO_INVALIDO — token de conta`,
        identidade: `O token.`,
      },
      'escola.aluno.removerFoto': {
        rota: 'DELETE /aluno/foto',
        resposta: `204 (sem corpo) — volta às iniciais`,
        erros: `403 TIPO_INVALIDO — token de conta`,
        identidade: `O token.`,
      },
      'escola.aluno.historico': {
        rota: 'GET /aluno/historico',
        resposta: `200 Paginado<SessaoDoHistorico> — todas as sessões dele, da mais recente para a mais antiga
  { "total": 12, "pagina": 1, "itens": [
    { "id": "ses-17", "exerciseId": "ex-prof-3", "alunoId": "al-9f3k2",
      "turmaId": "turma-2", "wpm": 49, "precisao": 96, "tempoSegundos": 126,
      "acertos": 144, "erros": 6, "concluida": true,
      "data": "2026-10-03T12:00:00.000Z",
      "tituloExercicio": "Funções em JavaScript", "nomeTurma": "Reforço de digitação" } ] }`,
        erros: `403 TIPO_INVALIDO — token de conta`,
        identidade: `O token. Não recebe id.`,
        back: `JOIN com o título do exercício e o nome da turma; a ordem é parte do
  contrato. Sem filtro por exercício.`,
      },
      'escola.aluno.resumo': {
        rota: 'GET /aluno/resumo',
        resposta: `200 ResumoDoAluno — os números do topo do histórico
  { "sessoesTotais": 12, "sessoesConcluidas": 11, "wpmMedio": 39, "precisaoMedia": 91,
    "melhorWpm": 49, "melhorPrecisao": 96, "diasSeguidos": 3 }`,
        erros: `403 TIPO_INVALIDO — token de conta`,
        identidade: `O token. Não recebe id.`,
        back: `Médias só das concluídas (null sem nenhuma), melhores marcas de todas e
  diasSeguidos terminando hoje ou ontem (senão 0). Sem média de turma.`,
      },
      'escola.aluno.salas': {
        rota: 'GET /aluno/salas',
        resposta: `200 SalaDoAluno[] — a turma dele (uma só; nenhuma se estiver arquivada), com o progresso dele
  [{ "id": "turma-1", "nome": "9º Ano A — Manhã", "professor": "Henrique Lima",
     "capaSemente": 7001, "totalAlunos": 4, "exerciciosFeitos": 2, "exerciciosTotal": 3 }]`,
        erros: `403 TIPO_INVALIDO — token de conta`,
        identidade: `O token. Não recebe id.`,
        back: `A turma de alunosturmas.ClassID, se Turmas.Ativa = true.
  exerciciosFeitos = atribuídos com sessão dele (concluída ou tempo
  esgotado); totalAlunos = alunos da turma (Ativo = TRUE); professor
  = nome da conta dona.`,
        nota: `Lista com no máximo um item.`,
      },
      'escola.aluno.sala': {
        rota: 'GET /aluno/salas/:turmaId',
        resposta: `200 SalaDetalhe — a sala e os exercícios dela, com o estado de cada um PARA ELE
  { "id": "turma-1", "nome": "9º Ano A — Manhã", "professor": "Henrique Lima",
    "capaSemente": 7001, "totalAlunos": 4, "exerciciosFeitos": 2, "exerciciosTotal": 3,
    "lista": [{ "id": "ex-prof-1", "titulo": "Acentuação em foco", "dificuldade": "medio",
      "caracteres": 247, "tempoLimiteSegundos": 120, "repeticoes": 1, "atribuidoEm": "2026-02-03",
      "prazo": null, "estado": "feito", "bloqueada": false, "melhorWpm": 40, "melhorPrecisao": 95,
      "ultimaSessao": "2026-02-18T14:10:00.000Z" }] }`,
        erros: `404 NAO_ENCONTRADO — a sala não existe ou ele não está nela
  403 TIPO_INVALIDO — token de conta`,
        identidade: `O token. O :turmaId é da SALA, nunca de aluno.`,
        back: `Cada exercício na ordem da atribuição, com o estado dele (nao_feito,
  feito, tempo_esgotado), a melhor marca e a contagem de caracteres, sem o
  texto. caracteres e tempoLimiteSegundos já contam as repeticoes (o texto N
  vezes, separado por espaço; o tempo × N). Nenhum número de colega.
  \`bloqueada\`: os exercícios abrem nesta ordem (Data_Atribuicao, título, id).
  Só o primeiro não concluído fica aberto; os concluídos (ao menos uma sessão
  com concluida = true) continuam abertos; tempo esgotado não libera o
  seguinte. Exercício arquivado ou com a atribuição removida sai da sequência,
  e o atribuído depois entra no fim.`,
      },
      'escola.aluno.atividade': {
        rota: 'GET /aluno/salas/:turmaId/atividades/:exercicioId',
        resposta: `200 AtividadeDoAluno — a página da atividade (datas, post e o status DELE)
  { "turma": { "id": "turma-1", "nome": "9º Ano A — Manhã" }, "exercicioId": "ex-prof-1",
    "titulo": "Acentuação em foco", "dificuldade": "medio", "repeticoes": 1, "caracteres": 247,
    "tempoLimiteSegundos": 120, "abertoEm": "2026-02-03T00:00:00.000Z", "prazo": null,
    "post": { "instrucoes": "Leia **com calma**.", "links": [], "anexos": [] },
    "bloqueada": false, "motivo": null, "situacao": "concluida", "melhorWpm": 40,
    "melhorPrecisao": 95, "tentativas": 3, "ultimaTentativa": "2026-02-18T14:10:00.000Z" }`,
        erros: `404 NAO_ENCONTRADO — a sala não é dele, o exercício não está atribuído a ela, ou "Aberto em" ainda não chegou
  403 TIPO_INVALIDO — token de conta`,
        identidade: `O token. O :turmaId é da SALA, nunca de aluno.`,
        back: `post null = sem post. situacao: nao_feita, concluida, concluida_com_atraso
  (só concluiu depois do vencimento; ainda vale, é treino) ou tempo_esgotado.
  motivo diz qual concluir antes, quando bloqueada.`,
      },
      'escola.aluno.baixarAnexo': {
        rota: 'GET /aluno/salas/:turmaId/atividades/:exercicioId/anexos/:anexoId',
        resposta: `200 ArquivoDoAnexo — o arquivo em base64
  { "nome": "roteiro.pdf", "tipo": "application/pdf", "conteudo": "JVBERi0xLjQK…" }`,
        erros: `404 NAO_ENCONTRADO — não pode abrir a atividade (ver escola.aluno.atividade) ou anexo de outro post
  403 TIPO_INVALIDO — token de conta`,
        identidade: `O token: só quem pode abrir a atividade baixa.`,
      },
      'escola.aluno.capaDaSala': {
        rota: 'GET /aluno/salas/:turmaId/capa',
        resposta: `200 ImagemDaCapa — a mesma imagem que o professor enviou
  { "imagem": "data:image/webp;base64,UklGR..." }`,
        erros: `404 NAO_ENCONTRADO — sem imagem, a sala não existe ou ele não está nela
  403 TIPO_INVALIDO — token de conta`,
        identidade: `O token. O :turmaId é da SALA, nunca de aluno.`,
        back: `Lê ClassesProf.CapaImagem. A sala diz temCapa em GET /aluno/salas.`,
      },
      'escola.aluno.desempenhoNaTurma': {
        rota: 'GET /turmas/:turmaId/meu-desempenho',
        resposta: `200 DesempenhoNaTurma — o relatório individual dele NA sala
  { "sessoesConcluidas": 9, "licoes": 2, "nivelAtual": 1, "proximoMarco": 3, "diasSeguidos": 3,
    "minhaMedia": { "velocidade": 40, "precisao": 90 },
    "mediaSala":  { "velocidade": 43, "precisao": 92 } }
  Abaixo de 3 sessões concluídas: { "sessoesConcluidas": 2, "licoes": 2, "nivelAtual": 1, "proximoMarco": 3, "diasSeguidos": 0,
    "minhaMedia": null, "mediaSala": null }`,
        erros: `404 NAO_ENCONTRADO — a turma não existe ou ele não está nela
  403 TIPO_INVALIDO — token de conta`,
        identidade: `O token. O :turmaId é da turma, nunca de aluno.`,
        back: `Só sessões desta turma: sessoesConcluidas, licoes, diasSeguidos,
  minhaMedia e mediaSala (todos os alunos), inteiras. Com menos de 3
  sessões concluídas, as duas médias vêm null.
  nivelAtual = 1 + floor(licoes / K), K = Configuracoes.licoes_por_nivel;
  proximoMarco = nivelAtual * K. licoes conta os exercícios distintos
  concluídos, inclusive os de atribuição retirada. O nível vem sempre; o
  mínimo de 3 sessões vale só para as médias.`,
      },
      'escola.aluno.rankingDaTurma': {
        rota: 'GET /turmas/:turmaId/ranking',
        resposta: `200 LinhaDoRanking[] — JÁ ORDENADO E PONTUADO; a tela só exibe
  [{ "posicao": 1, "nome": "Bruno Sato", "voce": false, "licoes": 2, "ritmo": 46,
     "diasSeguidos": 12, "pontos": 146 },
   { "posicao": 4, "nome": null, "voce": false, "licoes": 2, "ritmo": 42,
     "diasSeguidos": 8, "pontos": 122 },
   { "posicao": 6, "nome": "Ana Pires", "voce": true, "licoes": 2, "ritmo": 40,
     "diasSeguidos": 3, "pontos": 95 }]`,
        erros: `404 NAO_ENCONTRADO — a turma não existe ou ele não está nela
  403 TIPO_INVALIDO — token de conta`,
        identidade: `O token marca a linha \`voce\`. O :turmaId é da turma.`,
        back: `Do 4º lugar em diante, nome = null, menos na linha do próprio aluno. Ordem:
  pontos desc, depois mais lições, depois mais dias; posicao começa em 1.
    licoes        exercícios distintos concluídos nesta turma (Ativo = TRUE)
    ritmo         PPM médio das concluídas, inteiro; null sem nenhuma
    diasSeguidos  dias seguidos com sessão, terminando hoje ou ontem; senão 0
    pontos = licoes * 20 + (ritmo ?? 0) + diasSeguidos * 5
  O Ativo = TRUE é o do ALUNO: entram só os alunos ativos da turma, todos
  (quem nunca treinou fica com zero). Lição de exercício arquivado continua
  contando. O dia de "hoje ou ontem" é o do calendário de Brasília
  (UTC-3). Empate em pontos, lições e dias: ordem
  alfabética do nome, só para a ordem não variar entre uma chamada e outra.`,
      },
    },
  },
  {
    nome: 'Administração',
    intro: `Categorias e parâmetros globais (tabela Configuracoes). Administrador é
a conta com Users.Administrador = TRUE (banco v10); a coluna é lida do
banco a cada pedido, então dar ou tirar o papel vale na hora. Nenhuma
rota promove ninguém: quem marca é o banco.`,
    rotas: {
      'admin.categorias': {
        rota: 'GET /categorias',
        resposta: `200 Categoria[] — só as ativas
  [{ "id": 1, "nome": "Palavras comuns", "ativo": true }]`,
        identidade: `Qualquer token válido: ler a lista não exige papel.`,
      },
      'admin.criarCategoria': {
        rota: 'POST /categorias',
        corpo: `{ nome }
  { "nome": "Atalhos de teclado" }`,
        resposta: `200 Categoria
  { "id": 6, "nome": "Atalhos de teclado", "ativo": true }`,
        erros: `400 DADOS_INVALIDOS — nome vazio, que não é texto, com caracteres de controle, ou com mais de 50 caracteres (Categorias.Nome é VARCHAR(50))
  409 CATEGORIA_DUPLICADA — já existe uma ativa com esse nome (sem diferenciar maiúscula)
  404 NAO_ENCONTRADO — o token não é de administrador`,
        identidade: `O token, que tem de ser de ADMINISTRADOR (Users.Administrador).
  Conta comum ou aluno: 404, como se a rota não existisse — antes de
  qualquer 400.`,
        back: `Nome aparado, com espaços internos reduzidos a um.`,
      },
      'admin.renomearCategoria': {
        rota: 'PATCH /categorias/:id',
        corpo: `{ nome }
  { "nome": "Palavras do dia a dia" }`,
        resposta: `200 Categoria
  { "id": 1, "nome": "Palavras do dia a dia", "ativo": true }`,
        erros: `400 DADOS_INVALIDOS — as mesmas regras de nome do POST /categorias
  409 CATEGORIA_DUPLICADA — outra categoria ativa já tem esse nome
  404 NAO_ENCONTRADO — a categoria não existe (ou já foi apagada), ou o token não é de administrador`,
        identidade: `O token, que tem de ser de ADMINISTRADOR. Conta comum ou
  aluno: 404, como se a rota não existisse.`,
      },
      'admin.apagarCategoria': {
        rota: 'DELETE /categorias/:id',
        resposta: `204 (sem corpo)`,
        erros: `404 NAO_ENCONTRADO — a categoria não existe (ou já foi apagada), ou o token não é de administrador
  409 CATEGORIA_EM_USO — algum exercício ativo (do professor ou do Solo) usa a categoria`,
        identidade: `O token, que tem de ser de ADMINISTRADOR. Conta comum ou
  aluno: 404, como se a rota não existisse.`,
        back: `Exclusão LÓGICA (ativo = false).`,
      },
      'admin.parametros': {
        rota: 'GET /parametros',
        resposta: `200 Parametros — a tabela Configuracoes
  { "wpmMeta": 40, "precisaoMinima": 90, "tempoLimitePadrao": 60, "xpPorNivel": 200, "licoesPorNivel": 3 }`,
        identidade: `Qualquer token válido: o lobby do Solo lê o xpPorNivel.`,
      },
      'admin.salvarParametros': {
        rota: 'PUT /parametros',
        corpo: `Partial<Parametros> — só os campos que mudam
  { "wpmMeta": 45 }`,
        resposta: `200 Parametros — como ficou
  { "wpmMeta": 45, "precisaoMinima": 90, "tempoLimitePadrao": 60, "xpPorNivel": 200, "licoesPorNivel": 3 }`,
        erros: `400 DADOS_INVALIDOS — campo que não é um dos cinco, ou valor fora da faixa: wpmMeta inteiro de 1 a 999, precisaoMinima de 0 a 100, tempoLimitePadrao de 0 a 3600 (o LIMITES.EXERCICIO_TEMPO_MAX do front), xpPorNivel e licoesPorNivel de 1 para cima
  404 NAO_ENCONTRADO — o token não é de administrador`,
        identidade: `O token, que tem de ser de ADMINISTRADOR. Conta comum ou
  aluno: 404, como se a rota não existisse.`,
        back: `Confere todos os campos antes de gravar qualquer um: um inválido
  devolve 400 e nada muda.`,
      },
    },
  },
];
